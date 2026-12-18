"""Load-controlled static equilibrium with explicit convergence and balance checks."""

import math
from dataclasses import dataclass

import numpy as np
from scipy.sparse import diags
from scipy.sparse.linalg import splu

from .loading import resultant

TOLERANCE = 1e-6


def linear_solve(K, free, b):
    """Symmetric equilibration, sparse LU and residual correction."""
    active = K[free][:, free].tocsc()
    diagonal = np.abs(active.diagonal())
    if diagonal.min() <= 0:
        raise ValueError("Unrestrained degree of freedom")
    scale = 1.0 / np.sqrt(diagonal)
    D = diags(scale)
    A = (D @ active @ D).tocsc()
    A.sort_indices()
    lu = splu(A, permc_spec="MMD_AT_PLUS_A", diag_pivot_thresh=0.0, options={"SymmetricMode": True})
    z = scale * lu.solve(scale * b)
    z += scale * lu.solve(scale * (b - active @ z))
    rel = float(np.linalg.norm(b - active @ z) / max(np.linalg.norm(b), 1e-30))
    if not math.isfinite(rel) or rel > 1e-5:
        raise ValueError("Linear correction failed its residual check")
    return z, rel


def peak(u):
    return float(np.max(np.linalg.norm(u, axis=1)))


def summary(deck, u, internal, load, large):
    reaction = np.where(deck.held, internal - load, 0.0)
    free = ~deck.held
    rel = float(np.linalg.norm((internal - load)[free]) / np.linalg.norm(load[free]))
    x = deck.x + u[:, :3] if large else deck.x
    origin = deck.x.mean(0)
    force = load[:, :3]
    applied = resultant(x, force, origin)
    balance = resultant(x, force + reaction[:, :3], origin)
    # This subcase has translational constraints only and no applied couples.
    reference = max(np.linalg.norm(force, axis=1).sum(), 1.0)
    span = np.ptp(deck.x[:, 1])
    nf = float(np.linalg.norm(balance[:3]) / reference)
    nm = float(np.linalg.norm(balance[3:]) / (reference * span))
    if not (rel <= TOLERANCE and nf < 2e-6 and nm < 2e-6):
        raise ValueError(f"Equilibrium checks failed: {rel:g}, {nf:g}, {nm:g}")
    i = int(np.linalg.norm(u[:, :3], axis=1).argmax())
    return {
        "relativeResidual": rel,
        "maxDispM": peak(u[:, :3]),
        "maxNode": int(deck.ids[i]),
        "maxVerticalM": float(u[:, 2].max()),
        "maxRotationRad": peak(u[:, 3:]),
        "loadN": applied[:3].tolist(),
        "loadMomentNm": applied[3:].tolist(),
        "originM": origin.tolist(),
        "reactionN": reaction[:, :3].sum(0).tolist(),
        "balanceN": balance[:3].tolist(),
        "balanceNm": balance[3:].tolist(),
        "relativeForce": nf,
        "relativeMoment": nm,
    }, reaction


@dataclass
class Result:
    u: np.ndarray
    load: np.ndarray
    reaction: np.ndarray
    report: dict


def linear(model, load):
    d = model.deck
    free = np.flatnonzero(~d.held.ravel())
    u = np.zeros_like(d.force)
    _, K = model.assemble(u)
    z, err = linear_solve(K, free, load.ravel()[free])
    u.ravel()[free] = z
    f = (K @ u.ravel()).reshape(u.shape)
    report, reaction = summary(d, u, f, load, False)
    report.update(linearResidual=err, strainEnergyJ=float((u * load).sum() / 2))
    return Result(u, load, reaction, report)


def nonlinear(model, load, *, steps=4, progress=None):
    """Use an exact tangent on total rotation vectors. Refine failed load steps."""
    if type(steps) != int or not 1 <= steps <= 32 or not np.isfinite(load).all():
        raise ValueError("Choose 1..32 initial load steps and finite loads")
    d = model.deck
    free = np.flatnonzero(~d.held.ravel())
    if np.linalg.norm(load.ravel()[free]) == 0:
        raise ValueError("Load the free structure")
    u = np.zeros_like(d.force)
    history = []
    states = []
    attempts = []
    done = 0.0
    queue = [i / steps for i in range(steps, 0, -1)]
    while queue:
        target = queue.pop()
        previous = u.copy()
        ext = load * target
        ref = ext.ravel()[free]
        trial = []
        for i in range(12):
            internal, K = model.assemble(u)
            b = ref - internal.ravel()[free]
            rel = float(np.linalg.norm(b) / np.linalg.norm(ref))
            row = {
                "factor": target,
                "iteration": i,
                "relative": rel,
                "maxDispM": peak(u[:, :3]),
                "maxRotationRad": peak(u[:, 3:]),
            }
            trial.append(row)
            if progress:
                progress(row)
            if rel <= TOLERANCE:
                del K
                report, reaction = summary(d, u, internal, ext, True)
                states.append({"factor": target, "iterations": i, **report})
                history += trial
                done = target
                break
            if rel > 1e7 or i == 11:
                del K
                break
            z, error = linear_solve(K, free, b)
            del K
            row.update(linearResidual=error, correctionMax=float(np.max(abs(z))))
            u.ravel()[free] += z
            if peak(u[:, 3:]) >= math.pi or peak(u[:, :3]) > 0.5 * np.ptp(d.x[:, 1]):
                break
        if done != target:
            if target - done < 1.0 / 128:
                raise ValueError("No converged co-rotational equilibrium. Inspect the load path.")
            attempts.append(trial)
            u = previous
            queue.extend((target, 0.5 * (target + done)))
    report.update(increments=states, history=history, rejected=attempts, tolerance=TOLERANCE)
    return Result(u, load, reaction, report)
