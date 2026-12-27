"""Dependency routing and optional coupling through gross mass."""

from ..kernel import evaluate
from .battery import optimize_pack
from .mission import mission
from .plasticity import plasticity_analysis
from .restraint import restrained_member
from .structure import structure_analysis
from .thermal import thermal_analysis

# Shared with the browser


def engineering_analysis(d, o, c, custom, modules):
    out = {}
    if (
        "mission" in modules
        or "thermal" in modules
        or "restraint" in modules
        or "battery" in modules
    ):
        duty = mission(d, o, c, custom)
        out["mission"] = duty
        if "thermal" in modules or "restraint" in modules:
            out["thermal"] = thermal_analysis(duty, c)
            if "restraint" in modules:
                out["restraint"] = restrained_member(out["thermal"], c)
        if "battery" in modules:
            out["battery"] = optimize_pack(d, duty, c)
            if c["coupling"] == "on":
                out["resize"] = resize_pack(d, c, custom, c["fixedKg"])
    if "structure" in modules or "plasticity" in modules:
        beam = structure_analysis(d, o, c)
        out["structure"] = beam
        if "plasticity" in modules:
            out["plasticity"] = plasticity_analysis(beam, c)
    return out


def resize_pack(d, c, custom, fixed_kg):
    # Separate what-if loop. The user supplies all non-pack mass. Include
    # that mass just once, never add a new pack directly to gross mass.
    trace = []
    if not (0.02 <= fixed_kg <= 1600000):
        return {"state": "fixed", "trace": trace}
    if c["profile"] in ["manual", "drag"] or c["objective"] != "mass":
        return {"state": "mode", "trace": trace}
    trial = {}
    for key in d:
        trial[key] = d[key]
    if c["profile"] == "electric":
        trial["energy"] = "battery"
        trial["eta"] = c["electricEta"] / 100
    if trial["energy"] != "battery":
        return {"state": "fuel", "trace": trace}
    # Demand is recomputed on every pass. Under a static power demand a
    # discrete solution is exact when consecutive counts agree.
    trial["mass"] = fixed_kg
    seen = []
    for step in range(32):
        output = evaluate(trial)
        duty = mission(trial, output, c, custom)
        # The previous iterate does not impose a mass budget on the next.
        choice = optimize_pack({"mass": 1600000}, duty, c)
        if choice["state"] != "ok":
            return {"state": choice["state"], "trace": trace, "lastKg": trial["mass"]}
        pack = choice["best"]
        next_mass = fixed_kg + pack["kg"]
        trace.append(
            {
                "step": step + 1,
                "grossKg": trial["mass"],
                "packKg": pack["kg"],
                "energyKwh": duty["energyKwh"],
                "nextKg": next_mass,
                "cells": pack["cells"],
            }
        )
        if next_mass > 1600000:
            return {"state": "limit", "trace": trace}
        if next_mass == trial["mass"]:
            beam = structure_analysis(trial, output, c)
            heat = thermal_analysis(duty, c)
            # Freezing the scaled inputs keeps the model and search bounds
            # identical when the user adopts a converged design.
            locked = {"coupling": "off", "profile": "aircraft"}
            for key in [
                "wallMm",
                "thermalKg",
                "contactW",
                "coolingW",
                "budgetKg",
                "budgetL",
                "lowBusV",
                "highBusV",
                "fixedKg",
            ]:
                locked[key] = c[key]
            return {
                "design": trial,
                "overrides": locked,
                "state": "ok",
                "trace": trace,
                "grossKg": next_mass,
                "deltaKg": next_mass - d["mass"],
                "packKg": pack["kg"],
                "energyKwh": duty["energyKwh"],
                "series": pack["series"],
                "parallel": pack["parallel"],
                "endSoc": pack["endSoc"],
                "peakCellC": pack["peakC"],
                "peakCoreC": heat["peakC"],
                "peakMpa": beam.get("peakMpa"),
                "tipMm": beam.get("tipMm"),
            }
        if pack["cells"] in seen:
            return {"state": "cycle", "trace": trace}
        seen.append(pack["cells"])
        trial["mass"] = next_mass
    return {"state": "limit", "trace": trace}
