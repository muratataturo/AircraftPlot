"""Uniaxial return mapping and a symmetric, pure-bending fiber section.

Stress and moduli are in MPa. Positive and negative fibers are exact mirrors:
there is no axial force and the reference axis is fixed. History variables
are committed only after sectional moment equilibrium has converged.
"""

from .structure import hollow_section

# Shared with the browser


def material_step(strain, plastic, accumulated, young, strength, hardening):
    trial = young * (strain - plastic)
    excess = abs(trial) - strength - hardening * accumulated
    if excess <= 0:
        return [trial, plastic, accumulated, young]
    increment = excess / (young + hardening)
    signed = -increment if trial < 0 else increment
    return [
        trial - young * signed,
        plastic + signed,
        accumulated + increment,
        young * hardening / (young + hardening),
    ]


def coupon_analysis(c):
    young = c["youngGpa"] * 1000
    strength = c["yieldMpa"]
    hardening = c["hardeningGpa"] * 1000
    plastic = 0
    accumulated = 0
    strain = 0
    stress = 0
    maximum = 0
    amplitude = c["strainPct"] / 100
    targets = [amplitude]
    if c["reversal"] == "reverse":
        targets.append(-amplitude)
    trace = [{"strainPct": 0, "stressMpa": 0, "plasticPct": 0, "accumPct": 0}]
    for target in targets:
        for leg in range(2):
            start = strain
            # Remove stress by relaxing to the current plastic strain.
            end = target if leg == 0 else plastic
            for j in range(1, 33):
                strain = start + (end - start) * j / 32
                result = material_step(strain, plastic, accumulated, young, strength, hardening)
                stress, plastic, accumulated = result[0], result[1], result[2]
                maximum = max(maximum, abs(stress))
                trace.append(
                    {
                        "strainPct": strain * 100,
                        "stressMpa": stress,
                        "plasticPct": plastic * 100,
                        "accumPct": accumulated * 100,
                    }
                )
    return {
        "yieldPct": 100 * strength / young,
        "peakMpa": maximum,
        "residualPct": plastic * 100,
        "accumPct": accumulated * 100,
        "dissipatedKjm3": strength * accumulated * 1000,
        "trace": trace,
    }


def make_fibers(width, height, wall):
    # Two Gauss points per strip on half of the hollow rectangle. The area
    # accounts for its mirror. The final witness fiber has no quadrature weight.
    fibers = []
    outer = height / 2
    for zone in [[0, outer - wall, 2 * wall], [outer - wall, outer, width]]:
        step = (zone[1] - zone[0]) / 8
        for i in range(8):
            for fraction in [0.2113248654051871, 0.7886751345948129]:
                y = zone[0] + (i + fraction) * step
                area = zone[2] * step
                fibers.append([y / outer, y * area * 1000, area, 0.0, 0.0, 0.0])
    fibers.append([1.0, 0.0, 0.0, 0.0, 0.0, 0.0])
    return fibers


def section_trial(fibers, edge, young, strength, hardening, commit):
    moment = 0
    tangent = 0
    yielded = 0
    for f in fibers:
        state = material_step(edge * f[0], f[3], f[4], young, strength, hardening)
        moment += f[1] * state[0]
        tangent += f[1] * state[3] * f[0]
        if commit:
            f[3], f[4], f[5] = state[1], state[2], state[0]
            if f[4] > 1e-13:
                yielded += f[2]
    return [moment, tangent, yielded]


def section_equilibrium(fibers, end, edge, young, strength, hardening, cap, tolerance):
    lower = -cap
    upper = cap
    for iteration in range(44):
        moment, tangent, _unused = section_trial(fibers, edge, young, strength, hardening, False)
        error = end - moment
        if abs(error) <= tolerance:
            return [True, edge]
        if error > 0:
            lower = edge
        else:
            upper = edge
        if upper - lower < 1e-14:
            break
        candidate = edge
        if tangent > 0:
            candidate += error / tangent
        if candidate <= lower or candidate >= upper:
            candidate = (lower + upper) / 2
        edge = candidate
    # A cutoff/collapse is not a new equilibrium. Do not commit the last iterate.
    return [False, 0]


def section_analysis(beam, c):
    if beam["state"] != "ok":
        return {"state": beam["state"]}
    j = beam["critical"]
    row = beam["trace"][j]
    width = beam["criticalWidthM"]
    height = beam["criticalHeightM"]
    wall = beam["criticalWallM"]
    fibers = make_fibers(width, height, wall)
    area, inertia = hollow_section(width, height, wall)
    amplitude = row["momentKnm"] * c["momentScale"]
    young = c["youngGpa"] * 1000
    strength = c["yieldMpa"]
    hardening = c["hardeningGpa"] * 1000
    cap = c["strainCap"] / 100
    first_yield = 2000 * strength * inertia / height
    tolerance = max(first_yield, abs(amplitude)) * 1e-10
    peaks = [amplitude]
    if c["reversal"] == "reverse":
        peaks.append(-amplitude)
    trace = []
    edge = 0
    max_edge = 0
    max_stress = 0
    max_error = 0
    yielded = 0
    surface = fibers[len(fibers) - 1]
    for peak in peaks:
        for step in range(41):
            target = peak * (20 - abs(step - 20)) / 20
            ok, value = section_equilibrium(
                fibers, target, edge, young, strength, hardening, cap, tolerance
            )
            if not ok:
                return {
                    "state": "cutoff",
                    "targetKnm": amplitude,
                    "failedKnm": target,
                    "lastKnm": trace[len(trace) - 1]["momentKnm"],
                    "yieldKnm": first_yield,
                    "trace": trace,
                    "stationM": row["xM"],
                }
            edge = value
            moment, _tangent, plastic_area = section_trial(
                fibers, edge, young, strength, hardening, True
            )
            max_error = max(max_error, abs(moment - target))
            yielded = max(yielded, plastic_area / area)
            max_edge = max(max_edge, abs(edge))
            max_stress = max(max_stress, abs(surface[5]))
            trace.append(
                {
                    "momentKnm": moment,
                    "curvature": 2 * edge / height,
                    "edgePct": edge * 100,
                    "edgeMpa": surface[5],
                    "plasticPct": surface[3] * 100,
                    "yieldedPct": 100 * plastic_area / area,
                }
            )
    residual = []
    for sign in [-1, 1]:
        for i in range(len(fibers)):
            f = fibers[i] if sign > 0 else fibers[len(fibers) - 1 - i]
            residual.append(
                {
                    "depthMm": sign * f[0] * height * 500,
                    "stressMpa": sign * f[5],
                    "plasticPct": sign * f[3] * 100,
                }
            )
    return {
        "state": "ok",
        "trace": trace,
        "residual": residual,
        "stationM": row["xM"],
        "targetKnm": amplitude,
        "yieldKnm": first_yield,
        "peakPct": 100 * max_edge,
        "peakMpa": max_stress,
        "yieldedPct": 100 * yielded,
        "residualCurvature": 2 * edge / height,
        "residualMpa": surface[5],
        "equilibriumErrorKnm": max_error,
    }


def plasticity_analysis(beam, c):
    return {"coupon": coupon_analysis(c), "section": section_analysis(beam, c)}
