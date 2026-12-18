"""Linearly elastic wing surrogate using cubic Euler–Bernoulli beam elements.

The second nodal coordinate is slope times element length. This keeps the
matrix well scaled. Static cut loads are recovered independently by summing
outboard forces and their first moments, not by differentiating the FE curve.
"""

import math as Math

from .mission import panel_count, root_chord

# Shared with the browser


def hollow_section(width, height, wall):
    # Top and bottom flanges, plus two webs between them. Stable for thin walls.
    web = height - 2 * wall
    area = 2 * wall * (width + web)
    inertia = (
        2 * (width * wall**3 / 12 + width * wall * ((height - wall) / 2) ** 2) + wall * web**3 / 6
    )
    return [area, inertia]


def hermite(t):
    return [1 - 3 * t**2 + 2 * t**3, t - 2 * t**2 + t**3, 3 * t**2 - 2 * t**3, t**3 - t**2]


def band_solution(k, rhs):
    # In-place LDL^T on the lower band. Displacement and rotation at the
    # root (indices 0, 1) are constrained; elimination begins at index 2.
    n = len(rhs)
    u = [0.0, 0.0]
    for i in range(2, n):
        start = max(2, i - 3)
        value = rhs[i]
        for j in range(start, i):
            x = k[i][i - j]
            for p in range(start, j):
                x -= k[i][i - p] * k[p][0] * k[j][j - p]
            k[i][i - j] = x / k[j][0]
            k[i][0] -= x * k[i][i - j]
            value -= k[i][i - j] * u[j]
        if k[i][0] <= 0:
            return []
        u.append(value)
    for i in range(n - 1, 1, -1):
        u[i] /= k[i][0]
        for j in range(i + 1, min(n, i + 4)):
            u[i] -= k[j][j - i] * u[j]
    return u


def structure_analysis(d, o, c):
    if not o["wing"]:
        return {"state": "noWing"}
    count = int(c["elements"])
    panels = panel_count(d)
    length = d["span"] * 0.5
    step = length / count
    chord = root_chord(d)
    width = chord * c["boxWidth"] / 100
    height = chord * c["boxHeight"] / 100
    wall = c["wallMm"] / 1000
    if 2 * wall >= min(width, height):
        return {"state": "section", "maxWallMm": 500 * min(width, height)}
    if 2 * panels * c["podKg"] > d["mass"]:
        return {"state": "pod"}
    area, inertia = hollow_section(width, height, wall)
    modulus = c["youngGpa"] * 1e9
    accel = 9.80665 * c["gLoad"]
    target_force = d["mass"] * accel / (2 * panels)
    taper = d["taper"]
    pattern = c["distribution"]
    shape_sum = 0
    samples = []
    # Three-point Gauss integration of each element. The geometrically
    # similar beam tapers with chord, so area scales with chord^2 and I
    # with chord^4. Use the same quadrature for load and equilibrium.
    for i in range(count):
        for pair in [[0.1127016653792583, 5 / 18], [0.5, 4 / 9], [0.8872983346207417, 5 / 18]]:
            t, w = pair
            station = (i + t) / count
            scale = 1 + (taper - 1) * station
            shape = 1
            if pattern == "ellipse":
                shape = Math.sqrt(1 - station * station)
            if pattern == "chord":
                shape = scale
            shape_sum += w * shape
            samples.append([i, t, w, station * length, scale, shape])
    matrix = []
    rhs = []
    for i in range(2 * (count + 1)):
        matrix.append([0.0, 0.0, 0.0, 0.0])
        rhs.append(0.0)
    forces = []
    moments = []
    for i in range(count):
        forces.append(0.0)
        moments.append(0.0)
    mass = 0
    for sample in samples:
        i, t, w, x, s, shape = sample
        weight = modulus * inertia * s**4 * w / step**3
        b = [12 * t - 6, 6 * t - 4, 6 - 12 * t, 6 * t - 2]
        nodal = hermite(t)
        dm = area * s**2 * c["density"] * w * step
        mass += dm
        force = target_force * shape * w / shape_sum
        if c["selfWeight"] == "on":
            force -= accel * dm
        forces[i] += force
        moments[i] += x * force
        for j in range(4):
            row = 2 * i + j
            rhs[row] += force * nodal[j]
            for p in range(j + 1):
                matrix[row][j - p] += weight * b[j] * b[p]
    # A pod is part of gross mass, not an additional lift requirement.
    location = c["podPct"] * count / 100
    element = min(count - 1, int(location))
    point = -accel * c["podKg"]
    forces[element] += point
    moments[element] += point * length * c["podPct"] / 100
    nodal = hermite(location - element)
    for j in range(4):
        rhs[2 * element + j] += point * nodal[j]
    u = band_solution(matrix, rhs)
    if not u:
        return {"state": "singular"}
    shear = 0
    first = 0
    peak = 0
    critical = 0
    trace = []
    for i in range(count, -1, -1):
        if i < count:
            shear += forces[i]
            first += moments[i]
        x = i * step
        station = i / count
        scale = 1 + (taper - 1) * station
        moment = first - x * shear
        local_i = inertia * scale**4
        stress = abs(moment) * height * scale / (2 * local_i * 1e6)
        if stress > peak:
            peak = stress
            critical = i
        trace.append(
            {
                "xM": x,
                "eta": station,
                "shearKn": shear / 1000,
                "momentKnm": moment / 1000,
                "stressMpa": stress,
                "deflectionMm": u[2 * i] * 1000,
                "slope": u[2 * i + 1] / step,
                "curvature": moment / (modulus * local_i),
            }
        )
    trace.reverse()
    scale = 1 + (taper - 1) * critical / count
    tip = trace[count]["deflectionMm"]
    energy = 0
    for i in range(len(u)):
        energy += 0.5 * rhs[i] * u[i]
    return {
        "state": "ok",
        "trace": trace,
        "panelCount": panels,
        "halfSpanM": length,
        "chordM": chord,
        "rootAreaM2": area,
        "rootIM4": inertia,
        "liftKn": target_force / 1000,
        "beamKg": mass * 2 * panels,
        "shearKn": shear / 1000,
        "rootKnm": first / 1000,
        "peakMpa": peak,
        "critical": critical,
        "tipMm": tip,
        "tipPct": 0.1 * abs(tip) / length,
        "utilization": peak / c["yieldMpa"],
        "criticalWidthM": width * scale,
        "criticalHeightM": height * scale,
        "criticalWallM": wall * scale,
        "strainEnergyJ": energy,
        "slenderness": length / height,
        "excessMass": 2 * panels * (c["podKg"] + mass) > d["mass"],
    }
