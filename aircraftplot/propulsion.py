"""Simple display geometry for nacelles, fan arrays, rotors and connecting arms."""

from math import cos, pi, radians, sin

import numpy as np

from .wings import pylon, wing_origin


def tube(model, group, material, profile, origin, axis=(1, 0, 0), count=28):
    """Revolve [station, radius] pairs around the provided unit vector."""
    n = np.array(axis, dtype=float)
    u = np.array([1, 0, 0]) if n[2] else np.array([-n[1], n[0], 0.0])
    v = np.cross(n, u)
    angles = np.linspace(0, 2 * pi, count, endpoint=False)
    circle = np.outer(np.cos(angles), u) + np.outer(np.sin(angles), v)
    rings = [origin + station * n + radius * circle for station, radius in profile]
    model.loft(group, material, rings)


def nacelle(model, group, origin, radius, nozzle, length, small=False):
    def shell(material, profile):
        tube(
            model,
            group,
            material,
            [(a * length, b * radius) for a, b in profile],
            origin,
            count=24 if small else 48,
        )

    shell("rim", [(0.092, 0.96), (0.018, 0.975), (0, 1.035), (0.008, 1.12), (0.069, 1.16)])
    shell(
        "accent" if not small else "shell",
        [(0.069, 1.16), (0.18, 1.195), (0.40, 1.16), (0.60, 1.035), (0.66, 0.96)],
    )
    shell("metal", [(0.66, 0.96), (0.68, 0.95), (0.67, 0.83)])
    shell("dark", [(0.67, 0.83), (0.76, 0.78), (0.92, nozzle / radius), (0.92, 0.02)])
    shell("rubber", [(0.001, 0.97), (0.15, 0.95), (0.15, 0.006)])
    shell("rim", [(0.93, 0.22), (1, 0.013)])
    shell("metal", [(0.046, 0.012), (0.06, 0.13), (0.117, 0.24), (0.16, 0.25)])
    x, y, z = origin
    count = 12 if small else 24
    blades, faces = [], []
    for i in range(count):
        angle = 2 * pi * i / count
        for ar, dr, depth in (
            (0, 0.2, 0.1),
            (0.23, 0.94, 0.112),
            (0.23 + 3.8 / count, 0.94, 0.148),
            (4 / count, 0.2, 0.128),
        ):
            blades.append(
                [
                    x + depth * length,
                    y + radius * dr * cos(angle + ar),
                    z + radius * dr * sin(angle + ar),
                ]
            )
        j = i * 4
        faces.extend([[j, j + 2, j + 1], [j, j + 3, j + 2]])
    model.add(group, "dark", blades, faces)


def wing_pod(model, p, shape, side, t, *, small=False):
    x, z, chord = wing_origin(p, shape, t)
    y = side * shape["span"] * t / 2
    mount = p.dist_fan_settings if small else p.engine_settings
    sign = 1 if mount == "upper_mainwing" else -1
    r1, r2, length, gap = (
        (p.rfin, p.rfout, p.lfan, p.tfin) if small else (p.rein, p.reout, p.le, p.tein)
    )
    z0 = z + sign * (1.24 * r1 + gap + chord * p.tcm / 2)
    x0 = x + (0.14 if small else p.tcx * 0.55) * chord - length * (0.54 + p.tcz * 0.46)
    group = "distributed_fan" if small else "engine"
    pylon(model, group, (x0 + length * 0.41, y, z0), z - z0, 0.23 * r1, 0.55 * length)
    nacelle(model, group, (x0, y, z0), r1, r2, length, small)


def cabin_pods(model, p, shape, small):
    r1, r2, length, gap, angle = (
        (p.rfin, p.rfout, p.lfan, p.tfin, p.thetaf)
        if small
        else (p.rein, p.reout, p.le, p.tein, p.thetae)
    )
    angle = radians(angle)
    group = "distributed_fan" if small else "engine"
    y, z = (p.wf + 1.22 * r1 + gap) * cos(angle), (p.huf + 1.22 * r1 + gap) * sin(angle)
    # On the centreline one pod replaces each mirrored pair.
    sides = (1, -1) if abs(y) > 1e-7 else (1,)
    count = int(p.nfan) if small else 1
    center = shape["length"] * (p.tfx if small else p.tcx)
    for i in range(count):
        x = center + (i - (count - 1) / 2) * length * 1.10 - length * (p.tfz if small else p.tcz)
        for side in sides:
            nacelle(model, group, (x, side * y, z), r1, r2, length, small)
            start = np.array([x + length * 0.42, side * y, z])
            axis = (0, -side * cos(angle), -sin(angle))
            # A radial strut spanning the distance from the nacelle to the shell.
            a = np.array(axis)
            u = np.array([1, 0, 0])
            v = np.cross(a, u)
            rows = [
                [
                    start + t * a + r1 * (0.55 * cos(q) * u + 0.16 * sin(q) * v)
                    for q in np.linspace(0, 2 * pi, 16, endpoint=False)
                ]
                for t in [0.6 * r1, 2 * r1 + gap]
            ]
            model.loft(group, "metal", rows)


def engines(model, p, shape):
    if p.engine_settings == "upper_cabin":
        cabin_pods(model, p, shape, False)
    else:
        for side in (1, -1):
            wing_pod(model, p, shape, side, 0.12 + 0.78 * p.tcy)
    if p.kind != "distributed":
        return
    if p.dist_fan_settings == "upper_cabin":
        cabin_pods(model, p, shape, True)
    else:
        for side in (1, -1):
            for t in np.linspace(0.4, 0.91, int(p.nfan)):
                wing_pod(model, p, shape, side, t, small=True)


def rotors(model, p, shape):
    r = shape["rotor"]
    for i, (t, angle) in enumerate(zip(p.txs, p.angles, strict=True)):
        angle = radians(180 - angle)
        for side in (1, -1):
            z = i * shape["stagger"] + 0.20
            root = np.array([t * shape["length"], side * p.wf, z])
            axis = np.array([cos(angle), side * sin(angle), 0])
            reach = shape["reach"] + r
            hub = root + reach * axis
            tube(
                model,
                "arm",
                "dark",
                [(-p.wf * 0.65, p.arm_r * 1.2), (0.30 * reach, p.arm_r), (reach, p.arm_r * 0.72)],
                root,
                axis,
                count=16,
            )
            tube(
                model,
                "arm",
                "accent",
                [(reach * 0.55, p.arm_r), (reach * 0.72, p.arm_r * 0.97)],
                root,
                axis,
                count=16,
            )

            def vertical(material, profile, hub=hub):
                tube(
                    model,
                    "propeller",
                    material,
                    [(p.lp * a, r * b) for a, b in profile],
                    hub,
                    (0, 0, 1),
                )

            vertical("accent", [(-p.k, 0.01), (-p.k + 0.06, 0.39), (0.31, 0.39), (0.39, 0.35)])
            vertical(
                "metal", [(0.39, 0.35), (0.48, 0.33), (0.53, 0.20), (0.69, 0.16), (0.73, 0.01)]
            )
            for j in range(3):
                a = 2 * pi * j / 3 + 0.22 * i
                for material, lo, hi in [("dark", 0.09, 0.83), ("signal", 0.83, 0.98)]:
                    blade = []
                    for u in np.linspace(lo, hi, 5):
                        v = 0.11 * (1 - 0.42 * u**2)
                        blade.append(
                            [
                                hub
                                + np.array(
                                    [
                                        r * (u * cos(a) - w * sin(a)),
                                        side * r * (u * sin(a) + w * cos(a)),
                                        p.lp * (0.60 + e),
                                    ]
                                )
                                for w, e in [
                                    (-v + u * u * 0.13, 0.016),
                                    (v + u * u * 0.13, -0.04),
                                    (v + u * u * 0.13, -0.065),
                                    (-v + u * u * 0.13, -0.009),
                                ]
                            ]
                        )
                    model.loft("propeller", material, blade, flip=side > 0)
