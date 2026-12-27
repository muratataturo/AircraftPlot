"""Ground vibration test (GVT) comparison with the 32 optical markers."""

import numpy as np
from scipy.spatial import cKDTree

from ..flutter.modes import elastic
from .structure import masses
from .study import measurements


def mac(x, y):
    """Unweighted modal assurance, invariant to amplitude and sign."""

    def norm(z):
        v = np.linalg.norm(z, axis=1)
        if not (np.isfinite(v).all() and np.min(v) > 0):
            raise ValueError("Empty mode")
        return z / v[:, None]

    return (norm(x) @ norm(y).T) ** 2


def compare(wing, hz, modes):
    reference = measurements()["modes"][wing.key]
    loc = np.array(reference["xyzM"])
    z = np.array(reference["z"])
    freq = np.array(reference["hz"])
    d = wing.solid
    distance, index = cKDTree(d.x).query(loc)
    # Nearest-grid rigid extension. Some markers are outside the FEM:
    # retain their distance, and provide a second MAC with a distance cut.
    a = modes[:, index]
    vz = a[:, :, 2] + np.cross(a[:, :, 3:], loc - d.x[index])[..., 2]
    near = distance <= 0.015
    pairs = mac(z, vz)
    sign = np.where(np.sum(z * vz[:3], axis=1) < 0, -1.0, 1.0)
    scaled = sign / np.max(np.abs(vz[:3]), axis=1)
    actual = z / np.max(np.abs(z), axis=1)[:, None]
    return {
        "hz": hz.tolist(),
        "measuredHz": freq.tolist(),
        "percent": ((hz[:3] / freq - 1.0) * 100.0).tolist(),
        "mac": pairs.tolist(),
        "mac15mm": mac(z[:, near], vz[:, near]).tolist(),
        "nearCount": int(near.sum()),
        "distanceM": distance.tolist(),
        "markerId": d.ids[index].tolist(),
        "xyzM": loc.tolist(),
        "predictedZ": (scaled[:, None] * vz[:3]).tolist(),
        "measuredZ": actual.tolist(),
        "markerScale": scaled.tolist(),
    }


def ground(system, count=10):
    if type(count) is not int or not 3 <= count <= 24:
        raise ValueError("Request 3 to 24 modes")
    wing = system.wing
    z = system.links
    _, T, r, K, _ = z.evaluate(system.model, np.zeros(z.reduced))
    if np.linalg.norm(r) > 1.0e-6:
        raise ValueError("Initial stress found")
    M, stats = masses(wing)
    m = (T.T @ M @ T).tocsc()
    omega, basis = elastic(K, m, count)
    force = (m @ basis) * omega**2
    residual = K @ basis - force
    relative = np.linalg.norm(residual, axis=0) / np.linalg.norm(force, axis=0)
    orthogonal = float(np.max(abs(basis.T @ (m @ basis) - np.eye(count))))
    if not (np.max(relative) < 3e-5 and orthogonal < 1e-7):
        raise ValueError("Mode residual or mass orthogonality check failed")
    vectors = (T @ basis).T.reshape(count, -1, 6)
    comparison = compare(wing, omega / (2 * np.pi), vectors)
    comparison.update(
        configuration=wing.key,
        sparMm=wing.spar_mm,
        mass=stats,
        residual=relative.tolist(),
        orthogonality=orthogonal,
        reducedDof=z.reduced,
        nodes=len(wing.solid.x),
    )
    return comparison, vectors
