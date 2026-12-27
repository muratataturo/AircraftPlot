"""Conforming 1:8 refinement of a loaded straight-sided solid.

The subtriangles inherit the same affine traction. Both supports and
kinematics are inherited in material coordinates. No moving CFD surface
or new geometric reconstruction enters this structural comparison.
"""

import itertools
from copy import copy

import numpy as np

from . import quadratic as q
from . import sections10 as sec

# Number local nodes 0..9 exactly as VTK_QUADRATIC_TETRA.
OPPOSITES = np.array([[4, 9], [5, 7], [6, 8]])
CORNERS = np.array([[0, 4, 6, 7], [1, 4, 5, 8], [2, 5, 6, 9], [3, 7, 8, 9]])
SPLIT = np.array([[0, 3, 5], [3, 1, 4], [5, 4, 2], [3, 4, 5]])
EYE = np.eye(4)
BARY = np.vstack([EYE, EYE[q.EDGES].mean(1)])
PLANE = np.eye(3)
WEIGHTS = np.vstack([PLANE, PLANE[q.FACE_EDGES].mean(1)])[SPLIT]


def template():
    rows = []
    for i, (a, b) in enumerate(OPPOSITES):
        c, d = OPPOSITES[(i + 1) % 3]
        e, f = OPPOSITES[(i + 2) % 3]
        loop = [c, e, d, f, c]
        cells = np.vstack((CORNERS, [[a, b, j, k] for j, k in itertools.pairwise(loop)]))
        x = BARY[cells, 1:]
        flip = np.linalg.det(x[:, 1:] - x[:, :1]) < 0
        cells[flip] = cells[flip][:, [0, 2, 1, 3]]
        rows.append(cells)
    return np.stack(rows)


CHILDREN = template()


def children(sp, mode="short"):
    """Return local node numbers for eight conforming equal-volume children."""
    if mode not in ("short", "middle", "long"):
        raise ValueError("Choose short, middle or long for the octahedron diagonal")
    x = sp.midpoints()[sp.cells[:, OPPOSITES] - sp.n]
    length2 = np.sum((x[:, :, 1] - x[:, :, 0]) ** 2, axis=2)
    order = np.argsort(length2, axis=1, kind="stable")
    return CHILDREN[order[:, ("short", "middle", "long").index(mode)]]


def subdivide(face):
    """Conserve work on all P2 test functions by restricting affine traction."""
    tris = face.nodes[:, SPLIT].reshape(-1, 3)
    area_t = (WEIGHTS[None] @ face.traction_area[:, None]).reshape(-1, 3, 3) * 0.25
    return tris, (area_t + area_t.sum(1, keepdims=True)) / 12


class Refinement:
    """Uniform subdivision, exact nested displacement prolongation and force checks."""

    def __init__(self, face, *, mode="short"):
        self.parent = face
        self.mode = mode
        sp = face.space
        if sp.count > 55000 or len(sp.tets) * 8 > 250000:
            raise ValueError("Uniform refinement exceeds the TET10 solver budget")
        self.local = children(sp, mode)
        ids = np.take_along_axis(sp.cells[:, None, :], self.local, axis=2)
        self.space = space = q.Space(
            np.vstack([sp.xyz, sp.midpoints()]), ids.reshape(-1, 4), sp.fixed
        )
        self.surface = sec.Surface(space, *subdivide(face))
        self.child_of = np.repeat(np.arange(len(sp.tets)), 8)

    def edges(self):
        """Map each new midpoint to one coarse cell and two parent barycentric points."""
        parent, which = self.child_of, self.local.reshape(-1, 4)
        flat = self.space.cells[:, 4:].ravel() - self.space.n
        ids = np.empty(len(self.space.edge), dtype=int)
        ids[flat] = np.arange(len(flat))
        c = ids // 6
        local = which[c[:, None], q.EDGES[ids % 6]]
        return parent[c], BARY[local]

    def prolong(self, u):
        sp = self.parent.space
        field = np.asarray(u, dtype=float)
        if field.shape != (sp.count, 3) or not np.isfinite(field).all() or field[sp.fixed].any():
            raise ValueError("Expected clamped parent TET10 coefficients")
        parent, pair = self.edges()
        out = self.space.zeros()
        out[: sp.count] = sp.lagrange(field)
        # The excess over the endpoint average of 4 L_i L_j on a line
        # segment equals -(L_i(a)-L_i(b)) times (L_j(a)-L_j(b)).
        d = pair[:, 0] - pair[:, 1]
        weights = -np.prod(d[:, q.EDGES], axis=2)
        ix = sp.cells[parent, 4:]
        out[sp.count :] = np.einsum("ij,ijk->ik", weights, field[ix])
        if out[self.space.fixed].any():
            raise ArithmeticError("A support moved during refinement")
        return out

    def restrict(self, force):
        """Apply the transpose of the displacement transfer without forming a matrix."""
        sp = self.parent.space
        f = np.asarray(force, dtype=float)
        if f.shape != (self.space.count, 3) or not np.isfinite(f).all():
            raise ValueError("Expected fine-grid hierarchical loads")
        result = f[: sp.count].copy()
        for col in (0, 1):
            np.add.at(result, sp.edge[:, col], 0.5 * f[sp.n : sp.count])
        parent, pair = self.edges()
        d = pair[:, 0] - pair[:, 1]
        weights = -np.prod(d[:, q.EDGES], axis=2)
        np.add.at(result, sp.cells[parent, 4:], weights[:, :, None] * f[sp.count :, None])
        return result


def linear(face, *, initial=None, **opts):
    """Solve the exact P1 subspace of the hierarchical formulation.

    Suppress the independent edge excesses, leaving all P1 shape functions
    and their physical loads untouched. Omit the suppressed equations from
    the reported nodal forces and reactions.
    """
    sp = copy(face.space)
    sp.fixed = sp.fixed.copy()
    sp.fixed[sp.n :] = True
    start = sp.zeros()
    if initial is not None:
        start[: sp.n] = initial
    r = q.solve(sp, face.forces, initial=start, **opts)
    return q.Solution(r.coefficients[: sp.n], r.internal[: sp.n], r.history, r.stats)


def geometry(sp):
    """Return signed element volumes and an edge length quality measure."""
    p = sp.xyz[sp.tets]
    volume = np.linalg.det(p[:, 1:] - p[:, :1]) / 6
    if not (volume > 0).all():
        raise ValueError("Expected positively oriented tetrahedra")
    a, b = q.EDGES.T
    d = p[:, a] - p[:, b]
    qmean = 12 * (3 * volume) ** (2 / 3) / (d * d).sum((1, 2))
    return volume, {
        "volumeM3": float(volume.sum()),
        "minVolumeM3": float(volume.min()),
        "qualityP01": float(np.quantile(qmean, 0.01)),
        "qualityMin": float(qmean.min()),
        "maxEdgeM": float(np.sqrt((d * d).sum(2).max())),
    }


def difference(sp, previous, current):
    """Volume L2 norm of the field change divided by the fine field norm.

    Both arguments are hierarchical coefficients on the fine grid. The
    squared norm is integrated to degree four on every reference cell.
    """
    comp = np.asarray(current)
    prev = np.asarray(previous)
    if (
        comp.shape != (sp.count, 3)
        or prev.shape != comp.shape
        or not np.isfinite(prev).all()
        or not np.isfinite(comp).all()
    ):
        raise ValueError("Expected two finite hierarchical fields")
    v, _ = geometry(sp)
    l, w = sec.solid_rule(14)
    n = sec.basis(l, q.EDGES)
    # Integrate the reference basis products once for the affine map.
    m = n.T @ (w[:, None] * n)

    def squared(u):
        val = 0.0
        for sel in np.array_split(np.arange(len(sp.tets)), max(len(sp.tets) // 3000, 1)):
            values = u[sp.cells[sel]]
            q2 = ((m @ values) * values).sum((1, 2))
            val += float(q2 @ v[sel])
        return val

    delta = comp - prev
    total = squared(comp)
    if not total > 0:
        raise ValueError("Relative change is undefined for an unloaded field")
    return {
        "relativeL2": float(np.sqrt(squared(delta) / total)),
        "peakChangeMm": float(np.linalg.norm(sp.lagrange(delta), axis=1).max() * 1000),
    }


def verify_transfer(refinement, displacement):
    """Audit all projected forces and a work pair before solving on the fine grid."""
    parent = refinement.parent
    sp = refinement.space
    expected, geo0 = geometry(parent.space)
    actual, geo = geometry(sp)
    given = refinement.surface.forces
    projected = refinement.restrict(given)
    coarse = float(np.vdot(parent.forces, displacement))
    fine = float(np.vdot(given, refinement.prolong(displacement)))
    diff = np.abs(8 * actual / expected[refinement.child_of] - 1)
    error = float(np.max(abs(projected - parent.forces)))
    if (
        diff.max() > 1e-7
        or not np.allclose(projected, parent.forces, rtol=2e-11, atol=1e-8)
        or not np.isclose(coarse, fine, rtol=2e-11, atol=1e-8)
    ):
        raise ValueError("The refinement changed geometry or applied virtual work")
    return {
        "mode": refinement.mode,
        "original": geo0,
        "refined": geo,
        "maxVolumeRatioError": float(diff.max()),
        "restrictedLoadMaxN": error,
        "parentWorkJ": coarse,
        "restrictedWorkJ": fine,
    }
