"""Finite-volume projection on a uniform staggered grid in units of l and U_H.

The last coordinate s points downstream. The two transverse coordinates may
have a symmetry plane at the lower boundary. All other faces allow through-flow
at ambient gauge pressure. Keep the normal velocities on the boundary as DOFs.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import cached_property
from math import prod

import numpy as np
from scipy import fft

WHOLE = slice(None)
LO = slice(None, -1)
HI = slice(1, None)
MID = slice(1, -1)


def face(axis, selector):
    return (WHOLE,) * axis + (selector,)


def average(a, axis):
    return (a[face(axis, LO)] + a[face(axis, HI)]) * 0.5


def centered(velocity):
    return tuple(average(u, i) for i, u in enumerate(velocity))


def divergence(velocity, h):
    return sum(np.diff(u, axis=i) for i, u in enumerate(velocity)) / h


def integral(a, axis, h):
    """Weight the two open faces by one half on a dual grid."""
    return (
        a.sum(dtype=float)
        - 0.5 * (a[face(axis, 0)].sum(dtype=float) + a[face(axis, -1)].sum(dtype=float))
    ) * h**3


@dataclass(frozen=True)
class Mesh:
    per_length: int = 12
    radius: float = 2.0
    upstream: float = 1.5
    depth: float = 6.5
    quarter: bool = True

    def __post_init__(self):
        if (
            type(self.per_length) is not int
            or not 4 <= self.per_length <= 80
            or type(self.quarter) is not bool
            or not all(
                type(v) in (int, float) and 1 <= v <= 32
                for v in (self.radius, self.upstream, self.depth)
            )
        ):
            raise ValueError("Check mesh dimensions, symmetry and resolution")
        if prod(self.shape) > 5_000_000:
            raise ValueError("Choose at most 5 million pressure cells")

    @property
    def h(self):
        return 1 / self.per_length

    @property
    def symmetry(self):
        return (self.quarter, self.quarter, False)

    @property
    def copies(self):
        return 4 if self.quarter else 1

    @property
    def shape(self):
        m = round(self.radius * self.per_length) * (1 if self.quarter else 2)
        return (
            m,
            m,
            round(self.upstream * self.per_length) + round(self.depth * self.per_length),
        )

    @property
    def origin(self):
        x = 0 if self.quarter else -self.shape[0] // 2
        return (
            x * self.h,
            x * self.h,
            -round(self.upstream * self.per_length) * self.h,
        )

    def axes(self, component=None):
        return tuple(
            x0 + (np.arange(n + int(i == component)) + (0 if i == component else 0.5)) * self.h
            for i, (x0, n) in enumerate(zip(self.origin, self.shape, strict=True))
        )

    def zeros(self, dtype=float):
        return tuple(
            np.zeros(tuple(n + int(i == j) for j, n in enumerate(self.shape)), dtype)
            for i in range(3)
        )

    @cached_property
    def inverse(self):
        # -Laplacian on pressure centers. At open faces p_ghost=-p; at a
        # symmetry plane p_ghost=p. Discrete separation of variables is exact.
        lam = 0.0
        for i, n in enumerate(self.shape):
            k = np.arange(n) + (0.5 if self.symmetry[i] else 1.0)
            theta = np.pi * k / (2 * n)
            lam = (
                lam
                + (2 / self.h * np.sin(theta).reshape(tuple(-1 if j == i else 1 for j in range(3))))
                ** 2
            )
        return -1 / lam

    def poisson(self, b):
        """Solve Laplacian(p)=b using orthogonal discrete sine/cosine bases."""
        # A half-sample shift at both ends of a mixed line gives DCT-IV.
        if self.quarter:
            work = fft.dst(b, type=2, axis=2, norm="ortho", workers=1)
            work = fft.dctn(work, type=4, axes=(0, 1), norm="ortho", workers=1, overwrite_x=True)
        else:
            work = fft.dstn(b, type=2, norm="ortho", workers=1)
        work *= self.inverse
        if self.quarter:
            work = fft.idctn(work, type=4, axes=(0, 1), norm="ortho", workers=1, overwrite_x=True)
            return fft.idst(work, type=2, axis=2, norm="ortho", workers=1, overwrite_x=True)
        return fft.idstn(work, type=2, norm="ortho", workers=1, overwrite_x=True)

    def subtract_gradient(self, velocity, pressure, dt):
        q = pressure * (dt / self.h)
        for i, v in enumerate(velocity):
            v[face(i, MID)] -= np.diff(q, axis=i)
            if not self.symmetry[i]:
                v[face(i, 0)] -= 2 * q[face(i, 0)]
            v[face(i, -1)] += 2 * q[face(i, -1)]

    def project(self, velocity, dt):
        for i in range(2):
            if self.symmetry[i]:
                velocity[i][face(i, 0)] = 0
        p = self.poisson(divergence(velocity, self.h) / dt)
        self.subtract_gradient(velocity, p, dt)
        return p


def _flux(speed, left, right, diffusion, bias):
    return 0.5 * speed * (left + right) - (diffusion + 0.5 * bias * np.abs(speed)) * (right - left)


def transport(velocity, h, nu, bias=0.15, symmetry=(True, True, False)):
    """Compute -div(u_j u_i) + nu Laplacian(u_i) on each dual volume.

    Interpolate transporting velocities to edges first. Each shared flux
    enters its two cells with opposite signs. At an outer boundary the
    advected quantity continues at zero normal derivative. A normal velocity
    has a half-width dual cell at either end. Transverse speeds are continued
    from the adjacent center there, preserving discrete continuity.
    """
    diff = nu / h
    output = []
    for i, q in enumerate(velocity):
        lo, hi = face(i, 0), face(i, -1)
        a = np.empty_like(q)
        left, right = q[face(i, LO)], q[face(i, HI)]
        f = _flux(0.5 * (left + right), left, right, diff, bias)
        a[face(i, MID)] = f[face(i, LO)] - f[face(i, HI)]
        a[lo] = 2 * (q[lo] ** 2 - f[lo])
        a[hi] = 2 * (f[hi] - q[hi] ** 2)
        for j, u in enumerate(velocity):
            if j == i:
                continue
            face_speed = np.empty(
                tuple(n + int(k == i) for k, n in enumerate(u.shape)), dtype=u.dtype
            )
            face_speed[face(i, MID)] = average(u, i)
            face_speed[lo] = u[lo]
            face_speed[hi] = u[hi]
            f = face_speed
            f[face(j, MID)] = _flux(f[face(j, MID)], q[face(j, LO)], q[face(j, HI)], diff, bias)
            for end in (0, -1):
                f[face(j, end)] *= q[face(j, end)]
            a += f[face(j, LO)] - f[face(j, HI)]
        if symmetry[i]:
            a[lo] = 0.0
        a /= h
        output.append(a)
    return tuple(output)


def outgoing(velocity, h):
    """Integrated convective flux of downstream momentum at the open faces."""
    w = velocity[2]
    flow = 0.0
    for end, sign in ((0, -1), (-1, 1)):
        flow += sign * (w[:, :, end] ** 2).sum(dtype=float)
        for i in (0, 1):
            # Sum from boundary-face centers after interpolating the normal
            # speed to the two s-edges of each face (half-weighted at ends).
            u = velocity[i][face(i, end)]
            q = w[face(i, end)]
            flow += sign * (u * average(q, 1)).sum(dtype=float)
    return flow * h * h
