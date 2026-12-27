"""Hierarchical TET10 finite elements on the same straight-sided mesh as TET4.

Use original vertex loads in N. Extra edge loads are work-conjugate to
the excess over the linear interpolation. Displacements are in metres.
"""

from dataclasses import dataclass

import numpy as np

from .engine import Kernel, SolverError

# VTK node ordering for a quadratic tetrahedron.
EDGES = np.array([[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]])
FACE_EDGES = np.array([[0, 1], [1, 2], [2, 0]])
KEYS = (
    "relative",
    "strainEnergyJ",
    "forceDotUJ",
    "minJ",
    "maxJ",
    "newton",
    "iterations",
    "linearResidual",
    "step",
    "lastIterations",
    "blocks",
    "freeNodes",
    "factorNnz",
    "memoryMiB",
    "loadNormN",
    "reserved",
)


class Space:
    """Independent corner functions with one quadratic enrichment per edge."""

    def __init__(self, xyz, tets, clamped):
        p = np.asarray(xyz, dtype="<f8")
        c = np.asarray(tets)
        bc = np.asarray(clamped).ravel()
        if (
            p.ndim != 2
            or p.shape[1] != 3
            or not 4 <= len(p) <= 55000
            or not np.isfinite(p).all()
            or c.ndim != 2
            or c.shape[1] != 4
            or c.dtype.kind not in "iu"
            or not 1 <= len(c) <= 250000
            or c.min() < 0
            or c.max() >= len(p)
            or len(bc) != len(p)
            or not np.isin(bc, [0, 1]).all()
        ):
            raise ValueError(
                "Check reference vertices, positively ordered TET4 connectivity and supports"
            )
        self.xyz = p
        self.tets = t = c.astype("<i4")
        self.n = len(p)
        self.keys, ix = np.unique(self.codes(t[:, EDGES]), return_inverse=True)
        self.edge = np.column_stack(divmod(self.keys, self.n)).astype("<i4")
        self.cells = np.column_stack((t, self.n + ix.reshape(-1, 6))).astype("<i4")
        self.count = self.n + len(self.edge)
        if self.count > 500000:
            raise ValueError("The quadratic airframe exceeds the node budget")
        self.fixed = np.r_[bc.astype(bool), np.all(bc[self.edge], axis=1)]

    def codes(self, pairs):
        pair = np.sort(np.asarray(pairs, dtype=np.int64), axis=-1)
        return pair[..., 0] * self.n + pair[..., 1]

    def midpoints(self):
        return self.xyz[self.edge].mean(axis=1)

    def lagrange(self, coefficients):
        v = coefficients.copy()
        v[self.n :] += v[self.edge].mean(axis=1)
        return v

    def physical_forces(self, hierarchical):
        f = hierarchical.copy()
        for j in (0, 1):
            np.add.at(f, self.edge[:, j], -0.5 * hierarchical[self.n :])
        return f

    def zeros(self):
        return np.zeros((self.count, 3), dtype="<f8")

    def from_corners(self, faces, forces):
        """Project the three equivalent force vectors on each surface triangle.

        An affine traction integrating to these P1 vertex loads is unique.
        On edge (i,j), its integral against 4 λ_i λ_j is
        [3 (f_i + f_j) - f_k]/5. This preserves all affine virtual work.
        """
        ids = np.asarray(faces)
        f = np.asarray(forces, dtype="<f8")
        if (
            ids.ndim != 2
            or ids.shape[1] != 3
            or ids.dtype.kind not in "iu"
            or not len(ids)
            or ids.min() < 0
            or ids.max() >= self.n
            or f.shape != (len(ids), 3, 3)
            or not np.isfinite(f).all()
        ):
            raise ValueError("Supply three vertex IDs and three corner force vectors per triangle")
        key = self.codes(ids[:, FACE_EDGES])
        ix = np.searchsorted(self.keys, key)
        if ix.max() >= len(self.keys) or not np.array_equal(self.keys[ix], key):
            raise ValueError("Surface triangle has an edge outside the volume mesh")
        out = self.zeros()
        np.add.at(out, ids, f)
        h = (3 * f.sum(1, keepdims=True) - 4 * f[:, [2, 0, 1]]) / 5
        np.add.at(out, ix + self.n, h)
        return out


@dataclass
class Solution:
    coefficients: np.ndarray
    internal: np.ndarray
    history: list
    stats: dict


def solve(
    space,
    loads,
    *,
    young_pa=70e9,
    poisson=0.3,
    large=True,
    rule=4,
    initial=None,
    tolerance=1e-7,
    limit=3500,
    budget=512,
    progress=None,
    batch=10,
):
    """Static equilibrium under prescribed dead loads using a consistent Newton tangent."""
    if (
        not (0 < young_pa <= 1e13 and -0.99 < poisson < 0.5 and 1e-11 <= tolerance < 0.01)
        or type(large) is not bool
        or type(rule) is not int
        or rule not in (4, 14)
        or any(
            type(x) is not int or not 1 <= x <= cap
            for x, cap in ((limit, 20000), (budget, 768), (batch, 1000))
        )
    ):
        raise ValueError("Check material, integration rule and solver controls")
    force = np.asarray(loads, dtype="<f8")
    start = space.zeros() if initial is None else np.asarray(initial, dtype="<f8")
    if (
        force.shape != (space.count, 3)
        or start.shape != force.shape
        or not np.isfinite(force).all()
        or not np.isfinite(start).all()
        or np.any(start[space.fixed])
    ):
        raise ValueError("Check applied forces and initial field")
    k = Kernel(budget, binary="quadratic")

    def put(data):
        ptr = k.raw("reserve", data.nbytes)
        if not ptr:
            raise SolverError(-2)
        k.memory.write(k.store, data.tobytes(), ptr)
        return ptr

    def vector(ptr):
        return np.asarray(k.read(ptr, "d", 3 * space.count)).reshape(-1, 3)

    u = put(start)
    internal = put(space.zeros())
    info = put(np.zeros(16, dtype="<f8"))
    code = k.raw(
        "tet10_begin",
        put(space.xyz),
        space.n,
        space.count,
        put(space.cells),
        len(space.cells),
        put(space.fixed.astype(np.uint8)),
        u,
        put(force),
        internal,
        info,
        young_pa,
        poisson,
        int(large),
        rule,
        tolerance,
        limit,
    )
    history = []
    while True:
        stats = dict(zip(KEYS, k.read(info, "d", 16), strict=True))
        stats.pop("reserved")
        if progress:
            progress(stats)
        if code < 0:
            raise SolverError(code, stats)
        if not history or history[-1]["newton"] != stats["newton"]:
            history.append(stats)
        if not code:
            return Solution(vector(u), vector(internal), history, stats)
        code = k.raw("tet10_step", batch)


class Reanalysis:
    """Raise a solved, supported TET4 model to TET10 under fixed surface loads.

    This changes the interpolation of displacement and applied virtual work.
    It preserves the straight-sided geometry and the original vertex loads.
    It does not rerun the fluid solver or reinterpret support reactions as loads.
    """

    def __init__(self, result):
        from .sections10 import Surface

        s, f, stats = result.inputs, result.fields, result.stats
        if not (
            stats.get("solidState") == "converged"
            and stats.get("loadFactor") == 1
            and stats.get("heatState") == "off"
            and s.get("law") == "neo"
            and s.get("support") == "clamp"
            and s.get("thermalLoad") == "off"
            and not s.get("skinThicknessMm")
            and {"Points", "Held", "Tets", "Load", "Boundary", "Disp"} <= f.keys()
            and not {"NodeTemp", "Inertia", "SkinStress"} & f.keys()
        ):
            raise ValueError(
                "Use a converged full-load neo-Hookean TET4 field with clamps, "
                "surface forces and no additional thermal, membrane or inertia terms"
            )
        self.space = sp = Space(
            np.asarray(f["Points"]).reshape(-1, 3),
            np.asarray(f["Tets"]).reshape(-1, 4),
            f["Held"],
        )
        self.surface = Surface.from_nodal(
            sp,
            np.asarray(f["Boundary"]).reshape(-1, 3),
            np.asarray(f["Load"]).reshape(-1, 3),
        )
        self.material = {"young_pa": s["youngGpa"] * 1e9, "poisson": s["poisson"]}
        self.u4 = np.asarray(f["Disp"]).reshape(sp.n, 3).copy()

    def solve(
        self,
        *,
        rule=4,
        initial=None,
        tolerance=2e-8,
        limit=4000,
        budget=512,
        progress=None,
        batch=100,
    ):
        """Return a fresh TET10 solve. Supply hierarchical coefficients as a warm start."""
        return solve(
            self.space,
            self.surface.forces,
            **self.material,
            rule=rule,
            initial=initial,
            tolerance=tolerance,
            limit=limit,
            budget=budget,
            progress=progress,
            batch=batch,
        )

    def sections(self, solution=None, *, rule=4):
        """Integrate a TET10 solution or the original TET4 result when omitted."""
        from .sections10 import SectionModel

        return SectionModel(
            self.surface,
            solution.coefficients if solution is not None else self.u4,
            linear_space=solution is None,
            **self.material,
            rule=rule,
        )
