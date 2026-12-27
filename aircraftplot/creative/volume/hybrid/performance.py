"""Use verified weight-matched RANS drag to size an electric pack for one mission.

Rebuild the paired grid and replay the incidence search. Apply the measured total
drag only at that cruise point. The outer mass, geometry and operating point
stay fixed. Propulsor effects and pitch trim remain separate design problems.
"""

import argparse
import json
import math
from dataclasses import replace
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import BadZipFile

from ... import analyze, engineering
from ...engineering.__main__ import load_input
from .. import paired
from ..rans import lift
from . import mission, sizing, transient
from .job import Conditions, Job


def read(path):
    return json.loads(path.read_bytes())


def write(path, data):
    path.write_text(
        json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )


def same(a, b):
    return math.isclose(a, b, rel_tol=1e-10, abs_tol=1e-12)


def point(run, job, coupled):
    """Verify operating point, solid, final stage and hashes, including the wall file."""
    result = run / "result"
    outer = read(run / "coupling.json")
    audit = read(result / "audit.json")
    field = read(result / "flow.fields.json")
    final = outer["steps"][-1]
    meta = job.metadata
    if (
        outer["job"] != meta
        or outer["coupled"] != coupled
        or (coupled and not (outer["settled"] and final["settled"]))
        or any(audit[k] != meta[k] for k in ("gridSHA256", "stlSHA256", "tetraSHA256"))
        or audit["configuration"] != meta["conditions"]
        or audit["scales"] != job.conditions.scales
        or audit["refAreaM2"] != job.grid.area
        or audit["stages"][-1]["result"]["full"] != audit["full"]
        or audit["stages"][-1]["sha256"] != audit["sourceSHA256"]
        or any(final[k] != audit["full"][k] for k in ("CL", "CD", "CMy", "CSF"))
        or field["recipeSHA256"] != sha256((result / "loads.json").read_bytes()).hexdigest()
        or field["cells"] != audit["cells"]
    ):
        raise ValueError("The lift point, wall and airframe must come from the same solve")
    for i, stage in enumerate(audit["stages"], 1):
        for name in ("wing.cfg", "history.csv"):
            if (
                sha256((result / f"stage-{i:02d}-{name}").read_bytes()).hexdigest()
                != stage["sha256"][name]
            ):
                raise ValueError("Changed stage data")
    values = lift.summarize(audit, audit["cells"])
    scale = job.conditions.scales["dynamicPa"] * job.grid.area
    values.update(
        maxDispMm=final["maxDispMm"],
        maxMisesMPa=final["maxMisesMPa"],
        outerSteps=len(outer["steps"]),
        liftN=scale * values["CL"],
        dragN=scale * values["CD"],
    )
    return values


def match(design, pair, folder):
    """Accept only a converged search with a specified gross mass and zero sideslip."""
    folder = Path(folder)
    report = read(folder / "lift.json")
    meta = report["job"]
    reference = Job(pair.grid, pair.tetra, Conditions(**meta["conditions"]))
    flow = mission.flight(design)
    q = reference.conditions.scales["dynamicPa"]
    area = pair.grid.area
    target = design["mass"] * 9.80665 / (q * area)
    search = report["search"]
    if (
        report["state"] != "met"
        or report["massKg"] != design["mass"]
        or meta != reference.metadata
        or report["areaM2"] != area
        or not same(area, design["area"])
        or type(report["coupled"]) is not bool
        or reference.conditions.sideslip != 0
        or any(
            not same(meta["conditions"][k], flow[k])
            for k in ("mach", "reynolds", "temperature", "chord")
        )
        or not same(q, analyze(design)["q"])
        or report["dynamicPa"] != q
        or search["targetCL"] != target
        or search["tolerance"] > 0.0005
    ):
        raise ValueError("Match the design, grid, cruise state and mass to a solved lift search")

    def sample(i, angle):
        case = replace(reference, conditions=replace(reference.conditions, angle=angle))
        return point(folder / f"run-{i:02d}", case, report["coupled"])

    replay = lift.seek(
        sample,
        search["lower"],
        search["upper"],
        target,
        tolerance=search["tolerance"],
        limit=search["limit"],
    )
    if any(report[k] != v for k, v in replay.items()) or replay["state"] != "met":
        raise ValueError("The reported solution differs from the recorded incidence search")
    i = replay["selected"]
    actual = replay["points"][i]
    job = replace(reference, conditions=replace(reference.conditions, angle=actual["angle"]))
    return job, actual, folder / f"run-{i:02d}" / "result/loads.json"


def demand(design, inputs, measured):
    """Return matched and polar missions using the same efficiency and auxiliaries."""
    cfg = engineering.validate_study(inputs)
    controls = cfg["settings"]
    if controls.get("ambientShift", 0) != 0:
        raise ValueError("Use the cruise freestream temperature for the structural response")
    if controls.get("profile") == "manual":
        raise ValueError("This calculation needs automatic cruise duration")
    eta = controls.get("electricEta", design["eta"] * 100 if design["energy"] == "battery" else 88)
    controls.update(profile="electric", electricEta=eta, objective="mass", coupling="off")
    nominal = engineering.run(design, cfg, ["mission", "battery"])
    controls.update(profile="drag", cruiseCd=measured["CD"])
    actual = engineering.run(design, cfg, ["mission", "battery"])
    summary = {}
    schedule = actual["mission"]
    if schedule["state"] != "ok" or nominal["mission"]["state"] != "ok":
        raise ValueError("No supported cruise segment")
    leg = next(i for i, v in enumerate(schedule["legs"]) if v["kind"] == "cruise")
    power = measured["dragN"] * design["speed"] / 1000
    aux = actual["settings"]["accessoryKw"]
    if design["layout"] == "solar":
        aux += design["load"] / 1000
    if not same(schedule["legs"][leg]["powerKw"], power * 100 / eta + aux):
        raise ValueError("Cruise work and electrical power differ")
    for name, data in (("polar", nominal), ("rans", actual)):
        duty = data["mission"]
        pack = data["battery"]
        summary[name] = {
            "CD": analyze(design)["cd"] if name == "polar" else measured["CD"],
            "cruiseKw": duty["legs"][leg]["powerKw"],
            "energyKwh": duty["energyKwh"],
            "state": pack["state"],
            "initialKg": pack["best"]["kg"] if pack["state"] == "ok" else None,
        }
    return cfg, {"leg": leg, "thrustPowerKw": power, "drivePct": eta, **summary}


def run(source, folder, dest, *, grid=32, scale=8, sweep=False, margin=None, limit=250):
    """Keep the worst thermal sample and separately solve on the matched RANS grid."""
    key, design, inputs, raw = load_input(Path(source))
    dest = Path(dest)
    if dest.exists():
        raise FileExistsError(dest)
    if sweep and (grid not in (24, 32, 48) or scale != 8):
        raise ValueError("Include the matched grid in the twelve prescribed samples")
    pair = paired.generate(design, grid, scale=scale)
    job, measured, wall = match(design, pair, folder)
    cfg, energy = demand(design, inputs, measured)
    if margin is None:
        margin = 1 if sweep else 0
    options = {"limit": limit, "margin": margin}
    if sweep:
        chosen = sizing.select_samples(key, design, cfg, **options)
    else:
        chosen = sizing.select(pair, key, design, cfg, **options)
    study = {
        "schema": "aero-cruise-performance/1",
        "state": chosen.state,
        "job": job.metadata,
        "point": measured,
        "design": key,
        "grossKg": design["mass"],
        "speedMS": design["speed"],
        "areaM2": job.grid.area,
        "qPa": job.conditions.scales["dynamicPa"],
        "grid": pair.report,
        "liftWeightRatio": measured["liftN"] / (design["mass"] * 9.80665),
        "wallSHA256": sha256(wall.read_bytes()).hexdigest(),
        "selection": chosen.summary,
        **energy,
    }
    dest.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=dest.parent) as temp:
        out = Path(temp) / "case"
        out.mkdir()
        write(
            out / "design.json",
            {
                "schema": "aero-design/1",
                "id": key,
                "name": raw.get("name", key),
                "paint": raw.get("paint", "teal"),
                "design": design,
                "engineering": cfg,
            },
        )
        job.write(out / "job.zip")
        warm = (
            paired.generate(design, chosen.rows[-1]["resolution"])
            if sweep and chosen.history
            else pair
        )
        sizing.save(out / "sizing", warm, chosen)
        if chosen.state == "ok":
            battery = chosen.battery
            report = {
                "schema": mission.SCHEMA,
                "job": job.metadata,
                "design": key,
                "state": job.conditions.scales,
                "battery": battery,
            }
            write(out / "power.json", report)
            result = transient.run(
                job, out / "power.json", out / "flight", wall=wall, leg=energy["leg"]
            )
            if result["peakCellC"] > chosen.target:
                raise ValueError("The selected pack failed the matched-grid thermal check")
            study.update(
                remainingKg=design["mass"] - battery["pack"]["kg"],
                peakCellC=result["peakCellC"],
                peakSolidC=result["peakSolidC"],
                response=result["response"],
            )
        write(out / "performance.json", study)
        out.rename(dest)
    return study


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path, help="Original Creative Mode design JSON")
    cli.add_argument("folder", type=Path, help="Output directory of hybrid lift --mass-kg")
    cli.add_argument("dest", type=Path, help="New directory for the follow-on calculations")
    cli.add_argument("--grid", type=int, default=32, choices=paired.LEVELS)
    cli.add_argument("--scale", type=int, default=8, choices=(4, 8, 16))
    cli.add_argument("--sweep", action="store_true", help="Check 12 samples with 1 K margin")
    cli.add_argument("--margin", type=float, help="Additional temperature margin (K)")
    cli.add_argument("--limit", type=int, default=250, help="Maximum distinct cell counts")
    try:
        result = run(**vars(cli.parse_args()))
    except (OSError, ValueError, KeyError, IndexError, TypeError, BadZipFile) as exc:
        cli.error(str(exc))
    print(json.dumps(result, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
