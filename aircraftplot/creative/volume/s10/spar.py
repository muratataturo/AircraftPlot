"""Independent recovery on the two faces of the aluminium spar.

Sample at element centres in reference coordinates. Through-thickness
kinematics follow each director's full rotation. This is a diagnostic,
not integration-point output from the co-rotational elements.
"""

from dataclasses import dataclass

import numpy as np

from ..wingbox.frame import offsets
from .structure import SPAR


@dataclass
class Faces:
    eid: np.ndarray
    centers: np.ndarray
    axial: np.ndarray
    mises: np.ndarray


def recover(wing, u):
    """Return engineering strain along 10° sweep (µε) and a stress proxy (MPa)."""
    d = wing.solid
    mid, thickness = d.shells[SPAR]
    young, _, nu = d.mat[mid]
    if u.shape != d.force.shape or not np.isfinite(u).all():
        raise ValueError("Invalid state for strain recovery")
    angle = np.deg2rad(10.0)
    span = np.array([np.sin(angle), np.cos(angle)])
    shape = {
        4: np.array([[-1.0, 1.0, 1.0, -1.0], [-1.0, -1.0, 1.0, 1.0]]) / 4,
        3: np.array([[-1.0, 1.0, 0.0], [-1.0, 0.0, 1.0]]),
    }
    ids, centers, axial, stress = [], [], [], []
    directors = np.zeros_like(d.x)
    directors[:, 2] = thickness / 2.0
    directors += offsets(u[:, 3:], directors)[0]
    xyz = d.x + u[:, :3]
    for group in d.elements[:2]:
        selected = group.prop == SPAR
        ids.append(group.eid[selected])
        grid = group.nodes[selected]
        x = d.x[grid]
        centers.append(x.mean(axis=1))
        if np.any(x[:, :, 2] != 0.0):
            raise ValueError("Expected a flat reference spar")
        grad = shape[grid.shape[1]]
        # Map derivatives in natural coordinates into the undeformed XY plane.
        jac = grad @ x[:, :, :2]
        pair = []
        for sign in (-1, 1):
            current = xyz[grid] + sign * directors[grid]
            f = np.linalg.solve(jac, grad @ current)
            eps = np.linalg.norm(span @ f, axis=1) - 1.0
            strain = 0.5 * (f @ f.swapaxes(1, 2) - np.eye(2))
            # St. Venant--Kirchhoff plane stress on Green--Lagrange strain.
            ex, ey, g = strain[:, 0, 0], strain[:, 1, 1], strain[:, 0, 1]
            sx = young * (ex + nu * ey) / (1.0 - nu**2)
            sy = young * (ey + nu * ex) / (1.0 - nu**2)
            xy = young * g / (1.0 + nu)
            vm = np.sqrt(sx**2 + sy**2 - sx * sy + 3 * xy**2)
            pair.append((eps * 1.0e6, vm * 1.0e-6))
        axial.append(np.stack([p[0] for p in pair], axis=-1))
        stress.append(np.stack([p[1] for p in pair], axis=-1))
    return Faces(*(np.concatenate(x) for x in [ids, centers, axial, stress]))


def stations(fields, y):
    """Chordwise range on the z− face. Do not infer missing sensor x positions."""
    rows = []
    for s in y:
        values = fields.axial[abs(fields.centers[:, 1] - s) <= 0.0035, 0]
        if len(values) < 2:
            raise ValueError("Empty spar strip")
        rows.append([float(values.min()), float(np.median(values)), float(values.max())])
    return rows


def extrema(fields):
    info = {}
    for name, value in (("axialMicro", fields.axial), ("misesMPa", fields.mises)):
        i, j = np.unravel_index(abs(value).argmax(), value.shape)
        info[name] = {
            "value": float(value[i, j]),
            "element": int(fields.eid[i]),
            "side": -1 if j == 0 else 1,
            "centerM": fields.centers[i].tolist(),
        }
    return info
