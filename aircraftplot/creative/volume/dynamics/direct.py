"""Implicit Newmark integration of the full system with reference-axis inertia relief."""

from dataclasses import dataclass

import numpy as np
from scipy import sparse
from scipy.sparse.linalg import LinearOperator, cg, splu

from .pulse import DEFAULT, Pulse
from .solid import Body, State


@dataclass
class Frame:
    step: int
    u: np.ndarray
    velocity: np.ndarray
    acceleration: np.ndarray
    state: State
    row: dict


@dataclass
class Run:
    pulse: Pulse
    history: list
    peaks: dict
    body: Body
    nonlinear: bool

    def summary(self):
        def absolute(key):
            return max(abs(row[key]) for row in self.history)

        return {
            "law": "neo-Hookean" if self.nonlinear else "linear",
            "nodes": len(self.body.xyz),
            "elements": len(self.body.cells),
            "dofs": self.body.mass.size,
            "constraints": 6,
            "steps": self.pulse.steps,
            "dtS": self.pulse.dt,
            "peaks": {k: v.row for k, v in self.peaks.items()},
            "maxIterations": max(r["iterations"] for r in self.history),
            "relativeResidual": absolute("relativeResidual"),
            "minJ": min(r["minJ"] for r in self.history),
            "maxAxisErrorM": absolute("axisErrorM"),
            "energyErrorJ": absolute("energyErrorJ"),
            "relativeEnergyError": absolute("energyErrorJ") / max(absolute("workJ"), 1e-30),
        }


def factor(matrix):
    """Use one sparse factor for small solids. Avoid LU fill on larger ones."""
    n = matrix.shape[0]
    if n <= 30000:
        return splu(matrix).solve
    inverse = 1 / matrix.diagonal()
    preconditioner = LinearOperator((n, n), matvec=lambda x: inverse * x)
    matrix = matrix.tocsr()

    def solve(rhs):
        result, code = cg(matrix, rhs, M=preconditioner, rtol=1e-11, maxiter=12000)
        if code != 0:
            raise ValueError("Effective stiffness iteration did not converge")
        return result

    return solve


def integrate(
    mesh,
    result,
    force,
    pulse=DEFAULT,
    *,
    nonlinear=True,
    tolerance=1.0e-8,
    max_iterations=12,
    observe=None,
    probe=None,
):
    """Average acceleration (beta=1/4, gamma=1/2), starting from rest.

    A modified Newton solve uses the same elastic tangent at every iteration.
    The accepted residual uses the actual first Piola stress and current
    accelerations. A failed step raises before it can appear in the history.
    """
    if (
        type(nonlinear) is not bool
        or not 1e-12 <= tolerance <= 1e-3
        or type(max_iterations) is not int
        or not 1 <= max_iterations <= 100
    ):
        raise ValueError("Check material law, tolerance and iteration limit")
    body = Body(mesh, result, force)
    if probe is None:
        probe = int(np.argmax(body.xyz[:, 1]))
    if type(probe) is not int or not 0 <= probe < len(body.xyz):
        raise ValueError("Invalid probe node")
    m = body.mass
    total = m.sum() / 3
    dt = pulse.dt
    alpha = 2 * pulse.damping * body.omega1
    c = 4 / dt**2
    effective = c + 2 * alpha / dt
    solve = factor(body.stiffness() + sparse.diags(effective * m, format="csc"))
    ref_norm = np.linalg.norm(body.load) * abs(pulse.height)
    if ref_norm < 1e-12 or np.linalg.norm(body.load) < 1e-10 * np.linalg.norm(force):
        raise ValueError("The force contains no usable elastic excitation")
    work, dissipated = 0.0, 0.0
    history, peaks = [], {}
    load = pulse.load
    u = np.zeros_like(m)
    v, a = u.copy(), u.copy()
    for i, time in enumerate(pulse.times):
        if not i:
            un, vn, an = u, v, a
            state = body.evaluate(un, nonlinear)
            iterations, error = 0, 0.0
        else:
            u0 = u + dt * v + (dt * dt / 4) * a
            v0 = v + 0.5 * dt * a
            external = load[i] * body.load
            # No mass inverse is needed. K0 annihilates the rigid basis,
            # so the constraint projection commutes with this inverse
            # when the right-hand side is projected as a force.
            rhs = external + m * (effective * u0 - alpha * v0)
            un = body.constrain(solve(rhs))
            for iterations in range(1, max_iterations + 1):
                an = c * (un - u0)
                vn = v0 + 0.5 * dt * an
                state = body.evaluate(un, nonlinear)
                residual = body.balance(external - state.force - m * (an + alpha * vn))
                error = float(np.linalg.norm(residual) / ref_norm)
                if error <= tolerance:
                    break
                if not np.isfinite(error):
                    raise ValueError("Non-finite dynamic residual")
                un = body.constrain(un + solve(residual))
            else:
                raise ValueError(f"Dynamic step {i} failed ({error:.3g}). Refine the time step")
            mid = 0.5 * (vn + v)
            dissipated += alpha * dt * ((m * mid) @ mid)
            work += 0.5 * (load[i] + load[i - 1]) * (body.load @ (un - u))

        kinetic = float(0.5 * ((m * vn) @ vn))
        disp = np.linalg.norm(un.reshape(-1, 3), axis=1)
        vm = state.equivalent()
        row = {
            "step": i,
            "timeS": float(time),
            "load": float(load[i]),
            "iterations": iterations,
            "relativeResidual": error,
            "rmsM": float(np.sqrt(((m * un) @ un) / total)),
            "maxM": float(disp.max()),
            "peakNode": int(disp.argmax()),
            "probeNode": probe,
            "probeZM": float(un[3 * probe + 2]),
            "maxVonMisesPa": float(vm.max()),
            "peakElement": int(vm.argmax()),
            "minJ": float(state.determinant.min()),
            "kineticJ": kinetic,
            "elasticJ": state.energy,
            "workJ": float(work),
            "dissipatedJ": float(dissipated),
            "energyErrorJ": float(kinetic + state.energy + dissipated - work),
            "axisErrorM": float(np.linalg.norm(body.g.T @ un) / np.sqrt(total)),
        }
        if not all(np.isfinite(vv) for vv in row.values()):
            raise ValueError("Non-finite dynamic results")
        frame = Frame(i, un, vn, an, state, row)
        for key in ("rmsM", "maxM", "maxVonMisesPa"):
            if not i or row[key] > peaks[key].row[key]:
                peaks[key] = frame
        history.append(row)
        if observe is not None:
            observe(frame)
        u, v, a = un, vn, an
    return Run(pulse, history, peaks, body, nonlinear)
