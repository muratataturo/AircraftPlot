"""Recompute a candidate neutral point without frequency interpolation."""

from dataclasses import dataclass

import numpy as np
from scipy import linalg

from . import aero
from .roots import mac, unit
from .source import PSI


@dataclass
class Field:
    summary: dict
    coordinates: np.ndarray
    movement: np.ndarray
    corners: np.ndarray
    jump: np.ndarray


def normalized(basis, u):
    """Scale to a peak excursion of one millimetre over all nodes and phases."""
    wave = (basis @ u).reshape(-1, 6)[:, :3]
    j = int(np.argmax(np.abs(wave)))
    # Principal radius of each node's harmonic ellipse, not the complex norm.
    a = np.sum(wave.real**2, axis=1)
    b = np.sum(wave.imag**2, axis=1)
    c = np.sum(wave.real * wave.imag, axis=1)
    peak = np.sqrt(0.5 * np.max(a + b + np.hypot(a - b, 2 * c)))
    if not peak > 0:
        raise ValueError("No structural translation")
    scale = np.exp(-1j * np.angle(wave.flat[j])) * (0.001 / peak)
    return u * scale, wave * scale


def confirm(wing, basis, system, initial, *, scale=1.0, block=160, compare=False, progress=None):
    """Use a local secant iteration on Im(q), staying on one mixed mode.

    This is a grid sensitivity at one crossing, not another scan for all
    positive roots. A failure to retain mode identity stops the computation.
    """
    if basis.shape != (wing.solid.x.size * 2, system.n):
        raise ValueError("Incompatible basis")
    lat = aero.lattice(wing.panels, span_scale=scale, chord_scale=scale)
    kernel = aero.Kernel(wing, lat, basis, block=block)
    k0 = initial.s.imag / system.rate
    k, last = k0, None
    n = lat.grid["n"]
    if compare and n > 500:
        raise ValueError("Full inverse check limited to the reference grid")
    for step in range(1, 13):
        if not 0.8 * k0 <= k <= 1.2 * k0:
            raise ValueError("Refinement left the neighborhood of the candidate")
        force, pressure = kernel.sample(k)
        omega = system.rate * k
        diag = system.stiff - omega**2 + 1j * omega * system.visc
        values, vectors = linalg.eig(np.diag(diag), force)
        vectors = unit(vectors)
        matches = mac(initial.u, vectors)
        pick = int(np.argmax(matches))
        q, u = values[pick], vectors[:, pick]
        if not (matches[pick] > 0.9 and np.isfinite(q) and q.real > 0):
            raise ValueError("Could not retain the neutral mode")
        if progress:
            progress(n, step, k, q)
        if abs(q.imag) < 1e-9 * q.real:
            break
        if last is None:
            new = k0 * 1.005
        else:
            if abs(q.imag - last[1]) < 1e-15:
                raise ValueError("Imaginary pressure is locally constant")
            new = k - q.imag * (k - last[0]) / (q.imag - last[1])
        last, k = (k, q.imag), float(new)
    else:
        raise ValueError("Direct pressure solve did not converge")

    coordinate, movement = normalized(basis, u)
    jump = pressure @ coordinate
    residual = np.linalg.norm(diag * u - q.real * (force @ u)) / np.linalg.norm(
        (system.stiff + omega**2) * u
    )
    if not residual < 1e-8:
        raise ValueError("Direct neutral residual too large")
    # Check virtual work for the actual complex motion, including the phase.
    physical = np.vdot(kernel.mapping.load @ coordinate, kernel.area * jump)
    modal = np.vdot(coordinate, force @ coordinate)
    error = abs(physical - modal) / max(1e-14, abs(physical))
    if not error < 1e-8:
        raise ValueError("Non-conservative dynamic transfer")
    report = {
        "scale": scale,
        "panels": n,
        "steps": step,
        "pressurePa": float(q.real),
        "pressurePsi": float(q.real / PSI),
        "imaginaryPa": float(q.imag),
        "frequencyHz": float(omega / (2 * np.pi)),
        "k": float(k),
        "mac": float(matches[pick]),
        "residual": float(residual),
        "liftSlope": kernel.lift_slope,
        "workError": float(error),
        "maxAbsDeltaCpPerMm": float(abs(jump).max()),
    }
    if compare:
        # Also reconstruct both sides using the upstream dense inverse.
        from panelaero import DLM

        full = DLM.calc_Qjj(aero.reflect(lat.grid), Ma=wing.mach, k=k / kernel.half_chord)
        rhs = kernel.rhs(k)
        difference = -full @ np.vstack((rhs, rhs)) - np.vstack((pressure, pressure))
        check = np.linalg.norm(difference) / (np.sqrt(2) * np.linalg.norm(pressure))
        if not check < 1e-8:
            raise ValueError(f"Mirrored pressure mismatch {check}")
        report["fullPressureError"] = float(check)
    return Field(report, coordinate, movement, lat.corners, jump)
