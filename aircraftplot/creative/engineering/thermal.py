"""Constant-power network with two thermal capacitances and a single ambient sink.

The derivative is the sum of two decaying exponentials. Integrating those
modes avoids stepping errors and also works when the shell is insulated.
"""

import math as Math

# Shared with the browser


def decay_integral(rate, seconds):
    x = rate * seconds
    if x < 0.0001:
        return seconds * (1 - x / 2 + x**2 / 6 - x**3 / 24)
    return (1 - Math.exp(-x)) / rate


def lumped_step(initial, ambient, watts, capacity, conductance, seconds):
    rate = conductance / capacity
    return initial + (watts / capacity - rate * (initial - ambient)) * decay_integral(rate, seconds)


def thermal_modes(core, shell, ambient, watts, cc, cs, contact, ua):
    a = contact / cc
    b = contact / cs
    u = ua / cs
    gap = Math.sqrt((a - b - u) ** 2 + 4 * a * b)
    fast = 0.5 * (a + b + u + gap)
    slow = a * u / fast
    # Project each forcing term separately. Projecting the two net rates
    # subtracts very large opposing contact fluxes, losing small heat inputs
    # for stiff or insulated components. Use (a-s)(b+u-s) = a*b as well.
    bb = b + u - slow
    aa = a * b / bb
    q = watts / cc
    diff = core - shell
    env = shell - ambient
    core_slow = (bb * (q - slow * diff) - a * u * env) / gap
    case_slow = (b * (q - slow * diff) - aa * u * env) / gap
    core_fast = (aa * q - a * (aa + b) * diff + a * u * env) / gap
    case_fast = (-b * q + b * (a + bb) * diff - bb * u * env) / gap
    return [
        [core, slow, fast, core_slow, core_fast],
        [shell, slow, fast, case_slow, case_fast],
    ]


def temperature_at(mode, seconds):
    return (
        mode[0]
        + mode[3] * decay_integral(mode[1], seconds)
        + mode[4] * decay_integral(mode[2], seconds)
    )


def extreme_time(mode):
    if mode[3] * mode[4] >= 0:
        return -1
    return Math.log(-mode[4] / mode[3]) / (mode[2] - mode[1])


def thermal_cycle(legs, c, ua, detail):
    core = c["initialC"]
    shell = core
    peak = core
    case_peak = shell
    peak_minute = 0
    capacity = c["specificHeat"] * c["thermalKg"]
    cc = capacity * c["corePct"] / 100
    cs = capacity - cc
    elapsed = 0
    heat = 0
    trace = []
    stages = []
    for i in range(len(legs)):
        leg = legs[i]
        watts = leg["powerKw"] * 10 * c["lossPct"]
        ambient = leg["ambientC"]
        duration = leg["minutes"] * 60
        modes = thermal_modes(core, shell, ambient, watts, cc, cs, c["contactW"], ua)
        # A derivative with two real modes has at most one interior zero.
        times = [0, duration]
        if detail:
            for j in range(1, 21):
                times.append(duration * j / 21)
        for mode in modes:
            t = extreme_time(mode)
            if 0 < t < duration:
                times.append(t)
        times.sort(key=lambda x: x)
        for t in times:
            core = temperature_at(modes[0], t)
            shell = temperature_at(modes[1], t)
            minute = (elapsed + t) / 60
            if core > peak:
                peak = core
                peak_minute = minute
            case_peak = max(case_peak, shell)
            if detail:
                trace.append(
                    {
                        "minute": minute,
                        "coreC": core,
                        "caseC": shell,
                        "ambientC": ambient,
                        "heatW": watts,
                        "leg": i,
                    }
                )
        elapsed += duration
        heat += watts * duration
        stages.append(
            {"leg": i, "minute": elapsed / 60, "heatW": watts, "coreC": core, "caseC": shell}
        )
    stored = cc * (core - c["initialC"]) + cs * (shell - c["initialC"])
    return {
        "state": "ok",
        "peakC": peak,
        "peakMinute": peak_minute,
        "peakCaseC": case_peak,
        "endC": core,
        "marginC": c["limitC"] - peak,
        "generatedKwh": heat / 3600000,
        "storedKwh": stored / 3600000,
        "rejectedKwh": (heat - stored) / 3600000,
        "trace": trace,
        "stages": stages,
    }


def thermal_analysis(duty, c):
    if duty["state"] != "ok":
        return {"state": duty["state"]}
    legs = duty["legs"]
    ua = c["coolingW"]
    out = thermal_cycle(legs, c, ua, True)
    # The same duty at other conductances, without assuming that ambient
    # heating always decreases the maximum temperature.
    sweep = []
    for factor in [0, 0.5, 1, 1.5, 2]:
        conductance = ua * factor
        cycle = thermal_cycle(legs, c, conductance, False)
        sweep.append({"ua": conductance, "peakC": cycle["peakC"]})
    out["cooling"] = sweep
    return out
