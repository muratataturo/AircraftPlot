"""Prepare or solve a filtered catalog selection, one airframe at a time.

Plans contain catalog IDs and mesh fingerprints. All operating points are
regenerated at nominal cruise, with alpha 5 degrees and zero sideslip. The
plan never controls solver paths, command arguments or output filenames.
"""

import argparse
import csv
import json
import math
import shutil
from hashlib import file_digest, sha256
from pathlib import Path
from tempfile import TemporaryDirectory

from ... import catalog, design
from ..engine import BASE
from . import case, coupled, mission
from .job import Job

SCHEMA = "aero-fleet/1"
FIELDS = (
    "number",
    "id",
    "state",
    "cells",
    "solidCells",
    "mach",
    "reynolds",
    "dynamicPa",
    "CL",
    "CD",
    "CMy",
    "liftWeightRatio",
    "logRho",
    "logNu",
    "maxDispMm",
    "maxMisesMPa",
    "minJ",
    "steps",
    "run",
    "issue",
)


def digest(path):
    with path.open("rb") as f:
        return file_digest(f, "sha256").hexdigest()


def read(path):
    return json.loads(path.read_bytes())


def save(path, value):
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def validate(plan):
    known = catalog()
    if (
        not isinstance(plan, dict)
        or set(plan) != {"schema", "airframes"}
        or plan["schema"] != SCHEMA
        or not isinstance(plan["airframes"], list)
        or not 1 <= len(plan["airframes"]) <= len(known)
    ):
        raise ValueError("Choose a nonempty exported RANS plan")
    seen = set()
    for row in plan["airframes"]:
        if (
            not isinstance(row, dict)
            or set(row) != {"id", "cells", "mach", "reynolds", "gridSHA256", "tetraSHA256"}
            or not isinstance(row["id"], str)
            or row["id"] not in known
            or row["id"] in seen
            or any(type(row[k]) not in (float, int) for k in ("mach", "reynolds"))
            or not 0.15 <= row["mach"] <= 0.9
            or not 1e6 <= row["reynolds"] <= 3e7
            or type(row["cells"]) is not int
            or not 0 < row["cells"] <= 2_000_000
        ):
            raise ValueError("Expected distinct known designs with mesh counts")
        seen.add(row["id"])
        for name in ("tetraSHA256", "gridSHA256"):
            tag = row[name]
            if (
                not isinstance(tag, str)
                or len(tag) != 64
                or any(c not in "0123456789abcdef" for c in tag)
            ):
                raise ValueError("Invalid mesh fingerprint")
    return plan["airframes"]


def from_table(rows):
    """Create a plan from hybrid.survey output without interpreting any paths."""
    entries = [
        {
            "id": row["id"],
            "cells": int(row["cells"]),
            "mach": float(row["mach"]),
            "reynolds": float(row["reynolds"]),
            "gridSHA256": row["gridSHA256"],
            "tetraSHA256": row["tetraSHA256"],
        }
        for row in rows
        if row["prism"] == "ready"
    ]
    result = {"schema": SCHEMA, "airframes": entries}
    validate(result)
    return result


def prepare(row, folder):
    key = row["id"]
    d = design(key)
    job = mission.cruise(d)
    meta = job.metadata
    if any(
        not math.isclose(row[k], meta["conditions"][k], rel_tol=1e-10) for k in ("mach", "reynolds")
    ):
        raise ValueError("Cruise differs from the catalog export")
    if any(meta[k] != row[k] for k in ("gridSHA256", "tetraSHA256")):
        raise ValueError("Mesh differs from the catalog export")
    mesh = case.Case.create(job).report
    if mesh["cells"] != row["cells"]:
        raise ValueError("Different prism grid")
    report = mission.report(key, d, None, job)
    job.write(folder / "job.zip")
    save(folder / "power.json", report)
    save(folder / "mesh.json", mesh)
    if Job.read(folder / "job.zip").metadata != meta:
        raise ValueError("Cannot verify archived job")
    return job, report


def execute(entry, folder, number, mode, young_gpa, pack_leg, solver, threads, reuse):
    job, report = prepare(entry, folder)
    c = job.conditions
    q = c.scales["dynamicPa"]
    result = {
        "number": number,
        "id": entry["id"],
        "state": "prepared",
        "cells": entry["cells"],
        "solidCells": int.from_bytes(job.tetra[44:48], "little"),
        "mach": c.mach,
        "reynolds": c.reynolds,
        "dynamicPa": q,
    }
    if mode != "prepare":
        opts = mission.structure(report["battery"], pack_leg) if pack_leg is not None else None
        study = coupled.run(
            job,
            folder / "solution",
            young_gpa=young_gpa,
            structure=opts,
            updates=6 if mode == "couple" else 0,
            threads=threads,
            solver=solver,
            reuse=reuse,
            full_field=True,
        )
        last = study["steps"][-1]
        stats = read(folder / "solution/result/stats.json")
        if (mode == "couple" and not study["settled"]) or stats["solidState"] != "converged":
            raise ValueError("No settled load transfer")
        weight = design(entry["id"])["mass"] * 9.80665
        result.update(
            state="solved",
            liftWeightRatio=q * job.grid.area * last["CL"] / weight,
            steps=len(study["steps"]),
            **{k: last[k] for k in ("CL", "CD", "CMy", "logRho", "logNu")},
            **{k: stats[k] for k in ("maxDispMm", "maxMisesMPa", "minJ")},
        )
    return result


def hashes(folder):
    return {
        str(path.relative_to(folder)): digest(path)
        for path in sorted(folder.rglob("*"))
        if path.is_file()
        and not path.is_symlink()
        and (
            len(path.relative_to(folder).parts) == 1
            or "result" in path.relative_to(folder).parts
            or path.name in ("coupling.json", "coupling.csv")
        )
    }


def checkpoint(path, rows):
    with TemporaryDirectory(dir=path.parent) as tmp:
        out = Path(tmp) / "results.csv"
        with out.open("w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=FIELDS, lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
        out.replace(path)


def run(
    plan,
    dest,
    *,
    mode="prepare",
    start=1,
    count=1,
    young_gpa=70,
    pack_leg=None,
    solver="SU2_CFD",
    threads=1,
    resume=False,
    reuse=(),
):
    entries = validate(plan)
    if (
        mode not in ("prepare", "run", "couple")
        or type(start) is not int
        or not 1 <= start <= len(entries)
        or type(count) is not int
        or not 1 <= count <= len(entries)
        or type(threads) is not int
        or not 1 <= threads <= 64
        or not 0.001 <= young_gpa <= 1000
        or (
            pack_leg is not None
            and (type(pack_leg) is not int or pack_leg < 0 or mode == "prepare")
        )
        or (reuse and (count != 1 or mode == "prepare"))
    ):
        raise ValueError("Check mode, range, stiffness and solver settings")
    if mode != "prepare" and not reuse and not shutil.which(solver):
        raise ValueError("Install SU2_CFD or supply a trusted executable")
    selection = entries[start - 1 : start - 1 + count]
    options = {
        "schema": SCHEMA,
        "start": start,
        "mode": mode,
        "youngGpa": young_gpa,
        "packLeg": pack_leg,
        "airframes": selection,
        "binaries": {name: digest(BASE / (name + ".wasm")) for name in ("paired", "kernel")},
        "designs": sha256(
            json.dumps(
                [design(r["id"]) for r in selection],
                sort_keys=True,
                allow_nan=False,
                separators=(",", ":"),
            ).encode()
        ).hexdigest(),
    }
    dest = Path(dest)
    if resume:
        if read(dest / "plan.json") != options:
            raise ValueError("Different inputs or execution mode. Use a new directory")
    else:
        dest.mkdir(parents=True, exist_ok=False)
        save(dest / "plan.json", options)
    results = []
    for number, item in enumerate(selection, start):
        marker = dest / f"{number:05d}.json"
        if marker.exists():
            stored = read(marker)
            record = stored["result"]
            name = record["run"]
            if (
                not isinstance(name, str)
                or not name.startswith(f"{number:05d}-")
                or not name[6:].isascii()
                or not name[6:].isdigit()
                or record["id"] != item["id"]
                or record["number"] != number
                or record["state"] != ("prepared" if mode == "prepare" else "solved")
                or not stored["files"]
                or (dest / name).is_symlink()
                or hashes(dest / name) != stored["files"]
            ):
                raise ValueError(f"Checkpoint changed at entry {number}")
        else:
            attempt = 1
            while (dest / f"{number:05d}-{attempt:03d}").exists():
                attempt += 1
            folder = dest / f"{number:05d}-{attempt:03d}"
            folder.mkdir()
            try:
                record = execute(
                    item, folder, number, mode, young_gpa, pack_leg, solver, threads, reuse
                )
            except (ValueError, ArithmeticError, RuntimeError) as exc:
                record = {
                    "number": number,
                    "id": item["id"],
                    "state": "failed",
                    "issue": "Error: " + str(exc).replace("\n", " ")[:300],
                }
            record["run"] = folder.name
            if record["state"] != "failed":
                with TemporaryDirectory(dir=dest) as tmp:
                    saved = Path(tmp) / "verified.json"
                    save(saved, {"result": record, "files": hashes(folder)})
                    saved.rename(marker)
        results.append(record)
        checkpoint(dest / "results.csv", results)
        print(number, record["id"], record["state"], flush=True)
    return results


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("plan", type=Path, help="Plan from the catalog or a survey.csv")
    p.add_argument("dest", type=Path)
    p.add_argument("--mode", choices=("prepare", "run", "couple"), default="prepare")
    p.add_argument("--start", type=int, default=1, help="First ready entry, one-based")
    g = p.add_mutually_exclusive_group()
    g.add_argument("--count", type=int, default=1, help="Maximum number of entries (default one)")
    g.add_argument(
        "--all", action="store_true", help="All remaining entries, possibly very expensive"
    )
    p.add_argument(
        "--resume", action="store_true", help="Check completed outputs and retry remaining aircraft"
    )
    p.add_argument("--young-gpa", type=float, default=70)
    p.add_argument(
        "--pack-leg", type=int, help="Require a feasible battery and impose its leg heat"
    )
    p.add_argument("--solver", default="SU2_CFD")
    p.add_argument("--threads", type=int, default=1)
    p.add_argument(
        "--reuse",
        action="append",
        type=Path,
        default=[],
        help="Completed step, one selected case only",
    )
    args = vars(p.parse_args())
    try:
        path = args.pop("plan")
        if path.stat().st_size > 32 * 1024**2:
            raise ValueError("Plan exceeds 32 MiB")
        if path.suffix == ".csv":
            with path.open(encoding="utf-8-sig", newline="") as f:
                plan = from_table(csv.DictReader(f))
        else:
            plan = read(path)
        if args.pop("all"):
            args["count"] = len(validate(plan))
        rows = run(plan, **args)
    except (OSError, KeyError, ValueError, TypeError) as exc:
        p.error(str(exc))
    if any(r["state"] == "failed" for r in rows):
        p.exit(1, "Review failed cases in results.csv before resuming.\n")


if __name__ == "__main__":
    main()
