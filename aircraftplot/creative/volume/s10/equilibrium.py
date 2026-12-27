"""Static aeroelastic equilibrium with nonlinear rigid offsets.

Newton--Krylov on the independent structural degrees of freedom. The
co-rotational structural tangent is exact. Differentiate the follower
load along Krylov directions on the current mesh. Regularize *increments*
of the cover's nodal rotation differences near local loss of stiffness.
No artificial force or stiffness is allowed at the accepted state.
"""

from dataclasses import dataclass

import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import LinearOperator, gmres, splu

from .aero import Aero, Flow
from .structure import FILM, Constraints, structure

RELATIVE = 1.0e-6
ABSOLUTE = 5.0e-8
MAX_PRESSURE = 5000.0


class StepError(ValueError):
    """No accepted equilibrium at the attempted load."""


def factor(K):
    """Diagonal congruence and symmetric permutation preserve inertia."""
    diagonal = np.abs(K.diagonal())
    if not (np.min(diagonal) > 0 and np.isfinite(K.data).all()):
        raise StepError("Singular structural tangent")
    scale = 1.0 / np.sqrt(diagonal)
    d = diags(scale)
    a = (d @ K @ d).tocsc()
    a.sort_indices()
    lu = splu(
        a,
        permc_spec="MMD_AT_PLUS_A",
        diag_pivot_thresh=0.0,
        options={"SymmetricMode": True, "Equil": False},
    )
    if not np.array_equal(lu.perm_r, lu.perm_c):
        raise StepError("Cannot count tangent signs after row pivoting")
    pivots = lu.U.diagonal()
    if not (np.isfinite(pivots).all() and np.min(abs(pivots)) > 1e-15):
        raise StepError("Unresolved near-zero tangent pivot")

    def inverse(b):
        z = scale * lu.solve(scale * b)
        z += scale * lu.solve(scale * (b - K @ z))
        return z

    return inverse, int(np.count_nonzero(pivots < 0)), float(np.min(pivots))


def rotation_graph(wing, links):
    """Discrete surface gradient of rotation increments on the film."""
    quads = wing.solid.elements[0]
    panel = quads.nodes[quads.prop == FILM]
    edges = np.column_stack((panel.ravel(), np.roll(panel, 1, axis=1).ravel()))
    pairs = np.unique(np.sort(edges, axis=1), axis=0)
    dof = links.positions[pairs[:, :, None]] * 6 + np.arange(3, 6)
    rows = np.broadcast_to(np.arange(len(pairs) * 3).reshape(-1, 1, 3), dof.shape)
    v = np.broadcast_to(np.array([1.0, -1.0])[None, :, None], dof.shape)
    s = coo_matrix(
        (v.ravel(), (rows.ravel(), dof.ravel())), shape=(3 * len(pairs), 6 * links.n)
    ).tocsr()[:, links.movable]
    return s, (s.T @ s).tocsc()


def balance(wing, z, flow, pressure, residual):
    """Root plus applied loads in world axes about the fixed root node."""
    x = wing.solid.x
    origin = x[z.root]
    clamp = z.positions == z.root
    reaction = residual[clamp, :3].sum(0)
    # Total rotation vectors vanish at the clamp. Their conjugate
    # components are physical couples in the world frame here.
    moment = (residual[clamp, 3:] + np.cross(x[clamp] - origin, residual[clamp, :3])).sum(0)
    loads = pressure * flow.f
    force = loads.sum(0)
    torque = np.cross(flow.x - origin, loads).sum(0)
    ref = max(np.linalg.norm(loads, axis=1).sum(), 1.0)
    rf = float(np.linalg.norm(force + reaction) / ref)
    rm = float(np.linalg.norm(torque + moment) / (ref * wing.aero[1, 1]))
    return {
        "forceN": force.tolist(),
        "momentNm": torque.tolist(),
        "rootN": reaction.tolist(),
        "rootNm": moment.tolist(),
        "forceError": rf,
        "momentError": rm,
    }


@dataclass
class State:
    q: np.ndarray
    u: np.ndarray
    flow: Flow
    forces: np.ndarray
    history: list
    summary: dict


def correction(inv, r, T, u, load, aero, pressure, angle):
    """Apply the inverse structural tangent as a left preconditioner.

    The derivative of T.T is already included in the geometric stiffness.
    The Krylov product therefore only needs T.T @ (dF/du) @ T.
    """

    def op(w):
        x = (T @ w).reshape(u.shape)
        scale = 8.0e-8 / max(1.0e-27, np.max(abs(x[:, :3])), 0.1 * np.max(abs(x[:, 3:])))
        delta = (aero.wind(u + scale * x, pressure, angle)[0] - load) / scale
        return w - inv(T.T @ delta.ravel())

    rows = []
    matrix = LinearOperator((len(r),) * 2, matvec=op, dtype=float)
    dq, flag = gmres(
        matrix,
        inv(-r),
        maxiter=1,
        restart=8,
        rtol=1.0e-4,
        callback=rows.append,
        callback_type="pr_norm",
    )
    if flag or not np.isfinite(dq).all():
        raise StepError("Incomplete aerodynamic correction")
    return dq, len(rows)


class System:
    def __init__(self, wing):
        self.wing = wing
        self.links = Constraints(wing)
        self.model = structure(wing)
        self.D, self.H = rotation_graph(wing, self.links)
        self.grids = {}

    def grid(self, chord):
        if type(chord) is not int or not 2 <= chord <= 12:
            raise ValueError("Use 2 to 12 panels along the chord")
        if chord not in self.grids:
            self.grids[chord] = Aero(self.wing, chord * 6, chord)
        return self.grids[chord]

    def solve(self, angle, pressure, *, initial=None, chord=10, progress=None, limit=220):
        if not (-12.0 <= angle <= 12.0 and 0.0 <= pressure <= MAX_PRESSURE):
            raise ValueError("Use −12..12 deg incidence and 0..5000 Pa")
        aero = self.grid(chord)
        z = self.links
        q = np.zeros(z.reduced) if initial is None else np.asarray(initial, float).copy()
        if q.shape != (z.reduced,) or not np.isfinite(q).all():
            raise ValueError("Invalid initial displacement")
        tau = 0.0
        history = []
        for it in range(limit):
            u, T = z.expand(q)
            F, flow = aero.wind(u, pressure, angle)
            internal, k = self.model.assemble(u)
            f = internal - F
            r = T.T @ f.ravel()
            norm = float(np.linalg.norm(r))
            ref = float(np.linalg.norm(T.T @ F.ravel()))
            K = (T.T @ k @ T + z.geometric(u, f)).tocsc()
            del k
            K.eliminate_zeros()
            inv, neg, pivot = factor(K)
            row = {
                "step": it,
                "residual": norm,
                "loadNorm": ref,
                "negatives": neg,
                "pivot": pivot,
                "shiftNm": 0.0,
                "krylov": 0,
                "stepScale": 0.0,
                "tipRatio": flow.tip,
                "cl": flow.cl,
                "angleDeg": flow.alpha,
            }
            history.append(row)
            if norm <= max(ABSOLUTE, RELATIVE * ref) and neg == 0:
                check = balance(self.wing, z, flow, pressure, f)
                if max(check["forceError"], check["momentError"]) > 2.0e-6:
                    raise StepError("Failed force or moment balance")
                if progress:
                    progress(row)
                result = {
                    "chord": chord,
                    "span": 6 * chord,
                    "angleDeg": angle,
                    "qPa": pressure,
                    "tipRatio": flow.tip,
                    "tipDeg": flow.alpha,
                    "projectionDeg": flow.projected,
                    "cl": flow.cl,
                    "noPenetration": flow.res,
                    "maxRotationRad": float(np.max(np.linalg.norm(u[:, 3:], axis=1))),
                    "iterations": it,
                    "residual": norm,
                    "loadNorm": ref,
                    "negatives": neg,
                    "pivot": pivot,
                    **check,
                }
                return State(q, u, flow, F, history, result)
            if norm > 1.0e9:
                raise StepError("Unbounded iteration")
            # Near a weak film bifurcation a fixed floor can stall on a saddle.
            # Lower the search shift while retaining the positive-pivot test.
            floor = max(2.0e-6, 0.0003 * 0.6 ** max(0, it - 55))
            tau = max(tau * 0.5, floor) if neg else 0.0
            if neg:
                del inv
                while tau < 4.0:
                    inv, count, _ = factor(K + tau * self.H)
                    if not count:
                        break
                    del inv
                    tau *= 2.2
                else:
                    raise StepError("Cannot obtain a positive search tangent")
            dq, n = correction(inv, r, T, u, F, aero, pressure, angle)
            del K, inv
            scale = float(
                min(
                    1.0,
                    0.115 / max(np.max(abs(dq)), 1e-12),
                    0.067 / max(np.max(abs(self.D @ dq)), 1e-12),
                )
            )
            row.update(shiftNm=tau, krylov=n, stepScale=scale)
            if progress:
                progress(row)
            q += scale * dq
        raise StepError("Equilibrium not reached")
