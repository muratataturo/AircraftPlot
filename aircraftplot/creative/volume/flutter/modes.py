"""Elastic modes of the supported NASA wingbox, including its offset members."""

from dataclasses import dataclass

import numpy as np
from scipy import sparse
from scipy.sparse.linalg import LinearOperator, eigsh, splu

from ..wingbox import shell
from .mass import assemble


@dataclass
class Basis:
    omega: np.ndarray
    vectors: np.ndarray
    summary: dict


def stiffness(deck, shell_a, shell_b):
    model = shell.Model(deck, shell_a=shell_a, shell_b=shell_b)
    force, matrix = model.assemble(np.zeros_like(deck.force))
    if np.linalg.norm(force) > 1e-3:
        raise ValueError("Unexpected initial stress")
    return matrix


def elastic(K, M, count):
    """Shift-invert at zero. The inertia can be semidefinite on drilling axes."""
    diagonal = K.diagonal()
    if not np.all(diagonal > 0):
        raise ValueError("Unsupported elastic direction")
    scale = 1.0 / np.sqrt(diagonal)
    D = sparse.diags(scale)
    A = (D @ K @ D).tocsc()
    B = (D @ M @ D).tocsr()
    A.sort_indices()
    lu = splu(A, permc_spec="MMD_AT_PLUS_A", diag_pivot_thresh=0, options={"SymmetricMode": True})
    inv = LinearOperator(A.shape, matvec=lu.solve)
    values, modes = eigsh(
        A,
        k=count,
        M=B,
        sigma=0,
        which="LM",
        OPinv=inv,
        tol=3e-11,
        v0=np.random.default_rng(921).standard_normal(len(scale)),
    )
    if not np.all(values > 0):
        raise ValueError("Non-positive natural frequency")
    order = np.argsort(values)
    vectors = scale[:, None] * modes[:, order]
    # A stable sign convention, useful for comparing repeated calculations.
    pivot = np.argmax(np.abs(vectors.reshape(-1, 6, count)[:, :3, :].reshape(-1, count)), axis=0)
    sign = np.sign(vectors[(pivot // 3) * 6 + pivot % 3, np.arange(count)])
    return np.sqrt(values[order]), vectors * sign


def solve(wing, *, count=20, device_scale=1.0, rotations=True, shell_a=1.0, shell_b=1.0, K=None):
    if type(count) is not int or not 2 <= count <= 50:
        raise ValueError("Choose between two and fifty modes")
    deck = wing.solid
    mask = ~deck.held.ravel()
    if K is None:
        K = stiffness(deck, shell_a, shell_b)
    k = K[mask][:, mask]
    del K
    M, T, totals = assemble(
        wing, device_scale=device_scale, rotations=rotations, shell_a=shell_a, shell_b=shell_b
    )
    m = M[mask][:, mask]
    omega, reduced = elastic(k, m, count)
    inertia = m @ reduced
    residual = np.linalg.norm(k @ reduced - inertia * omega**2, axis=0) / np.linalg.norm(
        inertia * omega**2, axis=0
    )
    ortho = float(np.abs(reduced.T @ inertia - np.eye(count)).max())
    vectors = np.zeros((mask.size, count))
    vectors[mask] = reduced
    point = (T @ vectors).reshape(-1, 3, count)
    kg = np.array([r.kg for r in wing.devices]) * device_scale
    fraction = np.sum(kg[:, None] * np.sum(point**2, axis=1), axis=0)
    uh = vectors.reshape(-1, 6, count)[:, :3, :]
    peak = np.max(np.linalg.norm(uh, axis=1), axis=0)
    z = np.abs(uh).max(axis=0)
    if not (
        ortho < 1e-7
        and np.all(residual < 1e-4)
        and np.all(peak > 0)
        and np.all(fraction >= 0)
        and np.all(fraction <= 1 + 1.0e-7)
    ):
        raise ValueError(
            f"Invalid eigenvectors. Peak residual {residual.max():.5g}, orthogonality {ortho:.5g}"
        )
    tip = int(np.argmax(deck.x[:, 1]))
    settings = {
        "count": count,
        "device_scale": device_scale,
        "rotations": rotations,
        "shell_a": shell_a,
        "shell_b": shell_b,
    }
    report = {
        "settings": settings,
        "nodes": len(deck.x),
        "dofs": mask.size,
        "held": int((~mask).sum()),
        "free": int(mask.sum()),
        "maxOrthogonalityError": ortho,
        "zeroMassDiagonal": int(np.count_nonzero(m.diagonal() == 0)),
        "mass": totals,
        "tipNode": int(deck.ids[tip]),
        "modes": [
            {
                "mode": i + 1,
                "frequencyHz": float(omega[i] / (2 * np.pi)),
                "residual": float(residual[i]),
                "edgeParticipation": float(fraction[i]),
                "peak": float(peak[i]),
                "amplitudes": z[:, i].tolist(),
                "tip": uh[tip, :, i].tolist(),
            }
            for i in range(count)
        ],
    }
    return Basis(omega, vectors, report)
