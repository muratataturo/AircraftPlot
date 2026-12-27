"""Ritz projection for varying two shell families and the control surface masses.

Only the reference subspace is retained. Each family is assembled separately
because the elements have disjoint property IDs. We interpolate projected
increments, never critical pressures. An off-grid assembly tests this model.
"""

from dataclasses import dataclass

import numpy as np
from scipy import linalg

from . import mass, modes
from .roots import System

LEVELS = (-0.10, -0.05, 0.05, 0.10)


def project(wing, vectors, a, b):
    k = vectors.T @ (modes.stiffness(wing.solid, a, b) @ vectors)
    mat, _, totals = mass.assemble(wing, shell_a=a, shell_b=b)
    m = vectors.T @ (mat @ vectors)
    return np.stack([0.5 * (v + v.T) for v in (k, m)]), totals["totalKg"]


def factors(x):
    return np.array([(10 * x) ** p for p in range(1, 5)])


@dataclass
class Design:
    base: np.ndarray
    coefficients: np.ndarray
    edge: np.ndarray
    weights: np.ndarray
    errors: dict

    def matrices(self, a=1.0, b=1.0, scale=1.0):
        if not (0.9 <= a <= 1.1 and 0.9 <= b <= 1.1 and 0.9 <= scale <= 1.1):
            raise ValueError("Use a multiplier between 0.9 and 1.1")
        change = np.stack((factors(a - 1), factors(b - 1)))
        k, m = self.base + np.einsum("ad,adqij->qij", change, self.coefficients)
        m += (scale - 1) * self.edge
        kg = float(self.weights @ [1, a - 1, b - 1, scale - 1])
        return k, m, kg

    def transform(self, wing, table, a, b, scale, damping=0.0):
        """Independent modal diagonalization of the perturbed matrices."""
        k, m, kg = self.matrices(a, b, scale)
        values, y = linalg.eigh(k, m)
        if min(values) <= 0:
            raise ValueError("Non-positive structural eigenvalue")
        system = System(
            np.sqrt(values),
            table.k,
            y.T @ table.force @ y,
            2 * wing.velocity / wing.chord,
            damping=damping,
        )
        return system, y, kg


def reduce(wing, table, progress=None):
    vectors = table.basis.vectors
    ref, kg = project(wing, vectors, 1, 1)
    edge, _ = mass.devices(wing)
    device = vectors.T @ (edge @ vectors)
    weights = [kg]
    coefficients = []
    # Quartic in relative thickness, with the exact reference intercept.
    vandermonde = np.stack([factors(x) for x in LEVELS])
    for i in (0, 1):
        values = []
        for x in LEVELS:
            inputs = [1, 1]
            inputs[i] += x
            data, total = project(wing, vectors, *inputs)
            values.append(data - ref)
            if progress:
                progress(*inputs)
        coefficients.append(np.einsum("dp,pqij->dqij", linalg.inv(vandermonde), values))
        weights.append((total - kg) / LEVELS[-1])
    weights.append(table.basis.summary["mass"]["edgeKg"])
    base = np.stack((np.diag(table.basis.omega**2), np.eye(len(table.basis.omega))))
    model = Design(base, np.stack(coefficients), device, np.asarray(weights), {})
    test, check_kg = project(wing, vectors, 1.063, 0.957)
    k, m, total = model.matrices(1.063, 0.957)
    for name, result, target in [
        ("K0", base[0], ref[0]),
        ("M0", base[1], ref[1]),
        ("K", k, test[0]),
        ("M", m, test[1]),
    ]:
        error = float(linalg.norm(result - target) / linalg.norm(target))
        if not error < 1e-5:
            raise ValueError(f"Projection error {name} {error}")
        model.errors[name] = error
    if abs(check_kg - total) > 1e-6:
        raise ValueError("Inconsistent design mass")
    return model
