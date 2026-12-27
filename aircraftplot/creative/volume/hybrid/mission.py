"""Transfer a design's cruise state and a battery leg to a full-span study.

Hold gross mass, velocity and atmospheric density fixed. The cell loss at a
selected leg is an imposed *steady* heat source in the solid. It is neither
a coolant prediction nor a simulation of the battery's transient cell core.
"""

import json
import math
from pathlib import Path

from ... import analyze, engineering
from .. import paired
from ..rans.grid import scales
from ..settings import settings
from .job import Conditions, Job

SCHEMA = "aero-cruise-loads/1"


def flight(d):
    """Match the mission speed and density using SU2's air constants."""
    o = analyze(d)
    if not o["wing"] or d["speed"] <= 0 or d["span"] <= 0:
        raise ValueError("A fixed wing, cruise speed and positive span are required")
    height = 6356766 * d["alt"] / (6356766 + d["alt"])
    temperature = 288.15 - 0.0065 * min(11000, height)
    velocity = d["speed"]
    chord = d["area"] / d["span"]
    mach = velocity / math.sqrt(1.4 * 287.058 * temperature)
    viscosity = scales(mach, temperature, 1e6, length=chord)["viscosityPas"]
    reynolds = o["rho"] * velocity * chord / viscosity
    return {
        "mach": mach,
        "temperature": temperature,
        "reynolds": reynolds,
        "chord": chord,
        "firstM": 22 * chord / reynolds,
    }


def cruise(d, *, angle=5.0, sideslip=0.0, resolution=24, scale=8, layers=16, growth=1.48):
    c = Conditions(**flight(d), angle=angle, sideslip=sideslip, layers=layers, growth=growth)
    pair = paired.generate(d, resolution, scale=scale)
    return Job(pair.grid, pair.tetra, c)


def battery(d, inputs=None, *, arrangement=None):
    """Resolve the selected pack, or check a specified (series, parallel) pair."""
    analysis = engineering.run(d, inputs, modules=["mission", "battery"])
    search, duty = analysis["battery"], analysis["mission"]
    if duty["state"] != "ok" or search["state"] != "ok":
        return {"state": search["state"], "legs": []}
    pack = search["best"]
    if arrangement is not None:
        from ...engineering.battery import pack_trial

        options = analysis["settings"]
        if not (
            isinstance(arrangement, (list, tuple))
            and len(arrangement) == 2
            and all(type(n) is int and n > 0 for n in arrangement)
            and arrangement[0] <= search["last"]
            and arrangement[1] <= options["maxParallel"]
        ):
            raise ValueError("Use two positive integer counts inside the search envelope")
        pack = pack_trial(duty["legs"], options, *arrangement, True)
        if pack["state"] != "ok":
            return {"state": pack["state"], "legs": []}
        if (
            pack["kg"] > min(options["budgetKg"], d["mass"]) + 1e-9
            or pack["liters"] > options["budgetL"] + 1e-9
        ):
            return {"state": "packaging", "legs": []}
    legs = []
    for i, leg in enumerate(duty["legs"]):
        series = [s for s in pack["trace"] if s["leg"] == i]
        kw = series[0]["lossKw"]
        if not all(x["lossKw"] == kw for x in series):
            raise ValueError("Use a constant-power segment")
        valid = (
            0.001 <= kw <= 1000 and -100 <= leg["ambientC"] <= 150 and 0 < pack["kg"] < d["mass"]
        )
        legs.append(
            {
                **leg,
                "index": i,
                "lossKw": kw,
                "cellEndC": series[-1]["cellC"],
                "eligible": valid,
            }
        )
    energy = sum(r["minutes"] * r["lossKw"] / 60 for r in legs)
    if not math.isclose(energy, pack["lossKwh"], abs_tol=1e-9):
        raise ValueError("Segment losses do not sum to the battery energy loss")
    return {
        "state": "ok",
        "grossKg": d["mass"],
        "objective": "fixed" if arrangement is not None else analysis["settings"]["objective"],
        "feasible": search["feasible"],
        "thermal": {
            k: analysis["settings"][k]
            for k in ("initialC", "cellGrams", "cellCp", "cellUA", "specificHeat", "maxCellC")
        },
        "space": search["space"],
        "pack": {k: v for k, v in pack.items() if k != "trace"},
        "legs": legs,
    }


def report(key, d, inputs, job):
    return {
        "schema": SCHEMA,
        "design": key,
        "job": job.metadata,
        "state": job.conditions.scales,
        "battery": battery(d, inputs),
    }


def structure(data, leg):
    if data.get("state") != "ok" or type(leg) is not int or not 0 <= leg < len(data["legs"]):
        raise ValueError("Select a valid leg of a feasible battery design")
    row = data["legs"][leg]
    if not row["eligible"] or row["index"] != leg or row["lossKw"] <= 0:
        raise ValueError("No positive, supported heat load for this segment")
    values = {
        "inertiaKg": data["grossKg"],
        "payloadKg": data["pack"]["kg"],
        "support": "inertia",
        "thermalLoad": "station",
        "heatKw": row["lossKw"],
        "ambientC": row["ambientC"],
    }
    settings(values)
    if not 0 < values["payloadKg"] < values["inertiaKg"]:
        raise ValueError("The pack must fit within the gross mass")
    return values


def load_report(path, job):
    with Path(path).open("rb") as stream:
        raw = stream.read(1024**2 + 1)
    if len(raw) > 1024**2:
        raise ValueError("Use a cruise report up to 1 MiB")
    r = json.loads(raw)
    if (
        not isinstance(r, dict)
        or r.get("schema") != SCHEMA
        or r.get("job") != job.metadata
        or r.get("state") != job.conditions.scales
        or not isinstance(r.get("battery"), dict)
    ):
        raise ValueError("Cruise report and input job differ")
    return r


def from_report(path, job, leg):
    return structure(load_report(path, job)["battery"], leg)
