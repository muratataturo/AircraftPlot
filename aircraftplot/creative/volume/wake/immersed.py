"""Volume drag on the schematic TET4 body and equal-and-opposite nodal loads.

This is a diffuse resistance in a fixed grid. No claim of a sharp no-slip
wall, resolved hub boundary layer, blade wake or pressure-only surface load.
"""

from __future__ import annotations

from dataclasses import dataclass
from hashlib import sha256
from itertools import product
from math import isfinite, pi, sqrt

import numpy as np
from scipy import sparse
from scipy.optimize import root
from scipy.special import softmax

from ...rotor import GRAVITY, RHO
from ..dynamics.loads import geometry
from .mac import Mesh


@dataclass(frozen=True)
class Plan:
    length: float
    diameter: float
    origin: tuple
    hub_z: float
    mass: float
    coaxial: bool

    @classmethod
    def of(cls, d):
        if d.get("layout") != "multi" or d.get("rotors") != 4 or d.get("engines") not in (4, 8):
            raise ValueError("Use a four-axis multirotor")
        r = min(0.5 * d["width"], 0.245 * d["length"])
        diameter = d["diameter"]
        length = max(2 * r * 1.47 + diameter, diameter * 1.07 * sqrt(2))
        coaxial = d["engines"] == 8
        # Match the structural shape used by loft.surfaces. A coaxial
        # pair is represented by a single disk halfway between both rotors.
        z = (0.765 if coaxial else 1.04) * r
        return cls(length, diameter, (0.5 * d["length"], 0.0, z), 0.765 * r, d["mass"], coaxial)

    @property
    def ratio(self):
        return self.diameter / self.length

    @property
    def hubs(self):
        delta = self.length / sqrt(8)
        return np.array(
            [
                [a * delta + self.origin[0], b * delta, self.hub_z]
                for a, b in product((-1, 1), repeat=2)
            ]
        )

    def coords(self, xyz):
        return (xyz - np.asarray(self.origin)) * [1.0, 1.0, -1.0] / self.length


def nodal_volumes(xyz, cells):
    edge = xyz[cells[:, 1:]] - xyz[cells[:, :1]]
    volume = np.linalg.det(edge) / 6
    if not np.all(volume > 0):
        raise ValueError("A TET4 cell is inverted or flat")
    v = np.bincount(cells.ravel(), weights=(volume / 4).repeat(4), minlength=len(xyz))
    if np.any(v <= 0):
        raise ValueError("Unconnected solid nodes")
    return v


def hub_weights(plan: Plan, xyz):
    """Nonnegative thrust footprints with exact x, y first moments per hub."""
    col = []
    for point in plan.hubs:
        q = (xyz - point) / plan.length
        cost = (q * q).sum(axis=1)
        active = np.flatnonzero(cost < 0.09**2)
        if len(active) < 3:
            raise ValueError("Refine the motor mounts")
        arm = q[active, :2] / 0.03
        exponent = -cost[active] / (2 * 0.022**2)

        def weights(p, exponent=exponent, arm=arm):
            return softmax(exponent + arm @ p)

        fit = root(lambda p, weights=weights, arm=arm: weights(p) @ arm, np.zeros(2))
        w = np.zeros(len(q))
        w[active] = weights(fit.x)
        if not np.linalg.norm(w @ q[:, :2]) < 1e-10:
            raise ValueError("The rotor center lies outside its supporting nodes")
        col.append(w)
    return np.stack(col, axis=1)


@dataclass
class Coupling:
    indices: np.ndarray
    gather: sparse.csr_matrix
    resistance: sparse.csr_matrix


def _coupling(mesh, points, volume, axis, penalty):
    # H has eight weights per solid node, each row reproduces constants and
    # all linear functions exactly. Keep only used Eulerian faces in memory.
    coords = (points - np.asarray(mesh.origin)) / mesh.h - 0.5
    coords[:, axis] += 0.5
    origin = np.floor(coords).astype(int)
    s = coords - origin
    shape = tuple(n + int(i == axis) for i, n in enumerate(mesh.shape))
    if origin.min() < 1 or np.any(origin + 1 >= np.array(shape) - 1):
        raise ValueError("Increase wake domain around the airframe")
    offsets = np.array(list(product((0, 1), repeat=3)))
    ijk = origin[:, None, :] + offsets
    ids = np.ravel_multi_index(ijk.transpose(2, 0, 1), shape)
    indices, remap = np.unique(ids.ravel(), return_inverse=True)
    vals = np.prod(np.where(offsets[None, :, :], s[:, None, :], 1 - s[:, None, :]), axis=2)
    H = sparse.csr_matrix(
        (vals.ravel(), remap.ravel(), np.arange(len(points) + 1) * 8),
        shape=(len(points), len(indices)),
    )
    # Volume-weighted transpose gives the opposite grid force. Its power is
    # -penalty * sum(volume * |H u|^2) for a fixed body.
    block = (H.T @ sparse.diags(volume * (penalty / mesh.h**3)) @ H).tocsr()
    return Coupling(indices, H, block)


class Immersed:
    def __init__(self, mesh: Mesh, plan: Plan, tetra, *, penalty=60.0):
        if mesh.quarter:
            raise ValueError("Use the full domain with a structural body")
        if type(penalty) not in (float, int) or not isfinite(penalty) or not 0 < penalty <= 1000:
            raise ValueError("Select a nonzero dimensionless resistance up to 1000")
        self.mesh = mesh
        self.plan = plan
        self.tetraSHA256 = sha256(tetra).hexdigest()
        self.penalty = penalty
        self.xyz, cells, _ = geometry(tetra)
        self.points = plan.coords(self.xyz)
        self.volume = nodal_volumes(self.xyz, cells) / plan.length**3
        self.hubs = hub_weights(plan, self.xyz)
        self.axes = tuple(_coupling(mesh, self.points, self.volume, j, penalty) for j in range(3))
        self.rate = max(float(c.resistance.sum(axis=1).max()) for c in self.axes)

    def force(self, velocity, rhs):
        axial = 0.0
        for i, (u, a, c) in enumerate(zip(velocity, rhs, self.axes, strict=True)):
            drag = c.resistance @ u.ravel()[c.indices]
            a.flat[c.indices] -= drag
            if i == 2:
                axial = float(drag.sum() * self.mesh.h**3)
        return axial

    def interpolate(self, velocity):
        return np.stack(
            [c.gather @ v.ravel()[c.indices] for c, v in zip(self.axes, velocity, strict=True)],
            axis=1,
        )

    def reactions(self, velocity):
        return self.penalty * self.volume[:, None] * self.interpolate(velocity)


def trimmed(body: Immersed, field, rho=RHO):
    """Scale to vertical equilibrium at fixed dimensionless viscosity and drag.

    The remaining horizontal forces and moments are reported. Structural
    inertia relief removes the associated rigid accelerations separately.
    """
    plan = body.plan
    if not (
        body.mesh == field.mesh
        and 0.1 <= rho <= 2.0
        and abs(field.summary["prescribed"] - 2 * pi * plan.ratio**2) < 1e-10
    ):
        raise ValueError("Incompatible pressure grid, rotor size or density")
    raw = body.reactions(field.velocity)
    thrust_nd = field.summary["prescribed"]
    lost = float(raw[:, 2].sum() / thrust_nd)
    if not -0.2 < lost < 0.75:
        raise ValueError("No useful vertical thrust balance")
    weight = plan.mass * GRAVITY
    thrust = weight / (1 - lost)
    unit = thrust / thrust_nd
    speed = sqrt(unit / rho) / plan.length
    down = raw * [1.0, 1.0, -1.0] * unit
    pull = np.zeros_like(down)
    pull[:, 2] = body.hubs.sum(axis=1) * thrust / 4
    flow = body.interpolate(field.velocity)
    watts = thrust * speed * field.summary["diskSpeed"]
    axial = (pull + down)[:, 2].sum()
    if not abs(axial / weight - 1) < 1e-11:
        raise ValueError("Vertical force transfer did not close")
    info = {
        "density": rho,
        "speedMS": speed,
        "weightN": weight,
        "requiredN": thrust,
        "diskPowerW": watts,
        "idealPowerW": weight * speed * sqrt(1 - lost),
        "dragFraction": lost,
        "dragN": -float(down[:, 2].sum()),
        "lateralN": down.sum(0)[:2].tolist(),
        "resistance": body.penalty,
        "bodyVolumeM3": float(body.volume.sum() * plan.length**3),
        "slipRmsMS": speed * sqrt(np.average((flow**2).sum(axis=1), weights=body.volume)),
        "dissipatedW": float(body.penalty * (body.volume @ (flow**2).sum(axis=1)) * unit * speed),
        "verticalErrorN": float(axial - weight),
    }
    return info, down, pull
