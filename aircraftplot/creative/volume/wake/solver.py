"""Nondimensional starting jets with four loaded circular actuators."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from math import cos, isfinite, pi, sqrt

import numpy as np

from .mac import Mesh, divergence, face, integral, outgoing, transport


def disks(mesh: Mesh, diameter: float, samples: int = 12):
    """Conserve each quadrant's integrated thrust even on a coarse grid.

    Prescribed, uniform normal load. Resolve the projected disk area by
    subcell quadrature, then spread it to three s-faces. Each rotor imposes
    2 rho U_H^2 of pressure difference over its area. Opposing torque,
    pitch distribution, blade passage and swirl are absent.
    """
    if not (type(diameter) in (float, int) and 0.16 <= diameter <= sqrt(0.5)):
        raise ValueError("Select non-overlapping disks, 0.16 <= D/l <= 1/sqrt(2)")
    if type(samples) is not int or not 1 <= samples <= 64:
        raise ValueError("Invalid disk quadrature order")
    x, y, s = mesh.axes(2)
    center = sqrt(0.125)
    offsets = (np.arange(samples) + 0.5 - samples / 2) * (mesh.h / samples)
    rx = (np.abs(x[:, None] + offsets) - center) ** 2
    ry = (np.abs(y[:, None] + offsets) - center) ** 2
    area = np.zeros((len(x), len(y)))
    for dx in rx.T:
        area += ((dx[:, None, None] + ry) < (diameter / 2) ** 2).sum(axis=-1)
    total = 2 * pi * diameter**2 / mesh.copies
    if area.sum() == 0:
        raise ValueError("No disk samples on this mesh")
    plane = int(np.argmin(abs(s)))
    source = np.zeros((len(x), len(y), len(s)))
    source[:, :, plane - 1 : plane + 2] = area[:, :, None] * [0.25, 0.5, 0.25]
    source *= total / (area.sum() * mesh.h**3)
    return source


def boundary_flux(velocity, h):
    return h**2 * sum(
        v[face(i, -1)].sum(dtype=float) - v[face(i, 0)].sum(dtype=float)
        for i, v in enumerate(velocity)
    )


@dataclass(frozen=True)
class Settings:
    time: float = 10.0
    viscosity: float = 0.015
    upwind: float = 0.15
    safety: float = 0.62
    ramp: float = 0.5
    mean: float = 2.0

    def __post_init__(self):
        if not all(type(v) in (int, float) and isfinite(v) for v in vars(self).values()):
            raise ValueError("Finite scalar parameters required")
        if not (
            0.001 <= self.time <= 100
            and 0 <= self.mean <= self.time
            and 0 <= self.ramp <= self.time
            and 0.001 <= self.viscosity <= 0.1
            and 0 <= self.upwind <= 1
            and 0.05 <= self.safety <= 0.8
        ):
            raise ValueError("Check end time, ramp, averaging length, eddy viscosity and stability")


@dataclass
class Field:
    mesh: Mesh
    velocity: tuple
    pressure: np.ndarray
    source: np.ndarray
    history: list
    summary: dict
    last: tuple


def solve(
    mesh: Mesh,
    diameter: float,
    settings: Settings = Settings(),
    *,
    solid=None,
    callback: Callable | None = None,
):
    """Explicit, variable-step Adams-Bashforth projection, Euler on startup.

    Integrate the force and open-boundary momentum flux using precisely the
    same two-level quadrature, then compare with the independent end state.
    """
    h = mesh.h
    cfg = settings
    if solid is not None and (solid.mesh != mesh or abs(solid.plan.ratio - diameter) > 1e-12):
        raise ValueError("Body and rotor disk grid do not match")
    source = disks(mesh, diameter)
    s0 = round(mesh.upstream * mesh.per_length)
    disk_slice = np.s_[:, :, s0 - 1 : s0 + 2]
    thrust = integral(source, 2, h)
    velocity = mesh.zeros()
    mean = mesh.zeros()
    p_mean = np.zeros(mesh.shape)
    pressure = np.zeros(mesh.shape)
    prev = None
    prev_rates = None
    accum = np.zeros(3)
    prev_dt = 0.0
    n = 0
    t = 0.0
    history = []
    peak_div = 0.0
    peak_flux = 0.0
    peak_budget = 0.0
    force_bound = 0 if solid is None else solid.rate
    while t < cfg.time - 1e-12:
        vmax = sum(max(-float(u.min()), float(u.max())) for u in velocity)
        if not (vmax <= 25.0):
            raise ValueError("Unstable wake integration, lower the step safety factor")
        dt = (
            cfg.safety
            * h
            / (max(2.0, (1.0 + cfg.upwind) * vmax) + 8.0 * cfg.viscosity / h + h * force_bound)
        )
        dt = min(dt, cfg.time - t, 1.1 * prev_dt if prev is not None else dt)
        rhs = transport(velocity, h, cfg.viscosity, cfg.upwind, mesh.symmetry)
        f = 1.0 if cfg.ramp == 0 or t >= cfg.ramp else 0.5 - 0.5 * cos(pi * t / cfg.ramp)
        rhs[2][disk_slice] += f * source[disk_slice]
        drag = 0.0 if solid is None else solid.force(velocity, rhs)
        rates = np.array([f * thrust, drag, outgoing(velocity, h)])
        if prev is None:
            accum += dt * rates
            for u, r in zip(velocity, rhs, strict=True):
                u += dt * r
        else:
            ratio = 0.5 * dt / prev_dt
            accum += dt * (rates + ratio * (rates - prev_rates))
            for u, r, old in zip(velocity, rhs, prev, strict=True):
                u += dt * ((1 + ratio) * r - ratio * old)
        prev, prev_rates, prev_dt = rhs, rates, dt
        pressure = mesh.project(velocity, dt)
        n += 1
        t += dt
        weight = min(dt, t - (cfg.time - cfg.mean))
        if weight > 0:
            for a, u in zip(mean, velocity, strict=True):
                a += weight * u
            p_mean += weight * pressure
        if n == 1 or n % 20 == 0 or t >= cfg.time - 1e-12:
            div = float(np.max(np.abs(divergence(velocity, h))))
            flux = boundary_flux(velocity, h) * mesh.copies
            impulse = integral(velocity[2], 2, h)
            # The sum of both pressure boundary tractions vanishes.
            balance = float((impulse - accum[0] + accum[1] + accum[2]) / thrust)
            peak_div = max(peak_div, div)
            peak_flux = max(peak_flux, abs(flux))
            peak_budget = max(peak_budget, abs(balance))
            history.append(
                {
                    "step": n,
                    "t": t,
                    "dt": dt,
                    "divMax": div,
                    "through": flux,
                    "impulseError": balance,
                    "downMax": float(velocity[2].max()),
                    "upMax": float(-velocity[2].min()),
                    "load": f,
                    "dragFraction": drag / thrust,
                    "outletFraction": outgoing(velocity, h) / thrust,
                    "domainMomentum": impulse / thrust,
                    "diskSpeed": float(
                        (velocity[2][disk_slice] * source[disk_slice]).sum() * h**3 / thrust
                    ),
                }
            )
            if callback:
                callback(history[-1], velocity, pressure)
        if n > 120000:
            raise ValueError("Too many steps. Reduce the grid size or time.")
    if cfg.mean > 0:
        for u in mean:
            u /= cfg.mean
        p_mean /= cfg.mean
    else:
        mean, p_mean = velocity, pressure
    if not (
        all(np.isfinite(v).all() for v in (*velocity, *mean, p_mean))
        and peak_div < 1e-8
        and peak_flux < 1e-8
        and peak_budget < 1e-8
        and np.isfinite(pressure).all()
    ):
        raise ValueError("Mass or momentum balance failed")
    summary = {
        "steps": n,
        "t": t,
        "divMax": peak_div,
        "netFluxMax": peak_flux,
        "impulseErrorMax": peak_budget,
        "prescribed": thrust * mesh.copies,
        "appliedImpulse": accum[0] * mesh.copies,
        "bodyImpulse": accum[1] * mesh.copies,
        "outgoingImpulse": accum[2] * mesh.copies,
        "endMomentum": integral(velocity[2], 2, h) * mesh.copies,
        "diskSpeed": float((mean[2] * source).sum() * h**3 / thrust),
    }
    return Field(mesh, mean, p_mean, source, history, summary, velocity)
