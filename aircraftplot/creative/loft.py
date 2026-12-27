"""Procedural concept surfaces. PScript compiles this function verbatim for the web.

Coordinates: x aft, y starboard, z up. All profiles except the input
dimensions are diagrammatic, not digitized manufacturer geometry.
"""

import math as Math


def surfaces(d, detailed=True, seal=False):
    pi = 3.141592653589793
    rad = pi / 180
    length = d["length"]
    span = d["span"]
    shape = d["layout"]
    t = d["taper"]
    r = min(d["width"] * 0.5, length * 0.245)
    n = 28 if detailed else 12
    m = 16 if detailed else 7
    aircraft = []
    bins = {}
    cabin = shape in [
        "jet",
        "prop",
        "cargo",
        "rear",
        "truss",
        "brace",
        "box",
        "electric",
        "twin",
        "aft",
        "boat",
    ]
    prop = d["drive"] == "prop"

    def skin(g, mat, side, rings, closed, flip):
        # Analysis uses the union of closed lofts. Exclude paint, glazing
        # overlays and the open fan vanes. Close both section planes of each
        # strip, including at material boundaries and the end of thin foils.
        if seal and not closed:
            return
        key = g + "_" + mat + "_" + str(side)
        if key not in bins:
            bins[key] = [g, mat, side, [], []]
            aircraft.append(bins[key])
        pts = bins[key][3]
        ids = bins[key][4]
        start = len(pts) // 3
        count = len(rings[0])
        for row in rings:
            for v in row:
                pts.append(v[0])
                pts.append(v[1])
                pts.append(v[2])
        edges = count if closed else count - 1
        for i in range(len(rings) - 1):
            for j in range(edges):
                a = start + count * i + j
                b = start + count * i + (j + 1) % count
                if flip:
                    ids.extend([a, a + count, b, b, a + count, b + count])
                else:
                    ids.extend([a, b, a + count, b, b + count, a + count])

        if seal:
            for end in [0, len(rings) - 1]:
                mid = [0.0, 0.0, 0.0]
                for p in rings[end]:
                    for k in range(3):
                        mid[k] += p[k] / count
                center = len(pts) // 3
                pts.extend(mid)
                for j in range(count):
                    a = start + count * end + j
                    b = start + count * end + (j + 1) % count
                    if (end == 0) == flip:
                        ids.extend([center, a, b])
                    else:
                        ids.extend([center, b, a])

    def oval(g, mat, side, profile, y, z, scale, steps):
        rows = []
        for p in profile:
            ring = []
            for j in range(steps):
                a = 2 * pi * j / steps
                ring.append([p[0], y + p[1] * Math.cos(a), z + p[2] + p[1] * scale * Math.sin(a)])
            rows.append(ring)
        skin(g, mat, side, rows, True, False)

    def bar(g, mat, side, a, b, width):
        # Closed round strut orthogonal to its axis.
        x, y, z = b[0] - a[0], b[1] - a[1], b[2] - a[2]
        norm = Math.sqrt(x * x + y * y + z * z)
        if norm < 0.000001:
            return
        x, y, z = x / norm, y / norm, z / norm
        h = Math.sqrt(x * x + y * y)
        u = [-y / h, x / h, 0] if h > 0.00001 else [1, 0, 0]
        v = [y * u[2] - z * u[1], z * u[0] - x * u[2], x * u[1] - y * u[0]]
        rows = []
        for p in [a, b]:
            ring = []
            sections = 8 if detailed else 5
            for j in range(sections):
                angle = 2 * pi * j / (8 if detailed else 5)
                point = []
                for k in range(3):
                    point.append(p[k] + width * (u[k] * Math.cos(angle) + v[k] * Math.sin(angle)))
                ring.append(point)
            rows.append(ring)
        skin(g, mat, side, rows, True, False)

    def blade(x, y, z, radius, count, axis, side, phase):
        size = radius * 0.068
        if axis == 2:
            bar("propeller", "accent", side, [x, y, z - size], [x, y, z + size], size)
        else:
            oval(
                "propeller",
                "metal",
                side,
                [[x - size * 2, 0.001 * size, 0], [x - size, size, 0], [x + size, size, 0]],
                y,
                z,
                1,
                10,
            )
        for j in range(count):
            a = 2 * pi * (j / count + phase)
            rows = []
            for band in [
                [0.045, 0.025, 0.008],
                [0.28, 0.061, 0.01],
                [0.72, 0.052, 0.042],
                [0.92, 0.033, 0.08],
                [1, 0.024, 0.098],
            ]:
                rr, w, sh = band
                ring = []
                for q in range(6):
                    offset = sh + w * Math.cos(q * pi / 3)
                    h = 0.009 * Math.sin(q * pi / 3) + w * Math.cos(q * pi / 3) * (0.65 - 0.58 * rr)
                    u = radius * (rr * Math.cos(a) - offset * Math.sin(a))
                    v = radius * (rr * Math.sin(a) + offset * Math.cos(a))
                    if axis == 2:
                        ring.append([x + u, y + v, z + h * radius])
                    elif axis == 1:
                        ring.append([x + u, y + h * radius, z + v])
                    else:
                        ring.append([x + h * radius, y + u, z + v])
                rows.append(ring)
            skin("propeller", "dark", side, rows[:4], True, False)
            skin("propeller", "stripe", side, rows[3:], True, False)

    def pod(x, y, z, radius, side, is_prop):
        # Intake is at x. The two nested profiles give the lip and spinner depth.
        rl = radius
        if is_prop:
            oval(
                "engine",
                "accent",
                side,
                [
                    [x, 0.8 * rl, 0],
                    [x + 0.45 * rl, rl, 0],
                    [x + 2.3 * rl, rl, 0],
                    [x + 4.7 * rl, 0.01 * rl, 0.12 * rl],
                ],
                y,
                z,
                1,
                n,
            )
            blade(x - 0.12 * rl, y, z, 2.2 * rl, 4 if cabin else 3, 0, side, 0.08)
        else:
            oval(
                "engine",
                "accent",
                side,
                [
                    [x, 0.95 * rl, 0],
                    [x + 0.35 * rl, rl, 0],
                    [x + 1.35 * rl, rl, 0],
                    [x + 2 * rl, 0.81 * rl, 0],
                ],
                y,
                z,
                1,
                n,
            )
            oval(
                "engine",
                "rim",
                side,
                [
                    [x + 0.12 * rl, 0.8 * rl, 0],
                    [x - 0.04 * rl, 0.84 * rl, 0],
                    [x - 0.06 * rl, 0.92 * rl, 0],
                    [x, 0.95 * rl, 0],
                ],
                y,
                z,
                1,
                n,
            )
            oval(
                "engine",
                "dark",
                side,
                [
                    [x + 0.12 * rl, 0.8 * rl, 0],
                    [x + 0.33 * rl, 0.79 * rl, 0],
                    [x + 0.34 * rl, 0.001 * rl, 0],
                ],
                y,
                z,
                1,
                n,
            )
            oval(
                "engine",
                "metal",
                side,
                [
                    [x + 0.085 * rl, 0.005 * rl, 0],
                    [x + 0.2 * rl, 0.14 * rl, 0],
                    [x + 0.38 * rl, 0.18 * rl, 0],
                ],
                y,
                z,
                1,
                12,
            )
            oval(
                "engine",
                "dark",
                side,
                [
                    [x + 2 * rl, 0.78 * rl, 0],
                    [x + 2.47 * rl, 0.64 * rl, 0],
                    [x + 2.52 * rl, 0.02 * rl, 0],
                ],
                y,
                z,
                1,
                n,
            )
            if detailed:
                for j in range(14):
                    a = j * pi / 7
                    rows = []
                    for f in [0.14, 0.77]:
                        row = []
                        for angle in [a + 0.5 * f, a + 0.5 * f + 0.21]:
                            row.append(
                                [
                                    x + rl * (0.24 + 0.15 * (angle - a - 0.5 * f)),
                                    y + rl * f * Math.cos(angle),
                                    z + rl * f * Math.sin(angle),
                                ]
                            )
                        rows.append(row)
                    skin("engine", "metal", side, rows, False, False)

    def foil(x, y, z, chord, angle, thickness, vertical):
        row = []
        for j in range(2 * m):
            q = (1 - Math.cos(j * pi / m)) / 2
            h = (
                5
                * thickness
                * (
                    0.2969 * Math.sqrt(q)
                    - 0.126 * q
                    - 0.3516 * q * q
                    + 0.2843 * q**3
                    - 0.1036 * q**4
                )
            )
            if j > m:
                h = -h
            if not vertical:
                h += 0.038 * q * (1 - q)
            xx = x + chord * ((q - 0.25) * Math.cos(angle) + h * Math.sin(angle))
            zz = chord * (h * Math.cos(angle) - (q - 0.25) * Math.sin(angle))
            row.append([xx, y + zz, z] if vertical else [xx, y, z + zz])
        return row

    def fin(x, y, z, height, root, tip, sweep, side):
        rows = []
        for f in [0, 0.34, 0.67, 0.91, 1]:
            rows.append(
                foil(
                    x + height * f * sweep, y, z + height * f, root + (tip - root) * f, 0, 0.1, True
                )
            )
        skin("vert_wing", "accent", side, rows[:4], True, True)
        skin("vert_wing", "stripe", side, rows[3:], True, True)

    def horizontal(x, y, z, size, sweep, root):
        for side in [-1, 1]:
            rows = []
            for f in [0, 0.62, 0.92, 1]:
                rows.append(
                    foil(
                        x + f * size * sweep,
                        y + side * f * size,
                        z + 0.045 * f * size,
                        root * (1 - 0.68 * f),
                        0,
                        0.094,
                        False,
                    )
                )
            skin("hori_wing", "wing", side, rows[:3], True, side < 0)
            skin("hori_wing", "accent", side, rows[2:], True, side < 0)

    def fuselage(y, side):
        # The cabin, windshield and paint all use the same loft stations.
        data = [
            [0, 0.015, -0.28],
            [0.009, 0.31, -0.26],
            [0.028, 0.58, -0.2],
            [0.053, 0.73, -0.12],
            [0.086, 0.848, -0.075],
            [0.121, 0.955, -0.012],
            [0.156, 1, 0],
            [0.275, 1, 0],
            [0.54, 1, 0],
            [0.68, 1, 0],
            [0.74, 0.968, 0.023],
            [0.81, 0.86, 0.105],
            [0.875, 0.66, 0.24],
            [0.941, 0.365, 0.39],
            [0.985, 0.139, 0.49],
            [1, 0.025, 0.55],
        ]
        if not cabin:
            data = [
                [0, 0.025, -0.1],
                [0.035, 0.47, -0.12],
                [0.09, 0.7, -0.12],
                [0.155, 0.85, -0.058],
                [0.22, 0.95, -0.02],
                [0.3, 1, 0],
                [0.385, 0.972, 0],
                [0.48, 0.865, 0.01],
                [0.61, 0.62, 0.015],
                [0.78, 0.37, 0.035],
                [0.92, 0.203, 0.08],
                [1, 0.03, 0.16],
            ]
        if shape in ["helo", "gyro", "multi", "lift", "tandem"]:
            data = [
                [0, 0.02, -0.2],
                [0.02, 0.42, -0.12],
                [0.071, 0.71, -0.047],
                [0.12, 0.88, -0.02],
                [0.19, 0.98, 0],
                [0.27, 1, 0],
                [0.38, 1, 0],
                [0.45, 0.94, 0.074],
                [0.52, 0.713, 0.14],
                [0.63, 0.29, 0.29],
                [0.88, 0.152, 0.53],
                [1, 0.072, 0.73],
            ]
            if shape in ["multi", "tandem"]:
                data = [
                    [0, 0.01, -0.06],
                    [0.041, 0.52, -0.02],
                    [0.095, 0.77, -0.02],
                    [0.153, 0.9, -0.01],
                    [0.22, 0.97, 0],
                    [0.4, 1, 0],
                    [0.57, 1, 0],
                    [0.78, 0.94, 0],
                    [0.88, 0.76, 0.05],
                    [0.96, 0.41, 0.18],
                    [1, 0.035, 0.21],
                ]
        profile = []
        for st in data:
            profile.append([st[0] * length, st[1] * r, st[2] * r])
        oval("cabin", "shell", side, profile, y, 0, 1, n)
        for sign in [-1, 1]:
            for j in range(2):
                rows = []
                for s in data[1:]:
                    p = []
                    for angle in [-0.44, -0.53] if j == 0 else [-0.54, -0.595]:
                        p.append(
                            [
                                s[0] * length,
                                y + sign * r * s[1] * 1.009 * Math.cos(angle),
                                (s[2] + s[1] * 1.009 * Math.sin(angle)) * r,
                            ]
                        )
                    rows.append(p)
                skin("cabin", "accent" if j == 0 else "stripe", side, rows, False, sign < 0)
            if cabin and detailed:
                seats = min(42, max(5, int(length * 0.47 / 0.84)))
                for j in range(seats):
                    cx = (0.19 + 0.46 * j / seats) * length
                    h = min(r * 0.1, length * 0.095 / seats)
                    p = []
                    for a in range(10):
                        beta = a * pi / 5
                        p.append(
                            [
                                cx + 0.74 * h * Math.cos(beta),
                                y + sign * 1.003 * r,
                                0.043 * r + h * Math.sin(beta),
                            ]
                        )
                    skin(
                        "cabin",
                        "glass",
                        side,
                        [[[cx, y + sign * 1.003 * r, 0.043 * r]] * 10, p],
                        True,
                        sign < 0,
                    )
        if cabin:
            rows = []
            for j in [2, 3, 4, 5]:
                st = data[j]
                ring = []
                for q in range(12):
                    a = 0.20 + 0.68 * q / 11
                    if j == 2:
                        a += 0.045
                    if j == 5:
                        a -= 0.12
                    ring.append(
                        [
                            length * st[0],
                            y + r * st[1] * 1.024 * Math.cos(a),
                            r * (st[2] + st[1] * 1.024 * Math.sin(a)),
                        ]
                    )
                rows.append(ring)
            for sign in [-1, 1]:
                patch = []
                for j in range(4):
                    arc = []
                    for v in rows[j]:
                        arc.append([v[0], y + sign * (v[1] - y), v[2]])
                    patch.append(arc)
                skin("cockpit", "glass", side, patch, False, sign < 0)
        else:
            scale = 0.235 if shape in ["helo", "multi", "lift", "tandem", "gyro"] else 0.33
            rows = []
            for j in range(10):
                u = j / 9
                band = []
                for h in range(12):
                    a = 0.085 + 2.97 * h / 11
                    f = 0.68 + 0.325 * Math.sin(pi * u) ** 0.56
                    band.append(
                        [
                            length * (scale - 0.142 + 0.288 * u),
                            y + f * r * 0.99 * Math.cos(a),
                            r * (0.056 + 1.21 * f * Math.sin(a)),
                        ]
                    )
                rows.append(band)
            skin("cockpit", "glass", side, rows, False, False)

    # Wing quarter chord position is the placement datum for nacelles and braces.
    half = span / 2
    surface_area = d["area"] * (0.5 if shape in ["bi", "box"] else 1)
    root = 2 * surface_area / (span * (1 + t))
    if shape in [
        "light",
        "high",
        "sail",
        "prop",
        "brace",
        "boat",
        "electric",
        "lift",
        "solar",
        "box",
        "bi",
    ]:
        xw = 0.403 * length
    elif shape == "canard":
        xw = 0.617 * length
    elif shape in ["delta", "swept"]:
        xw = 0.39 * length
    else:
        xw = 0.413 * length
    high = shape in ["high", "prop", "brace", "truss", "cargo", "boat", "tilt", "lift"]
    base_z = (0.78 if high else -0.49) * r
    if shape in ["bi", "box"]:
        base_z = -0.86 * r
    if shape in ["sail", "solar", "delta", "swept", "canard"]:
        base_z = 0

    def station(f, upper):
        slope = Math.tan(rad * d["sweep"])
        slope_z = Math.tan(rad * d["dihedral"])
        height = base_z
        shift = 0
        if upper:
            height = r * (1.48 if shape == "box" else 1.38)
            if shape == "box":
                slope = -slope
                slope_z = -Math.tan(rad * d["dihedral"] * 0.4)
                shift = length * 0.169
            else:
                shift = -length * 0.021
        center = xw + shift + half * f * slope
        chord = root * (1 - (1 - t) * f)
        if shape == "bwb":
            # Four linearly interpolated chord segments with a broad centre.
            # Normalize their integral to the requested projected reference area.
            offsets = [0, 0.18, 0.38, 0.72, 1]
            factors = [1, 0.67, 0.31, 0.205, 0.31 * t]
            total = 0.0
            ratio = 1.0
            for i in range(4):
                delta = offsets[i + 1] - offsets[i]
                total += delta * (factors[i + 1] + factors[i]) / 2
                if f >= offsets[i] and f <= offsets[i + 1]:
                    ratio = factors[i] + (f - offsets[i]) * (factors[i + 1] - factors[i]) / delta
            chord = surface_area * ratio / (span * total)
            # Centrebody leading-edge sweep blends into the outer wing.
            lead = (
                min(f, 0.18) * half * 1.732
                + max(0, min(f, 0.38) - 0.18) * half * 0.97
                + max(0, f - 0.38) * half * slope
            )
            center = lead + 0.25 * chord
            height = 0
        return [center, half * f, height + half * f * slope_z, chord]

    def plane(side, upper):
        steps = [0, 0.09, 0.18, 0.275, 0.38, 0.55, 0.72, 0.83, 0.895, 0.917, 0.97, 1]
        rows = []
        for f in steps:
            x, y, z, c = station(f, upper)
            thick = 0.135 - 0.048 * f
            if shape == "bwb":
                thick = 0.18 - 0.065 * min(f / 0.38, 1)
            rows.append(foil(x, y * side, z, c, rad * d["twist"] * f, thick, False))
        group = "upper_wing" if upper else "main_wing"
        skin(group, "wing", side, rows[:9], True, side < 0)
        skin(group, "stripe", side, rows[8:10], True, side < 0)
        skin(group, "accent", side, rows[9:], True, side < 0)
        if shape in ["jet", "rear", "electric", "twin", "canard", "bwb", "truss"]:
            x, y, z, c = station(1, False)
            h = min(0.043 * span, 0.94 * c)
            middle = foil(
                x + h * 0.08, y * side, z + h * 0.22, c * 0.86, rad * d["twist"], 0.068, False
            )
            top = foil(x + h * 0.67, y * side, z + h, c * 0.34, rad * d["twist"], 0.058, False)
            skin(group, "accent", side, [rows[-1], middle, top], True, side < 0)
        if shape == "solar":
            for i in range(1, 15):
                p = []
                for f in [i / 17, (i + 0.936) / 17]:
                    x, y, z, c = station(f, False)
                    ring = []
                    for j in range(7):
                        q = 0.1 + d["coverage"] * 0.83 * j / 6
                        h = (
                            5
                            * (0.135 - 0.048 * f)
                            * (
                                0.2969 * Math.sqrt(q)
                                - 0.126 * q
                                - 0.3516 * q * q
                                + 0.2843 * q**3
                                - 0.1036 * q**4
                            )
                        )
                        h += 0.038 * q * (1 - q) + 0.0027
                        angle = rad * d["twist"] * f
                        ring.append(
                            [
                                x + c * ((q - 0.25) * Math.cos(angle) + h * Math.sin(angle)),
                                side * y,
                                z + c * (h * Math.cos(angle) - (q - 0.25) * Math.sin(angle)),
                            ]
                        )
                    p.append(ring)
                skin("panels", "glass", side, p, False, side < 0)
        if shape in ["truss", "brace", "high"]:
            x, y, z, c = station(d["attach"] if shape != "high" else 0.51, False)
            start = [0.368 * length, side * 0.72 * r, -0.66 * r]
            end = [x, side * y, z]
            bar("strut", "metal", side, start, end, min(0.01 * length, c * 0.063))
            if shape == "truss":
                xx, yy, zz, _cc = station(d["attach"] * 0.58, False)
                bar(
                    "strut",
                    "metal",
                    side,
                    [0.42 * start[0] + 0.58 * x, side * yy, 0.42 * start[2] + 0.58 * z],
                    [xx, side * yy, zz],
                    0.0048 * length,
                )
        if shape in ["truss", "electric"]:
            rows = []
            for f in [d["attach"] - 0.004, d["attach"] + 0.004]:
                x, y, z, c = station(f, False)
                rows.append(
                    foil(
                        x,
                        side * y,
                        z,
                        c * 1.003,
                        rad * d["twist"] * f,
                        (0.135 - 0.048 * f) * 1.04,
                        False,
                    )
                )
            skin(group, "dark", side, rows, True, side < 0)
        if upper and shape == "box":
            lo = station(1, False)
            hi = station(1, True)
            rows = []
            for u in [0, 0.09, 0.86, 1]:
                x = lo[0] + u * (hi[0] - lo[0])
                z = lo[2] + u * (hi[2] - lo[2])
                rows.append(foil(x, side * half, z, lo[3], 0, 0.07, True))
            skin("strut", "accent", side, rows, True, True)
        if upper and shape == "bi":
            for f in [0.16, 0.755]:
                a = station(f, False)
                b = station(f, True)
                for q in [0, 0.47]:
                    bar(
                        "strut",
                        "dark",
                        side,
                        [a[0] + a[3] * q, side * a[1], a[2]],
                        [b[0] + b[3] * q, side * b[1], b[2]],
                        0.0045 * length,
                    )

    # Static airships and rotary-wing families have their own topology.
    if shape == "blimp":
        R = d["diameter"] / 2
        profile = []
        for j in range(25):
            f = j / 24
            profile.append(
                [length * f, R * max(0.004, Math.sin(pi * f)) ** 0.55 * (1.15 - 0.3 * f), 0]
            )
        oval("cabin", "shell", 0, profile, 0, 0, 1, n)
        oval(
            "cockpit",
            "glass",
            0,
            [
                [length * 0.29, 0.02 * R, 0],
                [length * 0.32, 0.19 * R, 0],
                [length * 0.46, 0.19 * R, 0],
                [length * 0.51, 0.02 * R, 0],
            ],
            0,
            -0.956 * R,
            1,
            n,
        )
        for sign in [-1, 1]:
            fin(
                0.8 * length,
                0,
                sign * 0.28 * R,
                sign * 1.12 * R,
                0.14 * length,
                0.08 * length,
                sign * 0.49,
                0,
            )
            pod(length * 0.37, sign * 0.36 * R, -R, 0.094 * R, sign, True)
        horizontal(0.79 * length, 0, 0, 1.43 * R, 0.41, 0.18 * length)
        return aircraft

    if shape == "twin":
        for sign in [-1, 1]:
            cy = sign * d["gap"] * half
            fuselage(cy, sign)
            fin(
                0.813 * length,
                cy,
                r * 0.53,
                0.144 * length,
                0.182 * length,
                0.066 * length,
                0.613,
                sign,
            )
        horizontal(0.861 * length, 0, 0.48 * r, half * (d["gap"] + 0.14), 0.19, 0.105 * length)
    elif shape == "bwb":
        # A low central canopy and small raised dorsal fairing.
        sx = station(0, False)[3]
        oval(
            "cockpit",
            "glass",
            0,
            [
                [0.051 * sx, 0.016 * sx, 0],
                [0.091 * sx, 0.055 * sx, 0],
                [0.123 * sx, 0.071 * sx, 0],
                [0.22 * sx, 0.072 * sx, -0.038 * sx],
            ],
            0,
            0.056 * sx,
            0.6,
            n,
        )
    else:
        fuselage(0, 0)

    if shape in ["helo", "gyro", "multi", "tandem"]:
        radius = d["diameter"] / 2
        if shape == "multi":
            count = int(d["rotors"])
            reach = max(r * 1.47 + radius, radius * 1.07 / max(0.13, Math.sin(pi / max(2, count))))
            for j in range(count):
                a = (j + 0.5) * 2 * pi / count
                x = 0.5 * length + reach * Math.cos(a)
                y = reach * Math.sin(a)
                side = -1 if y < 0 else 1
                bar("arm", "metal", side, [0.5 * length, 0, 0], [x, y, r * 0.68], r * 0.107)
                bar("engine", "accent", side, [x, y, 0.51 * r], [x, y, 1.02 * r], r * 0.18)
                # One disk per axis. Opposing rotors share its footprint.
                if d["engines"] == 2 * count:
                    blade(x, y, 1.04 * r, radius, 2, 2, side, 0.09 * j)
                    blade(x, y, 0.49 * r, radius, 2, 2, side, 0.25 - 0.09 * j)
                else:
                    blade(x, y, 1.04 * r, radius, 3, 2, side, 0.09 * j)
        else:
            positions = 2 if shape == "tandem" else 1
            for j in range(positions):
                x = length * ((0.202 + 0.61 * j) if shape == "tandem" else 0.305)
                z = r * (1.63 + 0.46 * j)
                bar("arm", "metal", 0, [x, 0, 0.69 * r], [x, 0, z], r * 0.065)
                bar("engine", "accent", 0, [x, 0, 0.68 * r], [x, 0, z * 0.82], r * 0.334)
                blade(x, 0, z, radius, 3 if shape == "tandem" else 4, 2, 0, 0.034 + j * 0.19)
            if shape != "tandem":
                fin(
                    0.88 * length,
                    0,
                    0.42 * r,
                    0.132 * length,
                    0.11 * length,
                    0.045 * length,
                    0.4,
                    0,
                )
                horizontal(0.8 * length, 0, 0.34 * r, 0.107 * length, 0.125, 0.073 * length)
                if shape == "helo":
                    blade(0.955 * length, -0.23 * r, 0.8 * r, 0.075 * length, 3, 1, -1, 0.02)
        for sign in [-1, 1]:
            x0 = 0.33 if shape == "multi" else 0.18
            z = -1.35 * r
            bar(
                "gear",
                "dark",
                sign,
                [(x0 - 0.08) * length, sign * r, z],
                [(x0 + 0.34) * length, sign * r, z],
                r * 0.035,
            )
            for f in [x0, x0 + 0.212]:
                bar(
                    "gear",
                    "metal",
                    sign,
                    [f * length, sign * 0.48 * r, -0.44 * r],
                    [f * length, sign * r, z],
                    r * 0.035,
                )
        return aircraft

    for side in [-1, 1]:
        plane(side, False)
        if shape in ["box", "bi"]:
            plane(side, True)
    if shape not in ["bwb", "twin"]:
        h = min(0.224 * length, max(1.27 * r, 0.125 * length))
        tail = min(0.385 * length, 0.182 * span)
        rake = 0.57 if cabin else 0.366
        fin(0.826 * length, 0, 0.47 * r, h, 0.175 * length, 0.058 * length, rake, 0)
        if shape == "canard":
            horizontal(0.161 * length, 0, 0.33 * r, tail, 0.15, 0.088 * length)
        elif shape != "delta":
            tall = shape in ["rear", "cargo", "boat", "prop", "tilt", "sail", "truss", "brace"]
            horizontal(
                (0.823 * length + h * rake) if tall else 0.851 * length,
                0,
                h + 0.36 * r if tall else 0.32 * r,
                tail,
                0.365 if cabin else 0.205,
                length * 0.119,
            )
        if shape == "boat":
            for side in [-1, 1]:
                x, y, z, c = station(0.76, False)
                bar("arm", "metal", side, [x, side * y, z], [x, side * y, -0.81 * r], 0.074 * r)
                oval(
                    "gear",
                    "accent",
                    side,
                    [
                        [x - r, 0.005 * r, 0],
                        [x - 0.6 * r, 0.19 * r, 0],
                        [x + 0.43 * r, 0.201 * r, 0],
                        [x + 1.15 * r, 0.004 * r, 0],
                    ],
                    side * y,
                    -0.81 * r,
                    1,
                    12,
                )
    if shape in ["tilt", "lift"]:
        count = int(d["rotors"])
        radius = d["diameter"] / 2
        for j in range(count):
            if shape == "lift":
                side = 1 if j % 2 else -1
                f = 0.37 + 0.465 * ((j // 2) % max(1, (count + 3) // 4)) / max(
                    1, (count + 3) // 4 - 1
                )
                x, y, z, c = station(f, False)
                xx = x + (-1 if j < count / 2 else 1) * max(1.28 * radius, c * 1.1)
                bar("arm", "metal", side, [x, y * side, z], [xx, y * side, z], 0.106 * radius)
            else:
                side = 1 if j % 2 else -1
                f = 1 - (j // 2) / max(1, (count + 1) // 2)
                xx, y, z, c = station(f, False)
            bar(
                "engine",
                "accent",
                side,
                [xx, side * y, z - 0.2 * r],
                [xx, side * y, z + 0.53 * r],
                0.18 * r,
            )
            blade(
                xx, side * y, z + 0.58 * r, radius, 3 if shape == "tilt" else 2, 2, side, j * 0.06
            )
        if shape == "lift":
            blade(1.014 * length, 0, 0.55 * r, 0.95 * r, 5, 0, 0, 0.038)
        return aircraft

    count = int(d["engines"])
    if count < 1 or d["drive"] == "none":
        return aircraft
    if shape == "dep":
        for side in [-1, 1]:
            for i in range(count // 2):
                outer = i + 1 == count // 2
                x, y, z, c = station(
                    1 if outer else 0.208 + i * 0.725 / max(1, count // 2 - 1), False
                )
                radius = 0.254 * r if outer else 0.106 * r
                pod(x - 0.28 * c - 2 * radius, y * side, z - 0.066 * r, radius, side, True)
        return aircraft
    if count % 2 == 1:
        if prop:
            if shape == "canard":
                blade(1.025 * length, 0, 0.498 * r, 1.54 * r, 3, 0, 0, 0.065)
            else:
                oval(
                    "engine",
                    "accent",
                    0,
                    [
                        [-0.036 * length, 0.018 * r, 0],
                        [0, 0.4 * r, 0],
                        [0.052 * length, 0.748 * r, 0],
                    ],
                    0,
                    -0.13 * r,
                    1,
                    n,
                )
                blade(-0.011 * length, 0, -0.14 * r, 1.52 * r, 2, 0, 0, 0.066)
        elif shape == "aft":
            pod(0.879 * length, 0, 0.47 * r, 0.821 * r, 0, False)
        elif shape in ["delta", "swept"]:
            pod(0.77 * length, 0, 0.06 * r, 0.735 * r, 0, False)
        elif shape == "bwb":
            pod(
                0.53 * station(0, False)[3],
                0,
                0.074 * station(0, False)[3],
                0.042 * length,
                0,
                False,
            )
        else:
            pod(0.772 * length, 0, 1.57 * r, 0.518 * r, 0, False)
    for sign in [-1, 1]:
        for i in range(count // 2):
            if shape == "rear":
                radius = 0.481 * r
                y = sign * (1.406 * r + i * radius * 2.4)
                x = 0.684 * length
                z = 0.514 * r
                bar(
                    "strut",
                    "metal",
                    sign,
                    [x + 0.78 * radius, 0.7 * r * sign, 0.224 * r],
                    [x + radius, y, z],
                    radius * 0.32,
                )
            elif shape in ["delta", "swept"]:
                radius = 0.564 * r
                y = sign * (0.568 + i * 1.18) * r
                x = 0.576 * length
                z = -0.285 * r
            elif shape == "bwb":
                radius = 0.038 * length
                y = sign * radius * ((2.33 if count % 2 else 1.51) + i * 2.3)
                xx, yy, zz, cc = station(min(0.98, abs(y) / half), False)
                x = xx + 0.265 * cc
                z = zz + 0.069 * cc + 1.07 * radius
                bar("strut", "metal", sign, [x + radius, y, zz], [x + radius, y, z], 0.275 * radius)
            else:
                f = 0.345 if count // 2 == 1 else 0.286 + i * 0.526 / max(1, count // 2 - 1)
                if shape == "twin":
                    f = d["gap"] + 0.195 + i * 0.317 / max(1, count // 2 - 1)
                if shape == "electric":
                    f = 0.21 + i * 0.38 / max(1, count // 2 - 1)
                xx, yy, zz, cc = station(f, False)
                y = sign * yy
                radius = min(
                    (0.475 if prop else 0.678) * r,
                    span / (max(2, count) * (7.55 if prop else 4.7)),
                    0.486 * cc,
                )
                x = xx - 0.195 * cc - 2.13 * radius
                z = zz - (0.228 if prop else 1.228) * radius
                bar(
                    "strut",
                    "metal",
                    sign,
                    [xx - 0.032 * cc, y, zz],
                    [x + 1.44 * radius, y, z + 0.53 * radius],
                    radius * 0.221,
                )
            pod(x, y, z, radius, sign, prop)
    return aircraft
