"""Bracket the lift target on an unchanged reference grid, with optional static FSI."""

import json
import math
from dataclasses import replace
from pathlib import Path

from ..rans.lift import report, seek, summarize
from . import coupled


def fixed_lift(
    job,
    destination,
    *,
    lower=-1.0,
    upper=5.0,
    target=None,
    mass_kg=None,
    tolerance=0.0005,
    limit=8,
    updates=0,
    reuse=(),
    resume=None,
    power_data=None,
    **options,
):
    if (target is None) == (mass_kg is None):
        raise ValueError("Supply a lift coefficient or a gross mass")
    q = job.conditions.scales["dynamicPa"]
    area = job.grid.area
    if mass_kg is not None:
        if type(mass_kg) not in (float, int) or not math.isfinite(mass_kg) or mass_kg <= 0:
            raise ValueError("Give the mass in kilograms")
        target = mass_kg * 9.80665 / (q * area)
        if power_data is not None and mass_kg != power_data["battery"]["grossKg"]:
            raise ValueError("The lift target and the power report must use the same mass")
        inputs = options.get("structure") or {}
        if inputs.get("support") == "inertia":
            if inputs.get("inertiaKg", mass_kg) != mass_kg:
                raise ValueError("Inertia relief and the lift target must use the same mass")
            options["structure"] = {**inputs, "inertiaKg": mass_kg}
    if len(reuse) > limit or (resume and len(reuse) >= limit):
        raise ValueError("Too many archived points for the search limit")
    dest = Path(destination)
    dest.mkdir(parents=True, exist_ok=False)

    def evaluate(index, angle):
        case = replace(job, conditions=replace(job.conditions, angle=angle))
        output = dest / f"run-{index:02d}"
        archived = []
        if index < len(reuse):
            previous = Path(reuse[index])
            archived = (
                [previous]
                if (previous / "stage-01").is_dir()
                else sorted(previous.glob("step-[0-9][0-9]"))
            )
            if not archived:
                raise ValueError("Use a completed hybrid run or one archived step")
        data = coupled.run(
            case,
            output,
            updates=updates,
            reuse=archived,
            resume=resume if index == len(reuse) else None,
            **options,
        )
        case.write(output / "job.zip")
        if power_data is not None:
            (output / "power.json").write_text(
                json.dumps({**power_data, "job": case.metadata}, indent=2, allow_nan=False) + "\n",
                encoding="utf-8",
            )
        audit = json.loads((output / "result/audit.json").read_bytes())
        point = summarize(audit, audit["cells"])
        final = data["steps"][-1]
        point.update(
            outerSteps=len(data["steps"]),
            maxDispMm=final["maxDispMm"],
            maxMisesMPa=final["maxMisesMPa"],
            liftN=q * area * point["CL"],
            dragN=q * area * point["CD"],
        )
        return point

    data = seek(evaluate, lower, upper, target, tolerance=tolerance, limit=limit)
    if len(reuse) > len(data["points"]) or (resume and len(reuse) >= len(data["points"])):
        raise ValueError("Unexpected extra input solutions")
    data.update(job=job.metadata, areaM2=area, dynamicPa=q, massKg=mass_kg, coupled=updates > 0)
    report(dest, data)
    return data
