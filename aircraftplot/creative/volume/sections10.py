"""Independent integration of quadratic solid fields and surface dead loads.

Reference coordinates in m, displacements in m, forces in N. Geometry
is piecewise affine. Only the displacement and virtual work spaces are
quadratic. Positive y points to the right in the aircraft model.
"""

import numpy as np

from .quadratic import EDGES, FACE_EDGES
from .resultants import intersect, named, wrench


def triangle_rule():
    """Six point normalized symmetric rule, exact to degree four."""
    points, weights = [], []
    for a, w in (
        (0.445948490915965, 0.223381589678011),
        (0.091576213509771, 0.109951743655322),
    ):
        points.extend(np.roll([1 - 2 * a, a, a], i) for i in range(3))
        weights.extend([w] * 3)
    return np.array(points), np.array(weights)


def solid_rule(count):
    """Independent volume integration in barycentric coordinates."""
    if count not in (4, 14):
        raise ValueError("Choose four or fourteen points")
    if count == 4:
        a = (5 - np.sqrt(5)) / 20
        return np.full((4, 4), a) + np.eye(4) * (1 - 4 * a), np.full(4, 0.25)
    points, weights = [], []
    for a, w in (
        (0.3108859192633006, 0.1126879257180162),
        (0.09273525031089123, 0.07349304311636195),
    ):
        points.extend(np.roll([1 - 3 * a, a, a, a], i) for i in range(4))
        weights.extend([w] * 4)
    for i, j in EDGES:
        pair = np.full(4, 0.45449629587435035)
        pair[[i, j]] = 0.5 - pair[[i, j]]
        points.append(pair)
        weights.append(0.04254602077708147)
    return np.array(points), np.array(weights)


def basis(lam, edges):
    i, j = edges.T
    return np.concatenate([lam, 4 * lam[..., i] * lam[..., j]], axis=-1)


def field(r, u, lam, young_pa, poisson, large, *, axis=1):
    """Evaluate P, Cauchy stress and shape gradients in a batch of tetrahedra."""
    base = np.linalg.inv(r[:, 1:] - r[:, :1]).swapaxes(1, 2)
    g = np.concatenate([-base.sum(1, keepdims=True), base], axis=1)
    i, j = EDGES.T
    h = 4 * (lam[..., i, None] * g[:, None, j] + lam[..., j, None] * g[:, None, i])
    grad = np.concatenate([np.broadcast_to(g[:, None], (*h.shape[:2], 4, 3)), h], axis=2)
    H = u[:, None].swapaxes(-1, -2) @ grad
    mu = young_pa / (2 * (1 + poisson))
    bulk = young_pa * poisson / ((1 + poisson) * (1 - 2 * poisson))
    I = np.eye(3)
    if large:
        F = I + H
        J = np.linalg.det(F)
        if not (J > 0).all():
            raise ValueError("Invalid deformation in the integration domain")
        invT = np.linalg.inv(F).swapaxes(-1, -2)
        P = mu * (F - invT) + bulk * np.log(J)[..., None, None] * invT
        sigma = P @ F.swapaxes(-1, -2) / J[..., None, None]
        N = J[..., None] * invT[..., axis]
    else:
        P = (
            mu * (H + H.swapaxes(-1, -2))
            + bulk * np.trace(H, axis1=-2, axis2=-1)[..., None, None] * I
        )
        sigma = P
        N = np.broadcast_to(I[axis], H.shape[:-1])
        J = np.ones(H.shape[:2])
    return P, sigma, grad, N, J


def clip(signed):
    """Barycentric subtriangles with signed reference area fractions.

    When two vertices lie outboard, subtract the inboard corner from the
    full triangle. Exact for polynomial moments, even on station edges.
    """
    out = signed > 0
    count = out.sum(1)
    eye = np.eye(3)
    selected = np.flatnonzero(count >= 2)
    maps = [np.tile(eye, (len(selected), 1, 1))]
    factor = [np.ones(len(selected))]
    cells = [selected]
    for k in (1, 2):
        ids = np.flatnonzero(count == k)
        if not len(ids):
            continue
        a = (out[ids] == (k == 1)).argmax(axis=1)
        b = (a + 1) % 3
        c = (a + 2) % 3
        x = signed[ids, a]
        t = x / (x - signed[ids, b])
        v = x / (x - signed[ids, c])
        maps.append(
            np.stack(
                [
                    eye[a],
                    eye[a] + t[:, None] * (eye[b] - eye[a]),
                    eye[a] + v[:, None] * (eye[c] - eye[a]),
                ],
                axis=1,
            )
        )
        factor.append(t * v * (1 if k == 1 else -1))
        cells.append(ids)
    return np.concatenate(cells), np.concatenate(maps), np.concatenate(factor)


class Surface:
    """Affine traction reconstructed from the three equivalent load vectors per face."""

    def __init__(self, space, faces, corners):
        self.space = space
        self.forces = space.from_corners(faces, corners)
        self.faces = np.asarray(faces)
        self.corners = np.asarray(corners, dtype=float)
        f = np.asarray(corners, dtype=float)
        self.traction_area = 12 * f - 3 * f.sum(1, keepdims=True)
        keys = space.codes(self.faces[:, FACE_EDGES])
        idx = np.searchsorted(space.keys, keys)
        self.nodes = np.column_stack([self.faces, space.n + idx])
        self.ref = space.xyz[self.faces]

    @classmethod
    def from_nodal(cls, space, faces, loads):
        """Find continuous P1 traction with exactly the supplied P1 nodal loads.

        The full consistent mass system gives one traction per surface vertex.
        An isolated corner in a triangle soup is not a face force. This method
        is invariant to which incident triangle was used to store a shared load.
        """
        from scipy.sparse import coo_matrix
        from scipy.sparse.linalg import spsolve

        faces = np.asarray(faces)
        loads = np.asarray(loads, dtype=float)
        if (
            faces.ndim != 2
            or faces.shape[1] != 3
            or faces.dtype.kind not in "iu"
            or not len(faces)
            or faces.min() < 0
            or faces.max() >= space.n
            or loads.shape != (space.n, 3)
            or not np.isfinite(loads).all()
        ):
            raise ValueError("Check surface faces and the unique vertex loads")
        vertices, local = np.unique(faces, return_inverse=True)
        loc = local.reshape(faces.shape)
        p = space.xyz[faces]
        area = 0.5 * np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1)
        if not (area > 0).all():
            raise ValueError("Degenerate surface face")
        mass = area[:, None, None] * ((np.eye(3) + 1) / 12)
        n = len(vertices)
        i, j = np.broadcast_arrays(loc[:, :, None], loc[:, None, :])
        mat = coo_matrix((mass.ravel(), (i.ravel(), j.ravel())), shape=(n, n)).tocsc()
        traction = spsolve(mat, loads[vertices])
        result = cls(space, faces, mass @ traction[loc])
        if not np.allclose(result.forces[: space.n], loads, rtol=1e-11, atol=1e-9):
            raise ValueError("The input must contain surface forces only")
        return result

    def applied(self, y, side, origin, coefficients, large=True, *, axis=1):
        """Pressure and shear resultant on the clipped outboard surface."""
        L, w = triangle_rule()
        cells, maps, fraction = clip((self.ref[..., axis] - y) * side)
        lam = L @ maps
        x = lam @ self.ref[cells]
        if large:
            x += basis(lam, FACE_EDGES) @ coefficients[self.nodes[cells]]
        forces = (lam @ self.traction_area[cells]) * (fraction[:, None] * w)[..., None]
        return wrench(x.reshape(-1, 3), forces.reshape(-1, 3), origin)


class SectionModel:
    """Check raw plane stress and discrete force balance independently.

    Supply vertex displacements and set linear_space=True for a TET4
    solution. The nested TET10 input consists of the same corner
    displacements followed by the excess at each midpoint. No traction
    smoothing or scaling to the desired moment is used.
    """

    def __init__(
        self,
        surface,
        coefficients,
        *,
        linear_space=False,
        young_pa=70e9,
        poisson=0.3,
        large=True,
        rule=4,
    ):
        self.surface = surface
        sp = self.space = surface.space
        self.material = young_pa, poisson, large
        self.large = large
        self.linear_space = linear_space
        self.quad = solid_rule(rule)
        self.u = sp.zeros()
        n = sp.n if linear_space else sp.count
        u = np.asarray(coefficients, dtype=float)
        if (
            not 0 < young_pa <= 1e13
            or not -0.99 < poisson < 0.5
            or u.shape != (n, 3)
            or np.any(u[sp.fixed[:n]])
            or not np.isfinite(u).all()
        ):
            raise ValueError("Check the displacement field, supports and material")
        self.u[:n] = u
        self.ref = np.vstack([sp.xyz, sp.midpoints()])[:n]
        self.now = self.ref + sp.lagrange(self.u)[:n] if large else self.ref
        f = self.surface.forces
        self.loads = f[:n] if linear_space else sp.physical_forces(f)
        self.ids = sp.cells[:, :4] if linear_space else sp.cells
        xyz = sp.xyz[sp.tets]
        self.lower = xyz.min(1)
        self.upper = xyz.max(1)

    def internal(self, selected):
        """From the material law, recover equivalent physical node forces by element."""
        space = self.space
        r = space.xyz[space.tets[selected]]
        V = np.linalg.det(r[:, 1:] - r[:, :1]) / 6
        if (V <= 0).any():
            raise ValueError("Invalid reference element")
        L, w = self.quad
        P, _, grad, _, _ = field(r, self.u[space.cells[selected]], L[None], *self.material)
        f = np.einsum("eqij,eqaj,eq->eai", P, grad, V[:, None] * w)
        if self.linear_space:
            return f[:, :4]
        for k, (i, j) in enumerate(EDGES):
            f[:, i] -= 0.5 * f[:, 4 + k]
            f[:, j] -= 0.5 * f[:, 4 + k]
        return f

    def cut(self, y, side=1, *, samples=False):
        """Span station with the historical yM and left/right result keys."""
        result = self.section("y", y, side, samples=samples)
        result["yM"] = result.pop("stationM")
        result.pop("axis")
        result["side"] = "right" if side == 1 else "left"
        return result

    def section(self, axis, at, side=1, *, samples=False):
        """Integrate across X[axis] = at, retaining the sign of the cut.

        Use x, y or z in the undeformed frame. Side +1 selects the higher
        coordinates, -1 the lower. All intersected parts are summed. Forces,
        moments, positions and the Cauchy tensor stay in global coordinates.
        The selected open half-space must be free of prescribed displacements.
        """
        if axis not in ("x", "y", "z") or side not in (-1, 1) or not np.isfinite(at):
            raise ValueError("Choose x, y or z, a finite station and a side")
        k = "xyz".index(axis)
        space = self.space
        dist = (self.ref[:, k] - at) * side
        high = dist > 0
        if high[space.fixed[: len(high)]].any():
            raise ValueError("Choose a station outboard of every support")
        lo, hi = self.lower[:, k], self.upper[:, k]
        sel = np.flatnonzero(((lo <= at) & (hi > at)) if side == 1 else ((lo < at) & (hi >= at)))
        t = space.tets[sel]
        r = space.xyz[t]
        cells, triangles, _, areas, _ = intersect(r, r, dist[t], axis=k)
        L, w = triangle_rule()
        X = L @ triangles
        rc = r[cells]
        base = np.linalg.inv(rc[:, 1:] - rc[:, :1])
        nu = (X - rc[:, :1]) @ base
        lam = np.concatenate([1 - nu.sum(2, keepdims=True), nu], axis=2)
        u = self.u[space.cells[sel[cells]]]
        d = basis(lam, EDGES) @ u
        x = X + d if self.large else X
        P, sigma, _, N, J = field(rc, u, lam, *self.material, axis=k)
        weights = areas[:, None] * w
        weighted = weights[..., None]
        origin = (weighted * x).sum((0, 1)) / weights.sum()
        centre = (weighted * X).sum((0, 1)) / weights.sum()
        vec = weighted * N * side
        traction = weighted * P[..., k] * side
        # Cauchy stress integrated on the current area has to give
        # exactly the same resultant as P times reference area.
        cauchy = np.einsum("eqij,eqj->eqi", sigma, vec)
        if not np.allclose(traction, cauchy, rtol=1e-9, atol=1e-8):
            raise ArithmeticError("Reference and mapped surface forces disagree")
        plane = wrench(x.reshape(-1, 3), traction.reshape(-1, 3), origin)
        target = self.surface.applied(at, side, origin, self.u, self.large, axis=k)
        ids = self.ids[sel]
        chosen = high[ids]
        internal = wrench(self.now[ids][chosen], self.internal(sel)[chosen], origin)
        loads = wrench(self.now[high], self.loads[high], origin)
        result = {
            "stationM": float(at),
            "axis": axis,
            "side": int(side),
            "areaM2": float(areas.sum()),
            "mappedAreaM2": float(np.linalg.norm(vec, axis=-1).sum()),
            "elements": len(np.unique(cells)),
            "triangles": len(cells),
            "referenceM": centre.tolist(),
            "originM": origin.tolist(),
            "meanDisplacementM": ((weighted * d).sum((0, 1)) / weights.sum()).tolist(),
            "external": named(target),
            "fromPlane": named(plane),
            "planeDifference": named(plane - target),
            "externalAtNodes": named(loads),
            "fromNodes": named(internal),
            "nodeDifference": named(internal - loads),
        }
        if samples:
            result["samples"] = {
                "reference": X,
                "mapped": x,
                "triangles": triangles,
                "tractionN": traction,
                "weightsM2": weights,
                "cauchyPa": sigma,
                "cell": sel[cells],
                "J": J,
            }
        return result
