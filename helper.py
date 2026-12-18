"""Small mathematical helpers retained for the original plotting notebooks."""

from math import comb

import numpy as np


def bernstein(n, i, t):
    return comb(n, i) * t**i * (1 - t) ** (n - i)


def bezier(n, t, q):
    return np.array([bernstein(n, i, t) for i in range(n + 1)]) @ np.asarray(q)


def turnover_3d(theta, n):
    """Rodrigues rotation matrix, normalizing the input axis."""
    axis = np.asarray(n, dtype=float)
    norm = np.linalg.norm(axis)
    if axis.shape != (3,) or not np.isfinite(norm) or norm == 0:
        raise ValueError("Rotation requires a non-zero 3D axis")
    x, y, z = axis / norm
    skew = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(theta) * skew + (1 - np.cos(theta)) * (skew @ skew)


def draw_aircraft(component_dict, axis_bounds):
    from matplotlib import pyplot as plt

    ax = plt.figure().add_subplot(projection="3d")
    for name, arr in component_dict.items():
        ax.scatter(*arr.T, label=name, s=1)
    ax.set(xlim=axis_bounds[0], ylim=axis_bounds[1], zlim=axis_bounds[2])
    ax.set_box_aspect(np.ptp(axis_bounds, axis=1))
    plt.show()
