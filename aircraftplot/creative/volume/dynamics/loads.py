"""Load vectors in the reference solid's node order, in newtons."""

from hashlib import sha256

import numpy as np

from ..modes import dimensions
from ..surface import VISCOUS_SCHEMA, check_pressure


def geometry(mesh):
    n, e, t = dimensions(mesh)
    xyz = np.frombuffer(mesh, "<f8", 3 * n, 56).reshape(n, 3)
    cells = np.frombuffer(mesh, "<u4", 4 * e, 56 + 24 * n).reshape(e, 4)
    faces = np.frombuffer(mesh, "<u4", 3 * t, 56 + 24 * n + 16 * e)
    if not np.isfinite(xyz).all() or max(cells.max(), faces.max()) >= n:
        raise ValueError("Invalid tetrahedral coordinates or connectivity")
    return xyz, cells, faces


def wall_force(mesh, data, *, component="total"):
    """Read the integrated pressure and two viscous tractions on a fixed wall."""
    xyz, _, faces = geometry(mesh)
    p = data.get("pressure", {})
    if (
        data.get("schema") != "aero-surface/1"
        or data.get("tetraSha256") != sha256(mesh).hexdigest()
        or data.get("geometry", {}).get("sha256") != mesh[8:40].hex()
        or p.get("schema") != VISCOUS_SCHEMA
    ):
        raise ValueError("Supply the matching fixed-wall full-span RANS load file")
    check_pressure(p, len(faces))
    rows = np.asarray(p["vectors"]).reshape(-1, 9)
    first = np.sort(np.unique(faces, return_index=True)[1])
    if not np.array_equal(first, rows[:, 0]):
        raise ValueError("Expected one force at each distinct surface vertex in order")
    force = np.zeros_like(xyz)
    values = rows[:, 1:4]
    if component == "total":
        values = values + rows[:, 4:7] + np.asarray(p["normalViscous"]).reshape(-1, 3)
    elif component != "pressure":
        raise ValueError("Select pressure or total forces")
    force[faces[first]] = values * p["dynamicPa"]
    return force


def patch_force(mesh, newtons, *, center=(0.45, 0.7, 0.5), radius=0.18, axis=2):
    """Smooth compact force on one surface patch, weighted by tributary area."""
    if (
        type(axis) is not int
        or axis not in range(3)
        or len(center) != 3
        or not 0 <= center[0] <= 1
        or not -1 <= center[1] <= 1
        or not 0 <= center[2] <= 1
        or not 0.01 <= radius <= 1
        or not 0 < abs(newtons) <= 1e9
    ):
        raise ValueError("Check force, patch center, radius and direction")
    xyz, _, faces = geometry(mesh)
    a, b, c = xyz[faces].reshape(-1, 3, 3).transpose(1, 0, 2)
    twice_area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
    area = np.bincount(faces, np.repeat(twice_area / 6, 3), minlength=len(xyz))
    box = np.ptp(xyz, axis=0)
    x, y, z = center
    delta = (xyz - xyz.min(0) - box * [x, (1 + y) / 2, z]) / (radius * box.max())
    weights = area * np.square(np.maximum(0.0, 1 - np.sum(delta**2, axis=1)))
    if not weights.sum() > 0:
        raise ValueError("No surface nodes under the load. Move the patch or increase its radius")
    result = np.zeros_like(xyz)
    result[:, axis] = newtons * weights / weights.sum()
    return result
