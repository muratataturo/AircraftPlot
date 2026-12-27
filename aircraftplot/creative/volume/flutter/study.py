"""Structural modes, generalized force tables and pressure continuation."""

import itertools
from dataclasses import dataclass
from importlib.metadata import version

import numpy as np

from ..wingbox import deck
from . import aero, modes, source
from .roots import System, mac


def samples(wing, extended=False):
    """Retain every MKAERO1 entry and add points for interpolation and higher modes."""
    k = np.r_[
        0,
        wing.k,
        np.arange(0.04, 0.35, 0.04),
        np.arange(0.36, 1.21, 0.04),
        1.35,
        1.5,
        1.65,
        1.8,
        2.0,
        2.25,
        2.5,
        2.75,
        3.0,
        3.25,
        3.5,
        3.75,
        4.0,
        4.5,
        5.0,
    ]
    if extended:
        k = np.r_[k, np.linspace(0.38, 0.44, 7), 5.5, 6.0, 6.5, 7.0, 7.5, 8.0]
    return np.unique(np.round(k, 7))


@dataclass
class Table:
    basis: modes.Basis
    k: np.ndarray
    force: np.ndarray
    panels: int
    lift_slope: float

    def system(self, wing, count=None, damping=0.0):
        n = count if count is not None else len(self.basis.omega)
        if type(n) is not int or not 1 <= n <= len(self.basis.omega):
            raise ValueError("Insufficient modes")
        return System(
            self.basis.omega[:n],
            self.k,
            self.force[:, :n, :n],
            2 * wing.velocity / wing.chord,
            damping=damping,
        )


def compute(wing, *, scale=1.0, extended=False, block=160, progress=None, **options):
    basis = modes.solve(wing, **options)
    k = samples(wing, extended)
    if max(basis.omega) >= 2 * wing.velocity * k[-1] / wing.chord:
        raise ValueError("Increase the frequency range or retain fewer modes")
    lat = aero.lattice(wing.panels, span_scale=scale, chord_scale=scale)
    force, slope = aero.generalized(wing, lat, basis.vectors, k, block=block, progress=progress)
    return Table(basis, k, force, lat.grid["n"], slope)


def onset(system, pressure, pole):
    below = system.match(0.99 * pressure, pole)
    above = system.match(1.01 * pressure, pole)
    return {
        "pressurePa": float(pressure),
        "pressurePsi": float(pressure / source.PSI),
        "frequencyHz": pole.hz,
        "k": float(pole.s.imag / system.rate),
        "residual": pole.relative,
        "growthBelowPerS": float(below.s.real) if below is not None else None,
        "growthAbovePerS": float(above.s.real) if above is not None else None,
        "weights": (abs(pole.u) ** 2).tolist(),
    }


def scan(wing, table, *, step=0.002, count=None, damping=0.0, track=False):
    """Preserve incomplete branches and the pressure search limits."""
    system = table.system(wing, count, damping)
    limit = float(wing.pressure[-1])
    neutral = system.neutral(limit, increment=step)
    crossings = [onset(system, p, a) for p, a in neutral]
    summary = {
        "modes": system.n,
        "damping": damping,
        "panels": table.panels,
        "maxPressurePa": limit,
        "increment": step,
        "liftSlope": table.lift_slope,
        "maxK": float(table.k[-1]),
        "kCount": len(table.k),
        "neutral": crossings,
        "divergencePa": system.divergence(limit),
    }
    traces = []
    if track:
        qs = np.r_[0, wing.pressure]
        for i in range(system.n):
            dry = system.still(i)
            path = [dry] + system.track(0, dry, wing.pressure)
            traces.append(path)
        for i in range(len(qs)):
            roots = np.asarray([r[i].s for r in traces if i < len(r)])
            if len(np.unique(np.round(roots, 6))) != len(roots):
                raise ValueError("Repeated pole in continuation")
        summary["lengths"] = [len(t) for t in traces]
        summary["maxResidual"] = max(p.relative for t in traces for p in t)
        summary["minStepMAC"] = float(
            min((mac(a.u, b.u) for path in traces for a, b in itertools.pairwise(path)), default=1)
        )
        for hit, (p, pole) in zip(crossings, neutral, strict=True):
            i = int(np.searchsorted(qs, p))
            for branch, t in enumerate(traces):
                if i >= len(t):
                    continue
                at = system.match(p, t[i - 1])
                if at is None or abs(at.s - pole.s) > 1e-5 * abs(pole.s):
                    continue
                reverse = system.track(p, pole, qs[i - 1 :: -1])[::-1]
                forward = system.track(p, pole, qs[i:])
                combined = reverse + forward
                if len(reverse) != i or not forward:
                    continue
                delta = max(abs(a.s - b.s) for a, b in zip(combined, t))
                overlap = min(mac(a.u, b.u) for a, b in zip(combined, t))
                if delta < 1e-5 and overlap > 0.9999:
                    hit.update(
                        branch=branch + 1,
                        bracket=[i - 1, i],
                        reverseLength=len(reverse),
                        forwardLength=len(forward),
                        maxPoleDelta=float(delta),
                        minOverlap=float(overlap),
                    )
                    break
    return summary, traces, neutral


def header(wing):
    return {
        "source": deck.SOURCE,
        "sourceMember": source.MEMBER,
        "sourceSHA256": source.DIGEST,
        "labelSHA256": deck.DIGEST,
        "wtmass": source.WTMASS,
        "psiPa": source.PSI,
        "packages": {k: version(k) for k in ("numpy", "scipy", "PanelAero", "pyfe3d")},
        "mach": wing.mach,
        "velocityMps": wing.velocity,
        "chordM": wing.chord,
        "semiSpanM": float(wing.panels[-1][4][1]),
        "splines": [len(ids) for ids in wing.spline],
        "loads": len(wing.devices),
        "elements": [len(e.eid) for e in wing.solid.elements],
        "pressurePa": [0.0] + wing.pressure.tolist(),
        "inputK": wing.k.tolist(),
    }
