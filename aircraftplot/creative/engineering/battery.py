"""Discrete pack sizing for a fixed, piecewise-constant bus demand.

Identical cells use a constant open-circuit voltage and series resistance.
For a given series count, more parallel cells lower current, voltage drop,
charge removed, loss and heat per cell. A fixed per-cell UA preserves this
ordering even in a changing ambient. Thus a binary search finds the exact
lower feasible count; integer budgets give the upper count. No continuous
relaxation, chemistry database or simulation of a protection circuit is used.
"""

import math as Math

from .thermal import lumped_step

# Shared with the browser


def discharge_current(watts, voltage, resistance):
    determinant = voltage**2 - 4 * resistance * watts
    if determinant < 0:
        return -1
    return 2 * watts / (voltage + Math.sqrt(determinant))


def pack_trial(legs, c, series, parallel, detail):
    cells = series * parallel
    voltage = c["cellV"]
    resistance = c["cellMohm"] / 1000
    capacity = c["cellCp"] * c["cellGrams"] / 1000
    overhead = 1 + c["overheadPct"] / 100
    heat = 0
    used = 0
    elapsed = 0
    amps_max = 0
    loaded_min = voltage * series
    temperature = c["initialC"]
    peak = temperature
    if peak > c["maxCellC"]:
        return {"state": "temperature"}
    trace = []
    for i in range(len(legs)):
        leg = legs[i]
        seconds = leg["minutes"] * 60
        amps = discharge_current(leg["powerKw"] * 1000 / cells, voltage, resistance)
        if amps < 0:
            return {"state": "power"}
        volts = series * (voltage - resistance * amps)
        amps_max = max(amps_max, amps)
        loaded_min = min(loaded_min, volts)
        if amps > c["cellAmps"] + 1e-10:
            return {"state": "current"}
        if volts < c["lowBusV"] - 1e-10 or series * c["fullV"] > c["highBusV"] + 1e-10:
            return {"state": "voltage"}
        loss = amps**2 * resistance
        heat += cells * loss * seconds / 3600000
        end_c = lumped_step(temperature, leg["ambientC"], loss, capacity, c["cellUA"], seconds)
        peak = max(peak, end_c)
        if peak > c["maxCellC"] + 1e-9:
            return {"state": "temperature"}
        removed = amps * seconds / 3600
        soc = 100 * (1 - (used + removed) / c["cellAh"])
        if soc < c["reservePct"] - 1e-9:
            return {"state": "reserve"}
        if detail:
            for j in range(13):
                t = seconds * j / 12
                value = lumped_step(temperature, leg["ambientC"], loss, capacity, c["cellUA"], t)
                trace.append(
                    {
                        "leg": i,
                        "minute": (elapsed + t) / 60,
                        "cellC": value,
                        "socPct": 100 * (1 - (used + removed * j / 12) / c["cellAh"]),
                        "cellA": amps,
                        "busV": volts,
                        "busA": amps * parallel,
                        "lossKw": loss * cells / 1000,
                    }
                )
        elapsed += seconds
        temperature = end_c
        used += removed
    return {
        "state": "ok",
        "series": series,
        "parallel": parallel,
        "cells": cells,
        "kg": cells * c["cellGrams"] * overhead / 1000,
        "liters": cells * c["cellMl"] * overhead / 1000,
        "nominalKwh": cells * c["cellAh"] * voltage / 1000,
        "lossKwh": heat,
        "minBusV": loaded_min,
        "fullBusV": series * c["fullV"],
        "peakA": amps_max,
        "peakRate": amps_max / c["cellAh"],
        "endSoc": 100 * (1 - used / c["cellAh"]),
        "peakC": peak,
        "endC": temperature,
        "trace": trace,
    }


def optimize_pack(d, duty, c):
    if duty["state"] != "ok":
        return {"state": duty["state"]}
    if not duty["battery"]:
        return {"state": "fuel"}
    if duty["energyKwh"] <= 0:
        return {"state": "empty"}
    if c["cellV"] > c["fullV"]:
        return {"state": "cell"}
    first = Math.ceil(c["lowBusV"] / c["cellV"] - 1e-10)
    last = Math.floor(c["highBusV"] / c["fullV"] + 1e-10)
    if first > last:
        return {"state": "bus"}
    overhead = 1 + c["overheadPct"] / 100
    kg_cap = min(d["mass"], c["budgetKg"])
    max_kg = Math.floor(kg_cap * 1000 / (c["cellGrams"] * overhead) + 1e-9)
    max_l = Math.floor(c["budgetL"] * 1000 / (c["cellMl"] * overhead) + 1e-9)
    loss_target = c["objective"] == "loss" and c["cellMohm"] > 0
    max_p = int(c["maxParallel"])
    skipped = {
        "power": 0,
        "current": 0,
        "voltage": 0,
        "temperature": 0,
        "reserve": 0,
        "mass": 0,
        "volume": 0,
    }
    legs = duty["legs"]
    candidates = []
    closest = None
    evaluated = 0
    feasible = 0
    for series in range(first, last + 1):
        minimum = 1
        maximum = max_p
        trial = pack_trial(legs, c, series, maximum, False)
        evaluated += 1
        if trial["state"] != "ok":
            skipped[trial["state"]] += 1
            continue
        while minimum < maximum:
            middle = int((minimum + maximum) / 2)
            test = pack_trial(legs, c, series, middle, False)
            evaluated += 1
            if test["state"] == "ok":
                maximum = middle
                trial = test
            else:
                minimum = middle + 1
        if closest is None or trial["cells"] < closest["cells"]:
            closest = trial
        top = min(max_p, Math.floor(min(max_kg, max_l) / series))
        if minimum > top:
            if max_kg <= max_l:
                skipped["mass"] += 1
            else:
                skipped["volume"] += 1
            continue
        feasible += top - minimum + 1
        if loss_target and top > minimum:
            trial = pack_trial(legs, c, series, top, False)
            evaluated += 1
        # Only one representative per series count is needed. At constant
        # OCV and R, loss depends on total cell count alone.
        trial["minParallel"] = minimum
        trial["maxParallel"] = top
        candidates.append(trial)
    # Ascending series order is the deterministic tie break on both runtimes.
    order = -1 if loss_target else 1
    candidates.sort(key=lambda row: order * row["cells"])
    out = {
        "state": "infeasible",
        "first": first,
        "last": last,
        "space": (last - first + 1) * max_p,
        "checks": evaluated,
        "feasible": feasible,
        "rejected": skipped,
        "candidates": candidates,
        "minimum": closest,
    }
    if len(candidates) > 0:
        choice = candidates[0]
        best = pack_trial(legs, c, choice["series"], choice["parallel"], True)
        out["state"] = "ok"
        out["best"] = best
        out["usableWhKg"] = duty["energyKwh"] * 1000 / best["kg"]
    return out
