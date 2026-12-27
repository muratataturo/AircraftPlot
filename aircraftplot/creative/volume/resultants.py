"""Loads transmitted across span stations of a deformed TET4 airframe.

All units are SI. Each material plane is defined on the reference mesh.
Forces on the outboard nodes include all prescribed loads and reactions.
Take moments at the deformed image of the section reference-area centroid.
Only bulk, constant-stress tetrahedra are integrated here.
"""

import numpy as np

EDGES = np.array([[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]])
COMPONENTS = ("FxN", "FyN", "FzN", "MxNm", "MyNm", "MzNm")


def wrench(x, f, origin):
    """Sum forces and their moments in current coordinates about a common point."""
    return np.r_[f.sum(axis=0), np.cross(x - origin, f).sum(axis=0)]


def triple(points):
    a, b, c = (points[:, i] - points[:, 0] for i in (1, 2, 3))
    return np.einsum("ij,ij->i", a, np.cross(b, c))


def nodal_forces(x, sigma):
    """Exactly integrate constant Cauchy stress times shape gradients.

    For each of the three non-origin nodes, the other two edges span a
    face. The oriented doubled area divided by six equals V grad N.
    The zeroth term follows from the partition of unity.
    """
    edges = x[:, 1:] - x[:, :1]
    cofactor = np.cross(edges[:, [1, 2, 0]], edges[:, [2, 0, 1]])
    cofactor *= np.sign(triple(x))[:, None, None] / 6
    gradient_volume = np.concatenate((-cofactor.sum(1, keepdims=True), cofactor), axis=1)
    return gradient_volume @ sigma.swapaxes(1, 2)


def intersect(ref, now, signed, *, axis=1):
    """Triangulate a material section and map each polygon through the element.

    A node on the section belongs to the inboard set. Edges hit at one
    vertex can coincide, leaving zero-area triangles to discard.
    """
    if axis not in (0, 1, 2):
        raise ValueError("Expected a Cartesian section normal")
    high = signed > 0
    hits = high[:, EDGES[:, 0]] != high[:, EDGES[:, 1]]
    n = hits.sum(1)
    if not np.isin(n, (3, 4)).all():
        raise ValueError("Expected only TET4s crossing the material plane")
    polygons = []
    for size in (3, 4):
        ids = np.nonzero(n == size)[0]
        if not len(ids):
            continue
        i, j = EDGES[np.nonzero(hits[ids])[1]].T
        e = np.repeat(ids, size)
        t = signed[e, i] / (signed[e, i] - signed[e, j])

        def project(x, e=e, i=i, j=j, t=t, size=size):
            return (x[e, i] + (x[e, j] - x[e, i]) * t[:, None]).reshape(-1, size, 3)

        material = project(ref)
        moved = project(now)
        # Order in the two reference coordinates spanning the plane. This is invariant
        # under rotations of the deformed structure.
        r = material - material.mean(axis=1, keepdims=True)
        first, second = (j for j in range(3) if j != axis)
        order = np.arctan2(r[:, :, second], r[:, :, first]).argsort(axis=1)
        index = np.arange(len(ids))[:, None]
        for k in range(1, size - 1):
            o = order[:, [0, k, k + 1]]
            polygons.append((ids, material[index, o], moved[index, o]))
    if not polygons:
        raise ValueError("No tetrahedra intersect this material station")
    cells, reference, current = map(np.concatenate, zip(*polygons, strict=True))

    def area_vector(v):
        return 0.5 * np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])

    projection = area_vector(reference)[:, axis]
    used = projection != 0
    if not np.any(used):
        raise ValueError("Zero-area material section")
    area = np.abs(projection[used])
    vector = area_vector(current[used]) * np.sign(projection[used])[:, None]
    return cells[used], reference[used], current[used], area, vector


def named(v):
    return {k: float(x) for k, x in zip(COMPONENTS, v, strict=True)}


class Airframe:
    """Current stress resultants from one finite-deformation volume solution."""

    def __init__(self, reference, displacements, tets, cauchy_pa, loads):
        self.ref = p = np.asarray(reference, dtype=float)
        u = np.asarray(displacements, dtype=float)
        self.elements = t = np.asarray(tets)
        self.cauchy = s = np.asarray(cauchy_pa, dtype=float)
        self.loads = {k: np.asarray(v, dtype=float) for k, v in loads.items()}
        if (
            p.ndim != 2
            or p.shape[1] != 3
            or p.shape != u.shape
            or not len(p)
            or t.ndim != 2
            or t.shape[1] != 4
            or not len(t)
            or t.dtype.kind not in "iu"
            or t.min() < 0
            or t.max() >= len(p)
            or s.shape != (len(t), 3, 3)
            or not np.allclose(s, s.swapaxes(1, 2), rtol=1e-9, atol=1e-7)
            or not self.loads
            or any(f.shape != p.shape for f in self.loads.values())
            or not all(np.isfinite(v).all() for v in (p, u, s, *self.loads.values()))
        ):
            raise ValueError("Check TET4 connectivity, Cauchy tensors and nodal fields")
        self.now = p + u
        if np.any(triple(p[t]) * triple(self.now[t]) <= 0):
            raise ValueError("Collapsed or inverted tetrahedron")
        y = self.ref[self.elements, 1]
        self.lo, self.hi = y.min(1), y.max(1)

    def cut(self, y, side=1, *, field=False):
        """Report discrete and stress-integrated actions on an inboard cut.

        side = 1 selects y_ref > y, side = -1 selects y_ref < y. The
        continuum integral uses the outward normal of the inboard body.
        A raw element stress field need not have continuous tractions.
        """
        if side not in (-1, 1) or not np.isfinite(y):
            raise ValueError("Use one side and a finite span coordinate")
        dist = (self.ref[:, 1] - y) * side
        chosen = dist > 0
        sel = ((self.lo <= y) & (self.hi > y)) if side == 1 else ((self.lo < y) & (self.hi >= y))
        ids = self.elements[sel]
        r = self.ref[ids]
        x = self.now[ids]
        sigma = self.cauchy[sel]
        cells, reference, current, area, vector = intersect(r, x, dist[ids])
        vector *= side
        pos = current.mean(axis=1)
        origin = np.average(pos, axis=0, weights=area)
        centre = np.average(reference.mean(axis=1), axis=0, weights=area)
        # Resultants of the crossing cells on just the outboard nodes.
        # Entirely outboard elements have zero net force and moment.
        outer = chosen[ids]
        discrete = wrench(x[outer], nodal_forces(x, sigma)[outer], origin)
        ext = {
            key: wrench(self.now[chosen], loads[chosen], origin)
            for key, loads in self.loads.items()
        }
        target = sum(ext.values())
        # Independently integrate piecewise constant tractions over the mapped
        # cut polygons, with affine lever arms integrated at triangle centroids.
        tr = np.einsum("eij,ej->ei", sigma[cells], vector)
        plane = wrench(pos, tr, origin)
        normal_area = np.linalg.norm(vector, axis=1)
        if np.any(normal_area <= 0):
            raise ValueError("Invalid deformed surface normal")
        stress = tr / normal_area[:, None]
        result = {
            "yM": float(y),
            "side": "right" if side == 1 else "left",
            "elements": len(np.unique(cells)),
            "triangles": len(cells),
            "areaM2": float(area.sum()),
            "deformedAreaM2": float(normal_area.sum()),
            "referenceM": centre.tolist(),
            "originM": origin.tolist(),
            "external": named(target),
            "fromNodes": named(discrete),
            "fromPlane": named(plane),
            "nodeDifference": named(discrete - target),
            "planeDifference": named(plane - target),
            "parts": {k: named(v) for k, v in ext.items()},
            "peakTractionPa": float(np.linalg.norm(stress, axis=1).max()),
        }
        if field:
            result.update(
                field={
                    "element": np.nonzero(sel)[0][cells],
                    "reference": reference,
                    "current": current,
                    "tractionPa": stress,
                    "areaM2": normal_area,
                    "cauchyPa": sigma[cells],
                }
            )
        return result
