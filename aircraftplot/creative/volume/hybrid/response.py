"""One-way response at the end of a cruise leg, with the wall traction frozen."""

import json
import math
from array import array
from hashlib import sha256
from pathlib import Path

from .. import Surface, TemperatureFrame, plane, solve
from .coupled import mechanics


def cruise_end(job, solution, recipe, leg, *, young_gpa=70, alpha_micro=23, steps=3):
    """Apply one recorded temperature field and one matching cruise RANS wall.

    The reference temperature is the initial stress-free mission temperature.
    Load increments solve a static equilibrium at the selected time. They do
    not advance mission time, update the flow, or transport material history.
    """
    summary = solution.summary
    if (
        summary["job"] != job.metadata
        or type(leg) is not int
        or leg < 0
        or leg + 1 >= len(solution.frames)
        or summary["legEnds"][leg + 1]["kind"] != "cruise"
    ):
        raise ValueError("Select the end of a matching cruise segment")
    j, nodal = solution.frames[leg + 1]
    row = solution.trace[j]
    params = summary["parameters"]
    raw = Path(recipe).read_bytes()
    record = json.loads(raw)
    load = record["pressure"]
    if not (
        record["geometry"]["sha256"] == job.metadata["stlSHA256"]
        and record["tetraSha256"] == job.metadata["tetraSHA256"]
        and record["geometry"]["areaM2"] == job.grid.area
        and load["schema"] in ("aero-viscous/1", "aero-viscous-fsi/1")
        and load["solver"] == "SU2 RANS"
        and load["logNu"] <= -7
        and load["logRho"] <= -9
        and all(
            math.isclose(load[k], getattr(job.conditions, k), rel_tol=1e-10)
            for k in ("mach", "reynolds", "angle", "sideslip")
        )
        and math.isclose(load["dynamicPa"], job.conditions.scales["dynamicPa"], rel_tol=1e-10)
        and row["leg"] == leg
        and math.isclose(row["ambientC"] + 273.15, job.conditions.temperature, abs_tol=0.01)
    ):
        raise ValueError("Use the RANS wall from the same geometry, grid and cruise condition")
    body = Surface.load(
        job.grid.stl,
        area_m2=job.grid.area,
        expected=record["geometry"]["sha256"],
        pressure=load,
        tetra=job.tetra,
        expected_tetra=record["tetraSha256"],
    )
    frame = TemperatureFrame(
        record["tetraSha256"], row["seconds"], params["initialC"], array("d", nodal)
    )
    config = mechanics(
        job,
        young_gpa,
        {
            "support": "inertia",
            "payloadKg": params["packKg"],
            "inertiaKg": params["grossKg"],
            "payloadLayout": "pair" if params["paired"] else "single",
            "payloadXPct": params["x"] * 100,
            "payloadYPct": params["y"] * 100,
            "payloadZPct": params["z"] * 100,
            "payloadRadiusPct": params["radius"] * 100,
            "steps": steps,
        },
    )
    config.update(alphaMicro=alpha_micro, conductivity=params["conductivity"])
    result = solve(body, config, temperature_frame=frame)
    s = result.stats
    if not (
        s["minJ"] > 0
        and s["relative"] <= 1e-7
        and not s["fixedNodes"]
        and max(s["frameShiftM"], s["frameTwistRad"]) <= 1e-8
        and all(math.isclose(s[k], row[k], abs_tol=1e-8) for k in ("minC", "maxC", "meanC"))
    ):
        raise ValueError("Temperature handoff or mechanical equilibrium failed")
    info = {
        "schema": "aero-cruise-response/1",
        "leg": leg,
        "seconds": row["seconds"],
        "tetraSHA256": frame.tetra_sha256,
        "recipeSHA256": sha256(raw).hexdigest(),
        "referenceC": frame.reference_c,
        "wall": load["schema"],
        "settings": result.inputs,
        "stats": s,
        "increments": result.history["solid"],
    }
    return result, info


def write(dest, result, info):
    for kind in ("skin", "solid"):
        (dest / ("response-" + kind + ".vtk")).write_bytes(result.vtk(kind))
    (dest / "response.json").write_text(
        json.dumps(info, allow_nan=False, indent=2) + "\n", encoding="utf-8"
    )
    if min(result.fields["Points"][1::3]) < 0 < max(result.fields["Points"][1::3]):
        section = plane.intersect(result, "y", 0)
        (dest / "response-section.vtk").write_bytes(plane.vtk(section))
        (dest / "response-section.csv").write_bytes(plane.csv_data(section))
