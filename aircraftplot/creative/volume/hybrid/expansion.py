"""Free thermal deformation at the end of any mission segment.

Use a matching airframe grid with a transient solution, or run this module
on a saved sizing result containing battery.json and a mission directory.
The lumped cell temperature is not prescribed on any of the structural nodes.
"""

import argparse
import csv
import json
import math
from array import array
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

from .. import Surface, TemperatureFrame, solve
from . import transient

SCHEMA = "aero-thermal-response/1"


def frame(stl, tetra, summary, leg, values, *, young_gpa=70, alpha_micro=23, steps=1):
    """Apply the nodal temperatures in original mesh order, with no wall traction."""
    if (
        summary["schema"] != transient.SCHEMA
        or type(leg) is not int
        or not 0 <= leg < len(summary["legEnds"]) - 1
    ):
        raise ValueError("Select a completed flight or cooldown segment")
    row = summary["legEnds"][leg + 1]
    meta = summary["job"]
    p = summary["parameters"]
    if row["leg"] != leg or not row["seconds"] > 0:
        raise ValueError("Incorrect mission segment")
    body = Surface.load(
        stl,
        mass_kg=p["grossKg"],
        expected=meta["stlSHA256"],
        tetra=tetra,
        expected_tetra=meta["tetraSHA256"],
    )
    return _response(body, meta, p, row, values, young_gpa, alpha_micro, steps)


def _response(body, meta, p, row, values, young_gpa, alpha_micro, steps):
    temp = TemperatureFrame(meta["tetraSHA256"], row["seconds"], p["initialC"], array("d", values))
    settings = {
        "mode": "solid",
        "pressureGrid": "tet4",
        "gLoad": 0,
        "steps": steps,
        "tolerance": 1e-8,
        "law": "neo",
        "youngGpa": young_gpa,
        "alphaMicro": alpha_micro,
        "support": "inertia",
        "inertiaKg": p["grossKg"],
        "payloadKg": p["packKg"],
        "payloadLayout": "pair" if p["paired"] else "single",
        "payloadXPct": p["x"] * 100,
        "payloadYPct": p["y"] * 100,
        "payloadZPct": p["z"] * 100,
        "payloadRadiusPct": p["radius"] * 100,
        "conductivity": p["conductivity"],
    }
    result = solve(body, settings, temperature_frame=temp)
    s = result.stats
    if not (
        s["minJ"] > 0
        and s["relative"] <= settings["tolerance"]
        and not s["fixedNodes"]
        and max(s["frameShiftM"], s["frameTwistRad"]) <= 1e-8
        and all(math.isclose(s[k], row[k], abs_tol=1e-8) for k in ("minC", "maxC", "meanC"))
        and not any(any(result.fields[k]) for k in ("Load", "Reaction", "Inertia"))
    ):
        raise ValueError("Temperature handoff or free-body equilibrium failed")
    return result, {
        "schema": SCHEMA,
        "leg": row["leg"],
        "seconds": row["seconds"],
        "tetraSHA256": temp.tetra_sha256,
        "referenceC": temp.reference_c,
        "wall": None,
        "settings": result.inputs,
        "stats": s,
        "increments": result.history["solid"],
    }


def segment_end(pair, solution, leg, **options):
    """Accept a paired grid or a prism job with its own thermal solution."""
    summary = solution.summary
    expected = pair.report if hasattr(pair, "report") else pair.metadata
    if (
        summary["job"] != expected
        or type(leg) is not int
        or not 0 <= leg < len(solution.frames) - 1
    ):
        raise ValueError("Select the end of a matching segment")
    index, values = solution.frames[leg + 1]
    if (
        solution.trace[index]
        != {k: v for k, v in summary["legEnds"][leg + 1].items() if k not in ("index", "kind")}
        or index != summary["legEnds"][leg + 1]["index"]
    ):
        raise ValueError("Time and segment boundaries differ")
    return frame(pair.grid.stl, pair.tetra, summary, leg, values, **options)


def repeat(folder, *, on_frame=None):
    """Recompute the stored thermal history with its original contact and film."""
    folder = Path(folder)
    battery = json.loads((folder / "battery.json").read_bytes())
    summary = json.loads((folder / "mission/transient.json").read_bytes())
    stl = (folder / "loads.stl").read_bytes()
    mesh = (folder / "loads.tet").read_bytes()
    job = summary["job"]
    if (
        job["tetraSHA256"] != sha256(mesh).hexdigest()
        or job["stlSHA256"] != sha256(stl).hexdigest()
    ):
        raise ValueError("Thermal grid hashes differ")
    p = summary["parameters"]
    body = Surface.load(stl, mass_kg=p["grossKg"], tetra=mesh, expected_tetra=job["tetraSHA256"])
    boundary = transient.Boundary(
        dt=summary["maxStepS"],
        startup=summary.get("startupSubsteps", 1),
        film=p["film"],
        contactW=p["contactW"],
        conductivity=p["conductivity"],
        payloadLayout="pair" if p["paired"] else "single",
        payloadXPct=100 * p["x"],
        payloadYPct=100 * p["y"],
        payloadZPct=100 * p["z"],
        payloadRadiusPct=100 * p["radius"],
    )

    def collect(index, row, values):
        on_frame(index, body, job, p, row, values)

    run = transient._solve(
        mesh,
        job,
        summary["design"],
        battery,
        boundary,
        None,
        on_frame=collect if on_frame else None,
    )
    if run.summary != summary:
        raise ValueError("Thermal history changed")
    return stl, mesh, run


def run(folder, dest, *, leg=None, **options):
    """Export a sequence of independent snapshots on one grid, one per leg."""
    dest = Path(dest)
    if dest.exists():
        raise FileExistsError(dest)
    stl, mesh, data = repeat(folder)
    dest.parent.mkdir(parents=True, exist_ok=True)
    cases = range(len(data.frames) - 1) if leg is None else [leg]
    with TemporaryDirectory(dir=dest.parent) as temp:
        out = Path(temp) / "snapshots"
        out.mkdir()
        files = []
        for n in cases:
            if not 0 <= n < len(data.frames) - 1:
                raise ValueError("Invalid segment")
            result, info = frame(stl, mesh, data.summary, n, data.frames[n + 1][1], **options)
            name = f"solid-{n + 1:03}"
            (out / (name + ".json")).write_text(
                json.dumps(info, allow_nan=False, indent=2) + "\n", encoding="utf-8"
            )
            (out / (name + ".vtk")).write_bytes(result.vtk("solid"))
            files.append({"name": name + ".vtk", "time": info["seconds"]})
        (out / "solid.vtk.series").write_text(
            json.dumps({"file-series-version": "1.0", "files": files}, indent=2) + "\n",
            encoding="utf-8",
        )
        out.rename(dest)
    return files


PEAKS = ("cellC", "maxMisesMPa", "misesP99MPa", "maxDispMm")
STATS = ("minC", "meanC", "maxC", *PEAKS[1:], "minJ", "strainEnergyJ", "relative")


def history(folder, dest, *, young_gpa=70, alpha_micro=23, steps=1, progress=None):
    """Solve at every thermal time level. Retain only a few complete fields.

    Each state is an independent free-body equilibrium, without dynamic
    effects or a carried material history. For equal maxima keep the first.
    """
    dest = Path(dest)
    if dest.exists():
        raise FileExistsError(dest)
    records, peaks = [], {}

    def collect(i, body, job, p, row, values):
        solid, info = _response(body, job, p, row, values, young_gpa, alpha_micro, steps)
        record = {
            "step": i,
            "leg": row["leg"],
            "seconds": row["seconds"],
            "cellC": row["cellC"],
            **{k: solid.stats[k] for k in STATS},
        }
        records.append(record)
        for field in PEAKS:
            if field not in peaks or record[field] > peaks[field][0][field]:
                peaks[field] = record, solid, info, values
        if progress is not None:
            progress(record.copy())

    _, mesh, data = repeat(folder, on_frame=collect)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=dest.parent) as temp:
        out = Path(temp) / "fields"
        out.mkdir()
        with (out / "history.csv").open("w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=list(records[0]), lineterminator="\n")
            writer.writeheader()
            writer.writerows(records)
        selected = {key: item[0]["step"] for key, item in peaks.items()}
        (out / "peaks.json").write_text(json.dumps(selected, indent=2) + "\n", encoding="utf-8")
        for rec, solid, info, values in peaks.values():
            name = f"step-{rec['step']:05d}"
            if (out / (name + ".vtk")).exists():
                continue
            (out / (name + ".vtk")).write_bytes(solid.vtk("solid"))
            (out / (name + "-heat.vtk")).write_bytes(transient.vtk(mesh, values, data.contact))
            (out / (name + ".json")).write_text(
                json.dumps(info, indent=2, allow_nan=False) + "\n", encoding="utf-8"
            )
        out.rename(dest)
    return selected


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("folder", type=Path, help="Saved battery selection")
    cli.add_argument("dest", type=Path, help="New directory for TET4 VTKs and JSON reports")
    modes = cli.add_mutually_exclusive_group()
    modes.add_argument("--leg", type=int, help="Zero-based segment number, default all")
    modes.add_argument(
        "--history",
        action="store_true",
        help="Solve the free solid at each time step and retain the extrema",
    )
    cli.add_argument("--steps", type=int, default=1)
    cli.add_argument("--young-gpa", type=float, default=70)
    cli.add_argument("--alpha-micro", type=float, default=23)
    try:
        args = vars(cli.parse_args())
        if args.pop("history"):
            del args["leg"]
            rows = history(**args)
        else:
            rows = run(**args)
    except (KeyError, ValueError, IndexError, OSError, TypeError) as exc:
        cli.error(str(exc))
    print(json.dumps(rows, indent=2))
