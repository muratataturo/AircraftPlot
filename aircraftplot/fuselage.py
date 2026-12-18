"""Elliptical fuselage lofts, cockpit glazing and cabin markings."""

from math import cos, pi, sin

import numpy as np

CIRCLE = np.linspace(0, 2 * pi, 56, endpoint=False)


def fuselage(model, p, length):
    drone = p.kind == "drone"
    scale = length / p.length
    fore = p.l1 * scale
    cabin_length = p.l2 * scale
    rear = fore + cabin_length
    tip_z = 0 if drone else -0.17 * p.hlf

    def nose(t, theta, pad=0):
        phi = t * pi / 2
        x = fore * (1 - cos(phi)) ** (0.71 + p.uk)
        w = p.wf * sin(phi) * (1 + (p.wc / p.wf - 0.6) * cos(phi) ** 2)
        r = p.huf if sin(theta) >= 0 else p.hlf
        h = p.huc if sin(theta) >= 0 else p.hlc
        z = r * sin(phi) * (1 + (h / r - 0.85) * cos(phi) ** 2)
        return [x, (w + pad) * cos(theta), tip_z * cos(phi) ** 2 + (z + pad) * sin(theta)]

    def cabin(t, theta, pad=0):
        r = p.huf if sin(theta) >= 0 else p.hlf
        return [fore + t * cabin_length, (p.wf + pad) * cos(theta), (r + pad) * sin(theta)]

    def tail(t, theta, pad=0):
        x = rear + t * p.l3 * scale
        end_z = p.hau * (0.43 if drone else 0.71)
        z = end_z * (t * t * (3 - 2 * t))
        r = p.huf if sin(theta) >= 0 else p.hlf
        k = 1 - (1 - 0.025) * t * t * (1 + (1 - p.wa / p.wf) * (1 - t))
        return [x, (p.wf * k + pad) * cos(theta), z + (r * k + pad) * sin(theta)]

    for name, fn, ts in (
        ("cockpit", nose, np.linspace(0.006, 1, 31)),
        ("cabin", cabin, np.linspace(0, 1, 27)),
        ("after_cabin", tail, np.linspace(0, 1, 17)),
    ):
        rings = [[fn(t, a) for a in CIRCLE] for t in ts]
        model.loft(name, "shell", rings)
        if name != "cabin":
            cap = rings[0 if name == "cockpit" else -1]
            model.add(
                name,
                "shell",
                cap,
                [[0, i, i + 1] for i in range(1, len(cap) - 1)],
                flip=name == "cockpit",
            )
        # A narrow belt follows the edge of a broad blue belly panel.
        for material, lo, hi in [
            ("accent", 1.19, 1.81),
            ("stripe", 1.168, 1.184),
            ("stripe", 1.816, 1.832),
        ]:
            angles = np.linspace(lo * pi, hi * pi, 23 if material == "accent" else 2)
            model.loft(
                name, material, [[fn(t, a, 0.005 * p.wf) for a in angles] for t in ts], closed=False
            )

    for side in (1, -1):
        for start, stop in [(0.014, 0.45), (0.48, 0.85), (0.88, 1.19)]:
            glass = []
            for v in np.linspace(0, 1, 7):
                row = []
                for a in np.linspace(start, stop, 12):
                    t = 0.40 + 0.19 * (a / 1.2) ** 1.65 + v * (0.106 + 0.021 * a)
                    row.append(nose(t, pi / 2 - side * (a + 0.10 * v * a), p.wf * 0.004))
                glass.append(row)
            model.loft("cockpit", "glass", glass, closed=False, flip=side > 0)
        if drone:
            continue
        for t in np.linspace(0.06, 0.845, 32):
            if 0.32 < t < 0.39:
                continue
            circle = np.linspace(0, 2 * pi, 14, endpoint=False)
            for material, ratio, offset in (("metal", 1.22, 0.007), ("glass", 1, 0.014)):
                pane = []
                for a in circle:
                    theta = 0.23 + 0.083 * ratio * sin(a)
                    pane.append(
                        cabin(
                            t + 0.0047 * ratio * cos(a), theta if side > 0 else pi - theta, offset
                        )
                    )
                model.add(
                    "cabin",
                    material,
                    pane,
                    [[0, i, i + 1] for i in range(1, len(pane) - 1)],
                    flip=side > 0,
                )

        for t in (0.024, 0.354, 0.881):
            # Door seams follow the curvature of the pressure shell.
            edges = []
            for r in [1, 0.94]:
                edge = []
                for a in np.linspace(0, 2 * pi, 48, endpoint=False):
                    dx = np.sign(cos(a)) * abs(cos(a)) ** 0.35
                    dz = np.sign(sin(a)) * abs(sin(a)) ** 0.35
                    theta = 0.087 + 0.432 * r * dz
                    edge.append(cabin(t + 0.016 * r * dx, theta if side > 0 else pi - theta, 0.014))
                edges.append(edge)
            model.loft("cabin", "metal", edges, flip=side > 0)
