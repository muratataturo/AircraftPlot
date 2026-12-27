"""Incompressible vortex rings on the current, nonplanar lifting surface.

Uniform potential-flow wake along the wind, mirrored half-wing. Control
points at 3/4 chord, normal pressure jumps applied at 1/4 chord. The
dimensionless circulation uses unit speed. No drag polar or stall model.
"""

from dataclasses import dataclass

import numpy as np
from scipy.linalg import solve

from ..flutter.aero import spline
from ..wingbox import frame


@dataclass
class Flow:
    x: np.ndarray
    f: np.ndarray
    normal: np.ndarray
    area: np.ndarray
    circulation: np.ndarray
    res: float
    cp: np.ndarray
    mesh: np.ndarray
    cl: float = 0.0
    tip: float = 0.0
    alpha: float = 0.0
    projected: float = 0.0


def dot(a, b):
    return np.einsum("...i,...i->...", a, b)


def unit(x):
    h = np.sqrt(dot(x, x))
    if not (np.isfinite(h).all() and np.min(h) > 1e-14):
        raise ValueError("Degenerate vortex ring")
    return x / h[..., None]


def influence(p, n, a, b, v):
    # matrix of normal component of Biot-Savart. Coordinates in metres.
    def finite(x, y):
        # cross(b-a, point-a) = cross(r1,r2)
        ab = (y - x).reshape(-1, 3)
        r = p[:, None] - x.reshape(-1, 3)
        s = r - ab
        g = np.cross(ab, r)
        h = dot(g, g)
        val = dot(ab, unit(r) - unit(s)) * dot(g, n[:, None])
        return np.divide(val, h, out=np.zeros_like(h), where=h > 1e-30).reshape(
            len(p), *x.shape[:2]
        )

    def wake(x):
        r = p[:, None] - x
        g = np.cross(v, r)
        h = dot(g, g)
        val = (1 + dot(v, unit(r))) * dot(g, n[:, None])
        return np.divide(val, h, out=np.zeros_like(h), where=h > 1e-26)

    # ring leading edge from inner to outer. right and left legs point downstream/upstream.
    span = finite(a[:-1], a[1:])
    side = finite(a, b)
    wakeleg = wake(b[:, -1])
    w = span + np.diff(side, axis=1)
    w[:, :, :-1] -= span[:, :, 1:]
    w[:, :, -1] += np.diff(wakeleg, axis=1)
    return w.reshape(len(p), -1)


def vlm(corners, v, mirror=True):
    # corners indexed span then chord
    front = 0.75 * corners[:, :-1] + 0.25 * corners[:, 1:]
    back = np.concatenate([front[:, 1:], corners[:, -1:]], axis=1)
    mid = 0.5 * (front[:-1] + front[1:])
    chord = np.diff(0.5 * (corners[:-1] + corners[1:]), axis=1)
    span = np.diff(front, axis=0)
    p = (mid + 0.5 * chord).reshape(-1, 3)
    da = np.cross(chord, span)
    n = unit(da).reshape(-1, 3)
    A = influence(p, n, front, back, v)
    if mirror:
        flip = np.array([1.0, -1.0, 1.0])
        A -= influence(p, n, front * flip, back * flip, v)
    A /= 4 * np.pi
    rhs = -(n @ v)
    gam = solve(A, rhs)
    res = float(np.max(np.abs(A @ gam - rhs)))
    g = gam.reshape(mid.shape[:2])
    # jump of the bound circulation at successive quarter chords
    dg = np.diff(g, axis=1, prepend=0.0)
    ds = np.gradient(g, axis=0)
    # area-weighted pressure from the discrete surface gradient of the potential jump
    m = 2 * (dg[:, :, None] * np.cross(v, span) + ds[:, :, None] * np.cross(chord, v))
    force = dot(n, m.reshape(-1, 3))[:, None] * n
    area = np.sqrt(dot(da, da)).ravel()
    if not res < 1e-8:
        raise ValueError("Non-penetration residual too large")
    return Flow(
        x=mid.reshape(-1, 3),
        f=force,
        normal=n,
        area=area,
        circulation=gam,
        res=res,
        cp=dot(force, n) / area,
        mesh=corners,
    )


class Aero:
    def __init__(self, wing, ns=60, nc=10):
        if not (type(ns) is type(nc) is int and 4 <= ns <= 72 and 1 <= nc <= 12):
            raise ValueError("Select 4..72 span and 1..12 chord panels")
        rows = np.linspace(*wing.aero, ns + 1)
        mesh = np.broadcast_to(rows[:, None, :3], (ns + 1, nc + 1, 3)).copy()
        mesh[:, :, 0] += np.linspace(0, 1, nc + 1) * rows[:, 3, None]
        self.mesh = mesh
        self.points = wing.points
        nodes = wing.solid.x[self.points]
        self.arm = np.zeros_like(nodes)
        self.arm[:, 2] = -nodes[:, 2]
        H, _ = spline(nodes, mesh.reshape(-1, 3))
        # The two SET1 points at the root belong to the rigid clamp.
        # Exactly interpolate their line to avoid a gap at the symmetry plane.
        root = np.flatnonzero(nodes[:, 1] == 0.0)
        a, b = root[np.argsort(nodes[root, 0])]
        weight = (mesh[0, :, 0] - nodes[a, 0]) / (nodes[b, 0] - nodes[a, 0])
        H[: nc + 1] = 0.0
        H[: nc + 1, a] = 1.0 - weight
        H[: nc + 1, b] = weight
        self.H = H
        temp = H.reshape(ns + 1, nc + 1, -1)
        side = 0.75 * temp[:, :-1] + 0.25 * temp[:, 1:]
        self.load = 0.5 * (side[:-1] + side[1:]).reshape(ns * nc, -1)
        self.area = 0.5 * sum(rows[[0, -1], 3]) * rows[-1, 1]

    def map(self, u):
        """Project off-plane supports by exact rotating arms before TPS."""
        a = u[self.points]
        delta, j = frame.offsets(a[:, 3:], self.arm)
        return self.mesh + (self.H @ (a[:, :3] + delta)).reshape(self.mesh.shape), j

    def wind(self, u, q, deg):
        x, j = self.map(u)
        t = np.deg2rad(deg)
        v = np.array([np.cos(t), 0.0, np.sin(t)])
        flow = vlm(x, v)
        # Pull back the force using the transpose of the displacement map.
        local = self.load.T @ flow.f * q
        F = np.zeros_like(u)
        F[self.points, :3] = local
        F[self.points, 3:] = np.einsum("nji,nj->ni", j, local)

        flow.cl = float(flow.f.sum(0) @ np.array([-v[2], 0.0, v[0]]) / self.area)
        flow.tip = float(x[-1, :, 2].mean()) / self.mesh[-1, 0, 1]
        axis = unit(x[-1, -1] - x[-1, 0])
        section = unit(np.cross(axis, np.mean(x[-1] - x[-2], axis=0)))
        flow.alpha = float(np.rad2deg(np.arctan2(v @ section, v @ axis)))
        flow.projected = float(deg - np.rad2deg(np.arctan2(axis[2], axis[0])))

        return F, flow
