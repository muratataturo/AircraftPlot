"""Swept trapezoids with rounded leading edges and a closed trailing edge."""

from math import cos, pi, radians, sin, sqrt, tan

import numpy as np


def wing_origin(p, shape, t):
    """Leading edge (X,Z) and local chord at fractional semi-span t."""
    chord = shape["root"] * (1 - t) + p.ctip * t
    x = shape["length"] * p.jmx + shape["setback"] * t
    z = (-0.48 + p.jmz) * p.hlf + shape["rise"] * t
    return x, z, chord


def thickness(u, ratio, peak):
    # Two smooth arcs meet at the requested maximum thickness station.
    if u < peak:
        return 0.5 * ratio * sqrt(max(0, 1 - ((u - peak) / peak) ** 2))
    return 0.5 * ratio * cos((u - peak) / (1 - peak) * pi / 2)


def panel(model, group, material, point, flip, *, sections=14, steps=31):
    angles = np.linspace(0, 2 * pi, steps * 2, endpoint=False)
    rings = [
        [point(t, 0.5 - 0.5 * cos(a), 1 if a < pi else -1, 0) for a in angles]
        for t in np.linspace(0, 1, sections)
    ]
    model.loft(group, material, rings, flip=flip)
    n = len(angles)
    model.add(group, material, rings[-1], [[0, i, i + 1] for i in range(1, n - 1)], flip=flip)

    def marking(color, t0, t1, u0, u1, shift=0):
        for sign in [1, -1]:
            rows = []
            for t in np.linspace(t0, t1, 12):
                rows.append(
                    [point(t, u + shift * (t - t0), sign, 0.009) for u in np.linspace(u0, u1, 15)]
                )
            model.loft(group, color, rows, closed=False, flip=flip ^ (sign < 0))

    return marking


def wings(model, p, shape):
    length = shape["length"]
    for side in (1, -1):

        def main(t, u, sign, pad, side=side):
            x, z, c = wing_origin(p, shape, t)
            return [
                x + u * c,
                side * t * shape["span"] / 2,
                z + sign * (c * thickness(u, p.tcm, p.pm) + pad),
            ]

        mark = panel(model, "main_wing", "wing", main, side < 0, sections=24)
        mark("metal", 0.08, 0.99, 0.087, 0.097)
        mark("metal", 0.09, 0.99, 0.716, 0.725)
        mark("metal", 0.71, 0.714, 0.72, 0.99)
        mark("accent", 0.965, 1, 0.02, 0.99)

        def tip(t, u, sign, pad, side=side):
            x, z, c = wing_origin(p, shape, 1)
            chord = c * (1 - 0.67 * t)
            return [
                x + t * 0.87 + u * chord,
                side
                * (
                    shape["span"] / 2
                    - 0.16 * (1 - t)
                    + sign * (chord * thickness(u, 0.08, 0.35) + pad)
                ),
                z + 1.42 * t,
            ]

        tipmark = panel(model, "main_wing", "accent", tip, side > 0, sections=5, steps=15)
        tipmark("stripe", 0.68, 0.79, 0.02, 0.98)

        def horizontal(t, u, sign, pad, side=side):
            y = t * p.bh / 2
            chord = 0.84 * p.chroot * (1 - t) + p.chtip * t
            x = (p.jhx - 0.075) * length + tan(radians(p.thetah)) * y
            z = p.huf * (0.19 + p.jhz * 0.5) + 0.09 * y
            return [x + chord * u, side * y, z + sign * (chord * thickness(u, p.tch, p.ph) + pad)]

        tailmark = panel(model, "hori_wing", "wing", horizontal, side < 0, sections=12, steps=20)
        tailmark("metal", 0.18, 1, 0.718, 0.735)

    def vertical(t, u, sign, pad):
        h = t * p.bv * 0.54
        chord = 1.85 * (p.cvroot * (1 - t) + p.cvtip * t)
        x = length * (p.jvx - 0.12) + tan(radians(p.thetav)) * h
        return [
            x + chord * u,
            sign * (chord * thickness(u, p.tcv, p.pv) + pad),
            h + p.huf * (0.46 + 0.32 * p.jvz),
        ]

    mark = panel(model, "vert_wing", "accent", vertical, True)
    mark("stripe", 0.2, 0.87, 0.04, 0.26, 0.65)
    mark("shell", 0.28, 0.92, 0.334, 0.448, 0.65)
    mark("stripe", 0.933, 0.991, 0.04, 0.96)
    mark("dark", 0.23, 0.89, 0.80, 0.812)


def pylon(model, group, origin, offset, width, length):
    x, y, z = origin

    def section(t, u, sign, pad):
        return [x + length * (u + 0.4 * t), y + width * sign * sin(pi * u), z + offset * t]

    panel(model, group, "metal", section, offset > 0, sections=3, steps=9)
