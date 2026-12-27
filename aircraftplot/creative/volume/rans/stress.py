"""Recover *normal* viscous stress independently from the SA restart.

Restricted to a stationary no-slip wall, smooth surface, no wall functions,
Green–Gauss primitive gradients and the freestream-velocity normalization.
Integrate on the same median dual as the finite-volume solver. Always compare
the independently reconstructed tangential part with the SU2 surface output.
"""

import numpy as np

from .restart import COLUMNS, snapshot

PRISM = ((0, 1, 2), (5, 4, 3), (3, 4, 1, 0), (5, 2, 1, 4), (2, 5, 3, 0))
BRICK = ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7))


def restart(path, xyz):
    snapshot(path, len(xyz))
    u = np.memmap(path, mode="r", dtype="<f8", offset=20 + 33 * len(COLUMNS), shape=(len(xyz), 9))
    if (
        not np.isfinite(u).all()
        or not np.allclose(u[:, :3], xyz, rtol=1e-13, atol=1e-12)
        or u[:, 3].min() <= 0
    ):
        raise ValueError("The restart coordinates or state do not match the flow grid")
    return u


def gradients(xyz, cells, ids, velocity):
    """Accumulate sub-tetrahedra and oriented sub-faces adjacent to wall nodes."""
    if cells.shape[1] not in (6, 8) or np.any(velocity[ids] != 0):
        raise ValueError("Expected a no-slip prism or hexahedral wall")
    ix = np.full(len(xyz), -1, int)
    ix[ids] = np.arange(len(ids))
    elements = cells[(ix[cells] >= 0).any(1)]
    v = np.zeros(len(ids))
    flux = np.zeros((len(ids), 3, 3))
    center = xyz[elements].mean(1)
    for face in PRISM if cells.shape[1] == 6 else BRICK:
        patch = elements[:, face]
        fc = xyz[patch].mean(1)
        for i, j in zip(patch.T, np.roll(patch, -1, axis=1).T, strict=True):
            mid = (xyz[i] + xyz[j]) / 2
            # Half of this area multiplies each of the two velocities.
            area = np.cross(center - mid, fc - mid) / 2
            for p, q, sign in ((i, j, 1), (j, i, -1)):
                keep = ix[p] >= 0
                if not keep.any():
                    continue
                row = ix[p[keep]]
                sub = area[keep] * sign
                vol = np.abs(np.einsum("ij,ij->i", sub, mid[keep] - xyz[p[keep]])) / 3
                np.add.at(v, row, vol)
                # No surface flux of velocity at a fixed no-slip wall.
                np.add.at(flux, row, velocity[q[keep], :, None] * sub[:, None, :] / 2)
    if not np.isfinite(v).all() or v.min() <= 0:
        raise ValueError("Non-positive wall control volume")
    return flux / v[:, None, None]


def traction(gradient, mu, normal):
    """N/Pa splitting into tangential and normal forces at each wall vertex."""
    area = np.linalg.norm(normal, axis=1)
    if not (
        np.isfinite(mu).all()
        and mu.min() > 0
        and np.isfinite(gradient).all()
        and np.isfinite(area).all()
        and area.min() > 0
    ):
        raise ValueError("Invalid wall gradient, area or viscosity")
    dev = gradient + gradient.transpose(0, 2, 1)
    dev -= (2 / 3) * np.trace(gradient, axis1=1, axis2=2)[:, None, None] * np.eye(3)
    result = 2 * mu[:, None] * np.einsum("ijk,ik->ij", dev, normal)
    unit = normal / area[:, None]
    axial = np.einsum("ij,ij->i", result, unit)[:, None] * unit
    return result - axial, axial


def recover(xyz, cells, ids, state, normal, mu, skin_friction):
    velocity = state[:, 4:7] / state[:, 3:4]
    grad = gradients(xyz, cells, ids, velocity)
    tangent, axial = traction(grad, mu, normal)
    err = np.abs(tangent / np.linalg.norm(normal, axis=1)[:, None] - skin_friction)
    if not np.allclose(err, 0, rtol=0, atol=2e-7):
        raise ValueError(f"Wall gradient and SU2 skin friction differ by {err.max():.6g}")
    return axial, float(err.max())
