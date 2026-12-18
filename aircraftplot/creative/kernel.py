"""Numerical kernel shared verbatim by Python and the browser via PScript.

Inputs and outputs use SI unless indicated. The point model estimates loads
and energy, never certification limits, endurance or installed thrust.
"""

import math as Math


def air(alt):
    # The first two USSA layers cover 0–20 km geometric altitude.
    gas = 8314.32 / 28.9644
    h = 6356766 * alt / (6356766 + alt)
    temp = 288.15 - 0.0065 * min(11000, h)
    p = 101325 * (temp / 288.15) ** (9.80665 / (0.0065 * gas))
    if h > 11000:
        p *= Math.exp(-9.80665 * (h - 11000) / (gas * temp))
    return [p / (gas * temp), Math.sqrt(1.4 * gas * temp)]


def lifting_line(span, area, taper, twist, cl):
    # Prandtl collocation. Prescribe CL via A1, solve simultaneously
    # for root incidence and A3..A17 on the symmetric half wing.
    pi = 3.141592653589793
    count = 9
    root = 2 * area / (span * (1 + taper))
    a1 = cl * area / (pi * span**2)
    a = []
    for i in range(count):
        theta = (i + 1) * pi / (2 * count)
        station = Math.cos(theta)
        chord = root * (1 + (taper - 1) * station)
        term = 2 * span / (pi * chord)
        row = [-1.0]
        for j in range(1, count):
            n = 2 * j + 1
            row.append(Math.sin(n * theta) * (term + n / Math.sin(theta)))
        row.append(twist * pi / 180 * station - a1 * (term * Math.sin(theta) + 1))
        a.append(row)
    for i in range(count):
        pivot = i
        for j in range(i + 1, count):
            if abs(a[j][i]) > abs(a[pivot][i]):
                pivot = j
        saved = a[pivot]
        a[pivot] = a[i]
        a[i] = saved
        v = a[i][i]
        for k in range(i, count + 1):
            a[i][k] /= v
        for j in range(count):
            if j != i:
                coeff = a[j][i]
                for k in range(i, count + 1):
                    a[j][k] -= coeff * a[i][k]
    total = a1 * a1
    for i in range(1, count):
        total += (2 * i + 1) * a[i][count] ** 2
    return [a1 * a1 / total, a[0][count] * 180 / pi]


def box_mass(span, area, loading, taper):
    # Xu et al. (2026) Eq. 11. Only Table 6 interpolation, total area.
    if (
        20.15 <= span <= 27.95
        and 55 <= area <= 67
        and 360 <= loading <= 440
        and 0.45 <= taper <= 0.6
    ):
        return 0.0136 * taper**0.135 * loading**0.830 * span**1.897 * area**0.333
    return None


def variations(d, mode, seed):
    # Return deltas so Python and the studio can replay the same seed.
    points = []
    label = d["layout"]
    if mode == "table6":
        if label == "box":
            for area in [55, 56.5, 58, 61, 64, 67]:
                for span in [20.15, 22.1, 24.05, 26, 27.95]:
                    for loading in [360, 380, 400, 420, 440]:
                        for taper in [0.45, 0.5, 0.55, 0.60]:
                            points.append(
                                {"area": area, "span": span, "mass": area * loading, "taper": taper}
                            )
        return points
    gas = label == "blimp"
    rotor = label in ["multi", "gyro", "helo", "tandem"]
    if mode == "grid":
        if gas or rotor:
            for j in range(25):
                ratio = 0.7 + j * 0.025
                if gas:
                    points.append(
                        {
                            "volume": d["volume"] * ratio**3,
                            "diameter": d["diameter"] * ratio,
                            "length": d["length"] * ratio,
                        }
                    )
                else:
                    points.append({"diameter": d["diameter"] * ratio})
        else:
            twists = [0]
            if d["solver"] == "line":
                twists = [-2, -1, 0, 1, 2]
            for i in range(13):
                for j in range(13):
                    for offset in twists:
                        points.append(
                            {
                                "span": d["span"] * (0.7 + i * 0.05),
                                "area": d["area"] * (0.7 + j * 0.05),
                                "twist": d["twist"] + offset,
                            }
                        )
        return points
    # Park–Miller. Products remain exact integers in binary64.
    for i in range(72):
        r = []
        for j in range(9):
            seed = (seed * 48271) % 2147483647
            r.append(2 * seed / 2147483647 - 1)
        shape = {"length": d["length"] * (1 + 0.16 * r[0]), "width": d["width"] * (1 + 0.16 * r[1])}
        if gas or rotor:
            shape["diameter"] = d["diameter"] * (1 + 0.3 * r[2])
            if gas:
                shape["volume"] = d["volume"] * (1 + 0.16 * r[0]) * (1 + 0.3 * r[2]) ** 2
            if label == "multi":
                shape["rotors"] = 2 * (2 + i % 5)
        else:
            shape["span"] = d["span"] * (1 + 0.29 * r[2])
            shape["area"] = d["area"] * (1 + 0.24 * r[3])
            shape["taper"] = max(0.05, min(1, d["taper"] + 0.25 * r[4]))
            shape["sweep"] = max(-25, min(65, d["sweep"] + 17 * r[5]))
            shape["dihedral"] = max(-15, min(20, d["dihedral"] + 8 * r[6]))
            shape["twist"] = max(-8, min(8, d["twist"] + 3 * r[7]))
            if label == "twin":
                shape["gap"] = 0.33 + 0.17 * r[8]
            if label in ["brace", "truss", "electric"]:
                shape["attach"] = 0.5 + 0.25 * r[8]
            if label in ["tilt", "lift"]:
                shape["diameter"] = d["diameter"] * (1 + 0.2 * r[8])
        points.append(shape)
    return points


def evaluate(d):
    pi = 3.141592653589793
    alt = d["alt"]
    rho, sound = air(alt)
    mass = d["mass"]
    weight = mass * 9.80665
    label = d["layout"]
    size = d["span"]
    area = d["area"]
    speed = d["speed"]
    rotor = label in ["helo", "tandem", "multi", "gyro", "tilt", "lift"]
    fixed = label not in ["helo", "tandem", "multi", "gyro", "blimp"]
    out = {"rho": rho, "sound": sound, "wing": fixed, "rotary": rotor, "fly": False, "hover": False}
    power = 0
    energy = 0
    if label == "blimp":
        # Helium at ambient temperature and pressure. Equivalent displaced mass.
        lift = rho * d["volume"] * (1 - 4.002602 / 28.9644)
        out["buoyantKg"] = lift
        out["marginKg"] = lift - mass
        return out
    if rotor:
        disk = d["rotors"] * pi * (d["diameter"] / 2) ** 2
        out["disk"] = disk
        out["diskLoad"] = mass / disk
        if label == "gyro":
            return out
        ideal = weight * Math.sqrt(weight / (2 * rho * disk)) / 1000
        shaft = ideal / d["fm"]
        out["idealKw"] = ideal
        out["shaftKw"] = shaft
        out["hover"] = True
        # eta is drive efficiency excluding FM in hover. In a mixed
        # mission it is a single illustrative efficiency for both legs.
        out["hoverKw"] = shaft / d["eta"]
        out["hoverKwh"] = out["hoverKw"] * d["minutes"] / 60
        energy = out["hoverKwh"]
        power = shaft
    if fixed:
        mach = speed / sound
        ar = size**2 / area
        loading = mass / area
        q = 0.5 * rho * speed**2
        cl = weight / (q * area)
        out["mach"] = mach
        out["cl"] = cl
        out["ar"] = ar
        out["loading"] = loading
        out["q"] = q
        if label == "box":
            out["panelAr"] = 2 * ar
            out["wingKg"] = box_mass(size, area, loading, d["taper"])
        if label in ["truss", "electric"]:
            out["gateSpan"] = size * d["attach"]
        if mach > 0.9 or cl > 2.5 or ar < 0.35 or ar > 85:
            # Unsupported designs retain geometric results only.
            return out
        e = d["e"]
        if d["solver"] == "line":
            if (
                mach > 0.5
                or ar < 4
                or ar > 40
                or abs(d["sweep"]) > 15
                or cl > 1.5
                or label
                not in ["light", "high", "prop", "sail", "solar", "electric", "dep", "brace"]
            ):
                out["outOfLine"] = True
                return out
            factor, alpha = lifting_line(size, area, d["taper"], d["twist"], cl)
            out["lineE"] = factor
            out["rootAlpha"] = alpha
            e *= factor
        else:
            opt = Math.sqrt(2 * weight / (rho * area * Math.sqrt(pi * ar * e * d["cd0"])))
            out["bestSpeed"] = opt
            out["lowPowerSpeed"] = opt / (3**0.25)
        out["effectiveE"] = e
        d0 = q * area * d["cd0"]
        di = q * area * cl**2 / (pi * ar * e)
        drag = d0 + di
        out["d0"] = d0
        out["di"] = di
        out["drag"] = drag
        out["cd"] = drag / (q * area)
        out["ld"] = weight / drag
        out["fly"] = True
        power = drag * speed / 1000
        out["usefulKw"] = power
        if d["energy"] == "glide":
            out["sink"] = speed / Math.sqrt(1 + out["ld"] ** 2)
            out["glideKm"] = out["ld"] * alt / 1000
            return out
        out["cruiseKwh"] = drag * d["km"] / (3600 * d["eta"])
        energy += out["cruiseKwh"]
    out["inputKw"] = power / d["eta"]
    out["inputKwh"] = energy
    if d["energy"] == "battery":
        out["storeKg"] = energy * 1000 / d["pack"]
        if label == "solar":
            generation = area * d["coverage"] * d["solarEff"] * d["sun"]
            daily = 24 * (out["inputKw"] + d["load"] / 1000)
            out["pvKwh"] = generation
            out["dailyKwh"] = daily
            out["balanceKwh"] = generation - daily
    else:
        heat = 120 if d["energy"] == "hydrogen" else 43
        out["storeKg"] = energy * 3.6 / heat
    return out


def mass_balance(d, fixed_kg, usable):
    # Fixed point for carried storage. Airframe plus payload stay fixed.
    # Reject failures explicitly rather than report the last iterate.
    trace = []
    trial = {}
    for key in d:
        trial[key] = d[key]
    if not (0.02 <= fixed_kg <= 1600000 and 0.05 <= usable <= 1):
        return {"state": "input", "trace": trace}
    if d["layout"] in ["blimp", "gyro"] or d["energy"] == "glide":
        return {"state": "unsupported", "trace": trace}
    trial["mass"] = fixed_kg
    for i in range(80):
        o = evaluate(trial)
        if o["wing"] and not o["fly"]:
            return {"state": "domain", "trace": trace}
        store = o["storeKg"] / usable
        total = fixed_kg + store
        trace.append([trial["mass"], store, total, o["inputKwh"]])
        if total > 1600000:
            return {"state": "domain", "trace": trace}
        if abs(total - trial["mass"]) <= max(1e-9, total * 1e-8):
            return {
                "state": "ok",
                "mass": total,
                "storage": store,
                "energy": o["inputKwh"],
                "trace": trace,
            }
        trial["mass"] = total
    return {"state": "limit", "trace": trace}
