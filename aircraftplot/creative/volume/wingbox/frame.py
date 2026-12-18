"""Exact rigid end offsets for additive three-component rotation vectors."""

from math import factorial, pi

import numpy as np
from numpy.polynomial.polynomial import polyder, polyval

I = np.eye(3)
SERIES = [np.array([(-1.0) ** j / factorial(2 * j + k) for j in range(15)]) for k in (1, 2)]


def outer(a, b):
    return a[..., :, None] * b[..., None, :]


def dot(a, b):
    return (a * b).sum(-1)


def cross_matrix(w):
    m = np.zeros((*w.shape[:-1], 3, 3))
    m[..., 0, 1] = -w[..., 2]
    m[..., 1, 2] = -w[..., 0]
    m[..., 2, 0] = -w[..., 1]
    return m - m.swapaxes(-1, -2)


def offsets(r, w, force=None):
    """Return R(r)w-w and Jacobian or Hessian contracted with end force.

    Power series in squared angle remove the zero-rotation singularity.
    A Newton iterate beyond pi radians is outside this model.
    """
    s = dot(r, r)
    if not (np.isfinite(s).all() and s.max() <= pi**2):
        raise ValueError("Rotation outside the supported branch")
    a, b = SERIES
    a0, b0, a1, b1 = [polyval(s, c)[..., None] for c in (a, b, polyder(a), polyder(b))]
    h = np.cross(r, w)
    q = np.cross(r, h)
    dh = -cross_matrix(w)
    dq = dot(r, w)[..., None, None] * I + outer(r, w) - 2 * outer(w, r)
    if force is None:
        return a0 * h + b0 * q, a0[..., None] * dh + b0[..., None] * dq + 2 * outer(
            a1 * h + b1 * q, r
        )
    a2 = polyval(s, polyder(a, 2))[..., None]
    b2 = polyval(s, polyder(b, 2))[..., None]
    g = (force[..., None, :] @ (a1[..., None] * dh + b1[..., None] * dq))[..., 0, :]
    return (
        2 * dot(force, a1 * h + b1 * q)[..., None, None] * I
        + 4 * dot(force, a2 * h + b2 * q)[..., None, None] * outer(r, r)
        + 2 * (outer(r, g) + outer(g, r))
        + b0[..., None]
        * (outer(force, w) + outer(w, force) - 2 * dot(force, w)[..., None, None] * I)
    )
