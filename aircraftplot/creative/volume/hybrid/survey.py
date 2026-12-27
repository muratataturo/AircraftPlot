"""Screen catalog geometries for full-span viscous jobs and solve battery histories.

No flow iterations are requested here. An accepted job passed the input and
mesh checks only. Catalog layouts are inferred, often with missing dimensions.
"""

import argparse
import csv
import json
from collections import Counter
from hashlib import sha256
from pathlib import Path

from ... import catalog, design, grade
from .. import paired
from ..engine import BASE
from . import case, mission, transient
from .job import Conditions, Job

SCHEMA = "aero-grid-survey/1"
FIELDS = (
    "index",
    "id",
    "origin",
    "coverage",
    "layout",
    "energy",
    "altM",
    "speedMS",
    "grossKg",
    "condition",
    "mach",
    "reynolds",
    "chord",
    "temperature",
    "firstM",
    "qPa",
    "mesh",
    "solidCells",
    "solidNodes",
    "skinFaces",
    "fluidCells",
    "pitchM",
    "solidQualityMin",
    "volumeDifferencePct",
    "volumeError",
    "tetraSHA256",
    "gridSHA256",
    "prism",
    "prisms",
    "cells",
    "minCoreJRatio",
    "minSweepJRatio",
    "clippedNodes",
    "battery",
    "series",
    "parallel",
    "packKg",
    "lossKwh",
    "sizingPeakC",
    "targetC",
    "transient",
    "steps",
    "peakCellC",
    "peakTimeS",
    "peakSolidC",
    "endCellC",
    "maxImbalanceJ",
    "stop",
)


def flight(d):
    try:
        f = mission.flight(d)
    except ValueError:
        return {"condition": "noWing"}, None
    try:
        c = Conditions(**f)
    except ValueError:
        if f["mach"] < 0.15:
            reason = "slow"
        elif f["mach"] > 0.9:
            reason = "fast"
        elif not 1e6 <= f["reynolds"] <= 3e7:
            reason = "reynolds"
        else:
            reason = "range"
        return {**f, "condition": reason}, None
    return {**f, "condition": "ok", "qPa": c.scales["dynamicPa"]}, c


def note(row, section, reason):
    row[section] = "stopped"
    row["stop"] = " | ".join(filter(None, [row.get("stop"), section + " " + str(reason)[:150]]))


def entry(index, key, *, resolution=24, scale=8, save_heat=None, archived=False):
    record = (catalog(archived=True) if archived else catalog())[key]
    d = design(key, archived=archived)
    conditions, flight_case = flight(d)
    row = {
        "index": index,
        "id": key,
        "origin": record["origin"],
        "coverage": grade(record),
        "layout": d["layout"],
        "energy": d["energy"],
        "altM": d["alt"],
        "speedMS": d["speed"],
        "grossKg": d["mass"],
        **conditions,
        "mesh": "pending",
        "prism": "outside" if flight_case is None else "noGrid",
        "battery": "other",
        "transient": "noPack",
    }
    battery = None
    if d["energy"] == "battery":
        battery = mission.battery(d)
        row["battery"] = battery["state"]
        if battery["state"] == "ok":
            p = battery["pack"]
            row.update(
                series=p["series"],
                parallel=p["parallel"],
                packKg=p["kg"],
                lossKwh=p["lossKwh"],
                sizingPeakC=p["peakC"],
                targetC=battery["thermal"]["maxCellC"],
                transient="noGrid",
            )
    try:
        pair = paired.generate(d, resolution, scale=scale)
    except (ValueError, ArithmeticError) as exc:
        note(row, "mesh", exc)
        return row
    row["mesh"] = "ok"
    for k in (
        "solidCells",
        "solidNodes",
        "skinFaces",
        "fluidCells",
        "pitchM",
        "solidQualityMin",
        "volumeDifferencePct",
        "volumeError",
        "tetraSHA256",
        "gridSHA256",
    ):
        row[k] = pair.report[k]
    if flight_case is not None:
        try:
            job = Job(pair.grid, pair.tetra, flight_case)
            layer = case.Case.create(job).report
            for k in ("prisms", "cells", "minCoreJRatio", "minSweepJRatio", "clippedNodes"):
                row[k] = layer[k]
            row["prism"] = "ready"
        except (ValueError, ArithmeticError) as exc:
            note(row, "prism", exc)
    if battery and battery["state"] == "ok":
        try:
            history = transient.on_pair(pair, key, battery)
        except (ValueError, ArithmeticError) as exc:
            note(row, "transient", exc)
        else:
            row.update(transient="solved", endCellC=history.trace[-1]["cellC"])
            for k in ("steps", "peakCellC", "peakTimeS", "peakSolidC", "maxImbalanceJ"):
                row[k] = history.summary[k]
            if save_heat:
                transient.save(Path(save_heat) / key, pair, history)
    return row


def sha(path):
    return sha256(path.read_bytes()).hexdigest()


def survey(dest, *, resolution=24, scale=8, source=None, ids=None, save_heat=False, resume=False, archived=False):
    # Keep a data-only checkpoint per row. A stopped run can resume after the
    # catalog, compiled solvers and study options have been verified.
    db = catalog(archived=True) if archived else catalog()
    if ids and source:
        raise ValueError("Use either source or IDs")
    keys = list(ids) if ids else [k for k, r in db.items() if not source or r["origin"] == source]
    if not keys or len(set(keys)) != len(keys) or any(k not in db for k in keys):
        raise ValueError("Choose a valid source or distinct catalog IDs")
    options = {
        "schema": SCHEMA,
        "resolution": resolution,
        "scale": scale,
        "saveHeat": save_heat,
        "count": len(keys),
        "source": source or ("selection" if ids else "all"),
        "catalogSHA256": sha256(
            json.dumps(
                [(k, design(k, archived=archived)) for k in keys],
                allow_nan=False,
                sort_keys=True,
                separators=(",", ":"),
            ).encode()
        ).hexdigest(),
        "sha256": {n: sha(BASE / (n + ".wasm")) for n in ("kernel", "paired")},
    }
    dest = Path(dest)
    progress = dest / "progress"
    config = dest / "settings.json"
    if resume:
        if json.loads(config.read_bytes()) != options:
            raise ValueError("Restart parameters or mesh code differ")
    else:
        dest.mkdir(exist_ok=False, parents=True)
        progress.mkdir()
        config.write_text(json.dumps(options, indent=2) + "\n", encoding="utf-8")
    counts = {k: Counter() for k in ("condition", "mesh", "prism", "battery", "transient")}
    table = dest / "survey.csv"
    with (dest / "survey.partial").open("w", encoding="utf-8", newline="") as stream:
        output = csv.DictWriter(stream, fieldnames=FIELDS, lineterminator="\n")
        output.writeheader()
        for j, k in enumerate(keys):
            p = progress / f"{j:06}.json"
            if resume and p.exists():
                r = json.loads(p.read_bytes())
                if r["index"] != j or r["id"] != k:
                    raise ValueError("Check catalog order")
            else:
                r = entry(
                    j,
                    k,
                    resolution=resolution,
                    scale=scale,
                    archived=archived,
                    save_heat=dest / "thermal" if save_heat else None,
                )
                temp = p.with_suffix(".partial")
                temp.write_text(json.dumps(r, allow_nan=False), encoding="utf-8")
                temp.replace(p)
            output.writerow(r)
            for name, count in counts.items():
                count[r[name]] += 1
            if (j + 1) % 100 == 0 or j + 1 == len(keys) or j == 0:
                stream.flush()
                print(
                    j + 1,
                    "/",
                    len(keys),
                    "grids",
                    counts["mesh"]["ok"],
                    "prisms",
                    counts["prism"]["ready"],
                    "thermal",
                    counts["transient"]["solved"],
                    flush=True,
                )
    (dest / "survey.partial").replace(table)
    result = {**options, "states": counts, "tableSHA256": sha(table)}
    (dest / "report.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("dest", type=Path, help="New directory, or an existing checkpoint with --resume")
    p.add_argument("--source", choices=sorted({v["origin"] for v in catalog().values()}))
    p.add_argument("--ids", nargs="+")
    p.add_argument("--archived", action="store_true", help="Replay v1.8 catalog inputs")
    p.add_argument(
        "--save-heat", action="store_true", help="Keep 3D time series for feasible packs"
    )
    p.add_argument("--grid", type=int, default=24, dest="resolution", choices=paired.LEVELS)
    p.add_argument("--scale", type=int, default=8, choices=(4, 8, 16))
    p.add_argument("--resume", action="store_true")
    try:
        result = survey(**vars(p.parse_args()))
    except (ValueError, OSError) as exc:
        p.error(str(exc))
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
