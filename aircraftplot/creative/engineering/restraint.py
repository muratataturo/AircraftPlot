"""Prescribed thermal restraint of a uniform member with uniaxial plasticity.

A chosen fraction of the free thermal strain is prevented by prescribed
end motion. This is a kinematic boundary condition, not a spring model.
We replay both temperature extrema from the two-node transient. The same
bilinear material is used here, in the coupon and in the wing fibers.
"""

from .plasticity import material_step

# Shared with the browser


def restrained_member(thermal, c):
    if thermal["state"] != "ok":
        return {"state": thermal["state"]}
    ref = c["initialC"]
    node = "coreC" if c["thermalNode"] == "core" else "caseC"
    alpha = c["alphaMicro"] * 1e-6
    blocked = c["restraintPct"] / 100
    young = c["youngGpa"] * 1000
    hardening = c["hardeningGpa"] * 1000
    yield_mpa = c["yieldMpa"]
    plastic = 0
    accumulated = 0
    peak = 0
    index = 0
    stress = 0
    trace = []
    for row in thermal["trace"]:
        free = alpha * (row[node] - ref)
        mechanical = -blocked * free
        if abs(free) > 0.05 or abs(mechanical) > 0.05:
            return {"state": "thermalRange"}
        update = material_step(mechanical, plastic, accumulated, young, yield_mpa, hardening)
        stress, plastic, accumulated = update[0], update[1], update[2]
        if abs(stress) > peak:
            peak = abs(stress)
            index = len(trace)
        trace.append(
            {
                "minute": row["minute"],
                "leg": row["leg"],
                "tempC": row[node],
                "freeMicro": free * 1e6,
                "totalMicro": (free + mechanical) * 1e6,
                "mechanicalMicro": mechanical * 1e6,
                "plasticMicro": plastic * 1e6,
                "stressMpa": stress,
            }
        )
    return {
        "state": "ok",
        "peakMpa": peak,
        "peakIndex": index,
        "endMpa": stress,
        "plasticPct": plastic * 100,
        "accumulatedPct": accumulated * 100,
        "trace": trace,
    }
