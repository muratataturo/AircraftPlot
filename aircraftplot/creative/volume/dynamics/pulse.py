"""Analytic modal response to one smooth load pulse, including free ring-down."""

from dataclasses import dataclass
from hashlib import sha256

import numpy as np

from ..modes import dimensions


@dataclass(frozen=True)
class Pulse:
    width_s: float = 0.003
    end_s: float = 0.012
    height: float = 0.25
    damping: float = 0.02
    steps: int = 600

    def __post_init__(self):
        if not (
            1.0e-7 <= self.width_s <= self.end_s <= 1000
            and 0 < abs(self.height) <= 20
            and 0 <= self.damping <= 0.5
            and type(self.steps) is int
            and 16 <= self.steps <= 200000
            and self.steps * self.width_s >= 15.999999 * self.end_s
        ):
            raise ValueError("Check pulse, damping and time interval. Use 16+ steps per pulse")

    @property
    def dt(self):
        return self.end_s / self.steps

    @property
    def times(self):
        return np.linspace(0, self.end_s, self.steps + 1)

    @property
    def load(self):
        t = self.times
        return self.height * np.where(t < self.width_s, np.sin(np.pi * t / self.width_s) ** 2, 0)


DEFAULT = Pulse()


def check(mesh, result, force):
    detail = result.summary
    if sha256(mesh).hexdigest() != detail["tetraSHA256"]:
        raise ValueError("The mesh and mode shapes do not match")
    n, _, _ = dimensions(mesh)
    mass = np.asarray(result.masses, float)
    hz = np.array([m["hz"] for m in detail["modes"]])
    vectors = np.asarray(result.vectors, float).reshape(len(hz), 3 * n)
    if not (
        np.shape(force) == (n, 3)
        and np.all(np.isfinite(force))
        and np.max(np.abs(force)) <= 1e12
        and 1 <= len(hz) <= 8
        and np.all(np.isfinite(hz))
        and np.all(hz > 0)
        and np.all(np.diff(hz) >= -1e-10 * hz[0])
        and mass.shape == (n,)
        and np.all(mass > 0)
        and np.isclose(mass.sum(), detail["grossKg"], rtol=1e-10)
        and np.allclose(
            (vectors * mass.repeat(3)) @ vectors.T / mass.sum(),
            np.eye(len(hz)),
            atol=1e-8,
            rtol=1e-8,
        )
    ):
        raise ValueError("Check modal masses, orthogonality, frequencies and nodal forces")
    return mass, 2 * np.pi * hz, vectors


def response(times, omega, scale, pulse):
    """Exact integral of the damped Green function. expm1 handles near resonance."""
    omega = np.asarray(omega, float)
    t = np.asarray(times, float)[:, None]
    if not (
        omega.ndim == 1
        and len(omega) > 0
        and 0 < omega[0] <= np.min(omega)
        and np.all(np.isfinite(omega))
        and np.shape(scale) == omega.shape
        and np.all(np.isfinite(scale))
        and np.all(np.isfinite(t))
        and np.all(t >= 0)
    ):
        raise ValueError("Supply positive frequencies and non-negative times")
    sigma = pulse.damping * omega[0]  # C = 2 sigma M
    wd = np.sqrt(omega**2 - sigma**2)
    pole = -sigma + 1j * wd
    active = np.minimum(t, pulse.width_s)

    def kernel(w):
        gap = pole - 1j * w
        # Limit for exact undamped resonance is active * exp(i*w*active).
        value = np.divide(
            np.expm1(gap * active),
            gap,
            where=gap != 0,
            out=np.broadcast_to(active, (len(t), len(gap))).astype(complex),
        )
        return np.exp(1j * w * active) * value

    drive = 2 * np.pi / pulse.width_s
    z = 0.5 * kernel(0) - 0.25 * (kernel(drive) + kernel(-drive))
    z *= np.exp((t - active) * pole) * (pulse.height * np.asarray(scale))
    q = z.imag / wd
    return q, z.real - sigma * q


@dataclass
class Modal:
    pulse: Pulse
    omega: np.ndarray
    generalized: np.ndarray
    basis: np.ndarray
    q: np.ndarray
    velocity: np.ndarray
    mass: float

    def state(self, step, count=None):
        upper = len(self.omega) if count is None else count
        if not 1 <= upper <= len(self.omega) or not 0 <= step <= self.pulse.steps:
            raise ValueError("Check active modes and sample index")
        return tuple(
            (field[step, :upper] @ self.basis[:upper]).reshape(-1, 3)
            for field in (self.q, self.velocity)
        )

    def metrics(self, count=None):
        size = len(self.omega) if count is None else count
        if not 1 <= size <= len(self.omega):
            raise ValueError("Invalid mode count")
        q, v = self.q[:, :size], self.velocity[:, :size]
        return {
            "rmsM": np.linalg.norm(q, axis=1),
            "kineticJ": 0.5 * self.mass * (v * v).sum(1),
            "elasticJ": 0.5 * self.mass * ((q * self.omega[:size]) ** 2).sum(1),
        }


def modal(mesh, result, force, pulse=DEFAULT):
    mass, omega, basis = check(mesh, result, force)
    generalized = basis @ np.asarray(force).ravel()
    q, v = response(pulse.times, omega, generalized / mass.sum(), pulse)
    return Modal(pulse, omega, generalized, basis, q, v, float(mass.sum()))
