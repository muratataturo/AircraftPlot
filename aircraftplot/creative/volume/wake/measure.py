"""Sample a staggered solution in the units used by Bauersfeld et al. (2024)."""

from __future__ import annotations

import json
from math import isfinite, sqrt
from pathlib import Path

import numpy as np
from scipy.ndimage import map_coordinates
from scipy.optimize import least_squares

OBSERVATIONS = json.loads(Path(__file__).with_name("measurements.json").read_text("utf-8"))
CASES = {c["id"]: c for c in OBSERVATIONS["cases"]}
FACTOR = sqrt(2) - 1


def jet(s, r=0.0):
    """Fitted far-field centerline times the round-jet radial profile."""
    s, r = np.broadcast_arrays(np.asarray(s, float), np.asarray(r, float))
    if not (
        np.all(np.isfinite(s)) and np.all(np.isfinite(r)) and np.min(s) >= 2.5 and np.min(r) >= 0
    ):
        raise ValueError("Use s/l >= 2.5 downstream and non-negative radius")
    width = 0.07668 * (s + 5.817)
    return (10.11 / (s + 5.817)) / (1 + FACTOR * (r / width) ** 2) ** 2


class Probe:
    """Trilinear interpolation of each staggered component at one physical point.

    For a quarter domain reflect the two transverse components with odd
    parity across *their own* symmetry plane. Beyond the outermost center,
    extrapolate a constant over the last half cell as in the flux operator.
    """

    def __init__(self, field, *, last=False):
        self.mesh = field.mesh
        self.values = field.last if last else field.velocity

    def vector(self, x, y, s):
        m = self.mesh
        xyz = np.broadcast_arrays(*[np.asarray(v, float) for v in (x, y, s)])
        local = np.stack(
            [
                ((abs(q) if sym else q) - origin) / m.h
                for q, sym, origin in zip(xyz, m.symmetry, m.origin, strict=True)
            ]
        )
        shape = local.shape[1:]
        local = local.reshape(3, -1)
        if (
            not np.all(np.isfinite(local))
            or np.any(local < -1e-8)
            or np.any(local > np.asarray(m.shape)[:, None] + 1e-8)
        ):
            raise ValueError("Sample point outside the CFD domain")
        vec = []
        for i, v in enumerate(self.values):
            coords = local - 0.5
            coords[i] = local[i]
            a = map_coordinates(v, coords, order=1, mode="nearest", prefilter=False).reshape(shape)
            if m.symmetry[i]:
                a = a * np.sign(xyz[i])
            vec.append(a)
        return np.stack(vec, axis=-1)

    def speed(self, x, y, s):
        return np.linalg.norm(self.vector(x, y, s), axis=-1)

    def rings(self, s, r, angles=96):
        """Median speed over azimuth of the time-averaged velocity."""
        if type(angles) is not int or not 8 <= angles <= 2048:
            raise ValueError("Choose 8–2048 azimuths")
        theta = np.arange(angles) * (2 * np.pi / angles)
        r, s = np.broadcast_arrays(r, s)
        return np.median(
            self.speed(r[..., None] * np.cos(theta), r[..., None] * np.sin(theta), s[..., None]),
            axis=-1,
        )

    @property
    def radius(self):
        return self.mesh.shape[0] * self.mesh.h / (1 if self.mesh.quarter else 2)

    @property
    def depth(self):
        return self.mesh.origin[2] + self.mesh.h * self.mesh.shape[2]

    def width(self, s):
        if not isfinite(s):
            raise ValueError("Finite station required")
        r = np.linspace(0, min(self.radius, 3.0), 121)
        measured = self.rings(s, r)

        def error(p):
            return p[0] / (1 + FACTOR * (r / p[1]) ** 2) ** 2 - measured

        fit = least_squares(error, (1, 0.6), bounds=([0, 0.025], [4.0, 6.0]))
        if not fit.success:
            raise ValueError("Jet profile fit did not converge")
        return float(fit.x[1]), float(fit.x[0])

    def offset(self, s):
        """Symmetric two-Gaussian fit to the transverse cut through x=0."""
        y = np.linspace(0, min(1.5, self.radius), 121)
        speed = self.speed(0.0, y, s)

        def error(p):
            a, delta, width = p
            return (
                a
                * (
                    np.exp(-0.5 * ((y - delta) / width) ** 2)
                    + np.exp(-0.5 * ((y + delta) / width) ** 2)
                )
                - speed
            )

        fits = [
            least_squares(error, p, bounds=([0, 0, 0.025], [5, 0.9, 1.5]), max_nfev=500)
            for p in ((1, 0.30, 0.14), (0.7, 0.0, 0.45))
        ]
        best = min((f for f in fits if f.success), key=lambda f: f.cost)
        return float(best.x[1])


def compare(probe: Probe, case):
    """Pair equivalent plotted quantities. Do not extrapolate past the CFD wall."""
    if case.get("cant") != "flat":
        raise ValueError("No Fig. 5, 7 or 8 samples for canted rotors")
    rows = []

    def record(quantity, s, r, obs, sim, emp=None):
        rows.append(
            {
                "kind": quantity,
                "s": s,
                "r": r,
                "observed": obs,
                "cfd": None if sim is None else float(sim),
                "jet": None if emp is None else float(emp),
            }
        )

    for s, obs in case["offset"]:
        record("offset", s, None, obs, probe.offset(s) if s <= probe.depth else None)
    r = np.array(case["median"])[:, 0]
    inside = (r <= probe.radius) & (probe.depth >= 3.0)
    sims = iter(probe.rings(3.0, r[inside])) if inside.any() else iter(())
    for (r0, u), ok in zip(case["median"], inside, strict=True):
        record("profile", 3.0, r0, u, next(sims) if ok else None, jet(3.0, r0))
    for s, w, u in case["stations"]:
        width, speed = probe.width(s) if s <= probe.depth else (None, None)
        record("width", s, None, w, width, 0.07668 * (s + 5.817) if s >= 2.5 else None)
        record("center", s, None, u, speed, jet(s) if s >= 2.5 else None)
    return rows


def score(rows, kind, method="cfd", *, far=False):
    residuals = [
        r[method] - r["observed"]
        for r in rows
        if r["kind"] == kind and r[method] is not None and (not far or r["s"] >= 2.5)
    ]
    if not residuals:
        return None
    residuals = np.asarray(residuals)
    return {
        "n": len(residuals),
        "mae": float(np.mean(abs(residuals))),
        "rmse": float(np.sqrt(np.mean(residuals**2))),
        "bias": float(np.mean(residuals)),
        "max": float(max(abs(residuals))),
    }
