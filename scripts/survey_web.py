"""Publish the audited catalog with compact summaries for the existing 3D table."""

import argparse
import csv
import gzip
import io
import json
import math
from collections import Counter
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

COLUMNS = (
    "condition",
    "mesh",
    "prism",
    "battery",
    "transient",
    "mach",
    "reynolds",
    "solidCells",
    "cells",
    "volumeDifferencePct",
    "peakCellC",
    "peakTimeS",
    "endCellC",
    "sizingPeakC",
    "targetC",
    "series",
    "parallel",
    "cellErrorK",
    "solidErrorK",
)
STATUSES = COLUMNS[:5]


def parse(raw):
    return list(csv.DictReader(io.StringIO(raw.decode("utf-8"))))


def compressed(data):
    return gzip.compress(data, mtime=0)


def store(source, dest):
    """Copy only the complete audit and its input hashes into version control."""
    payload = (source / "survey.csv").read_bytes()
    report = json.loads((source / "report.json").read_bytes())
    if (
        report["schema"] != "aero-grid-survey/1"
        or report["resolution"] != 24
        or report["count"] != 12288
        or report["source"] != "all"
        or sha256(payload).hexdigest() != report["tableSHA256"]
        or len(parse(payload)) != report["count"]
    ):
        raise ValueError("Expected a complete grid survey")
    dest.mkdir(exist_ok=True, parents=True)
    (dest / "survey.csv.gz").write_bytes(compressed(payload))
    (dest / "report.json").write_bytes((source / "report.json").read_bytes())


def check(row, design):
    if (
        row["energy"] != design["energy"]
        or row["layout"] != design["layout"]
        or any(
            not math.isclose(float(row[k]), design[d], abs_tol=1e-9)
            for k, d in (("speedMS", "speed"), ("grossKg", "mass"), ("altM", "alt"))
        )
    ):
        raise ValueError("Survey design differs from catalog")
    ok = row["mesh"] == "ok"
    if ok:
        if (
            min(int(row[k]) for k in ("fluidCells", "solidCells", "solidNodes", "skinFaces")) <= 0
            or not float(row["solidQualityMin"]) > 0
            or not 0 <= float(row["volumeError"]) < 1e-7
            or any(len(bytes.fromhex(row[k])) != 32 for k in ("gridSHA256", "tetraSHA256"))
        ):
            raise ValueError("Invalid survey grid")
    elif row["mesh"] != "stopped" or not row["stop"]:
        raise ValueError("Missing survey grid state")
    if row["condition"] == "ok":
        if not (
            0.15 <= float(row["mach"]) <= 0.9
            and 1e6 <= float(row["reynolds"]) <= 3e7
            and 0.01 <= float(row["qPa"]) <= 1e5
            and row["prism"] in (("ready", "stopped") if ok else ("noGrid",))
        ):
            raise ValueError("Invalid cruise state")
    elif row["prism"] != "outside":
        raise ValueError("Grid incorrectly accepted outside the flow envelope")
    if row["prism"] == "ready" and not (
        int(row["prisms"]) == 16 * int(row["skinFaces"])
        and int(row["prisms"]) + int(row["fluidCells"]) == int(row["cells"])
        and min(float(row[k]) for k in ("minCoreJRatio", "minSweepJRatio")) > 0
    ):
        raise ValueError("Bad prism grid")
    if row["transient"] == "solved":
        if not (
            ok
            and row["energy"] == "battery"
            and row["battery"] == "ok"
            and 0 < float(row["packKg"]) < float(row["grossKg"])
            and int(row["series"]) * int(row["parallel"]) > 0
            and 0 <= float(row["maxImbalanceJ"]) <= 0.001 + 1e-7 * float(row["lossKwh"]) * 3.6e6
            and float(row["peakCellC"]) >= float(row["endCellC"])
            and int(row["steps"]) > 0
        ):
            raise ValueError("Bad transient record")
    elif not (
        row["transient"] in ("stopped", "noGrid", "noPack")
        and not row["peakCellC"]
        and not row["endCellC"]
    ):
        raise ValueError("Bad transient state")
    for state in ("mesh", "prism", "transient"):
        if row[state] == "stopped" and not row["stop"]:
            raise ValueError("Missing diagnostic")


def publish(lib, src, out, dist=None):
    payload = gzip.decompress((src / "survey.csv.gz").read_bytes())
    report = json.loads((src / "report.json").read_bytes())
    rows = parse(payload)
    items = lib.catalog(archived=True)
    designs = [(k, lib.design(k, archived=True)) for k in items]
    catalog_raw = json.dumps(
        designs, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode()
    wasm = Path(lib.__file__).resolve().parent / "volume"
    checks = (src / "time-checks.csv").read_bytes()
    solved = {r["id"]: r for r in rows if r["transient"] == "solved"}
    errors = parse(checks)
    if [r["id"] for r in errors] != list(solved):
        raise ValueError("Missing independent time comparison")
    for record in errors:
        row = solved[record["id"]]
        if not (
            all(
                float(row[k]) == float(record[k])
                for k in (
                    "series",
                    "parallel",
                    "sizingPeakC",
                    "targetC",
                    "peakCellC",
                    "peakTimeS",
                    "endCellC",
                    "steps",
                )
            )
            and float(row["maxImbalanceJ"]) == float(record["imbalanceJ"])
            and float(record["maxStepS"]) == 5
            and all(
                math.isfinite(float(record[k])) and float(record[k]) >= 0
                for k in ("cellErrorK", "solidErrorK")
            )
        ):
            raise ValueError("Independent time comparison differs from survey")
        for k in ("cellErrorK", "solidErrorK"):
            row[k] = record[k]
    if not (
        sha256(catalog_raw).hexdigest() == report["catalogSHA256"]
        and {
            k: sha256((wasm / (k + ".wasm")).read_bytes()).hexdigest() for k in ("kernel", "paired")
        }
        == report["sha256"]
        and sha256(payload).hexdigest() == report["tableSHA256"]
        and len(rows) == report["count"] == len(items)
        and report["schema"] == "aero-grid-survey/1"
        and report["source"] == "all"
        and report["scale"] == 8
        and report["resolution"] == 24
        and list(items) == [r["id"] for r in rows]
        and all(Counter(r[k] for r in rows) == report["states"][k] for k in STATUSES)
    ):
        raise ValueError("Grid survey catalog or report differs")
    values = []
    for i, row in enumerate(rows):
        if (
            int(row["index"]) != i
            or row["origin"] != items[row["id"]]["origin"]
            or row["coverage"] != lib.grade(items[row["id"]])
        ):
            raise ValueError("Survey order differs")
        check(row, designs[i][1])
        values.append(
            [
                row[k]
                if k in STATUSES
                else None
                if not row.get(k)
                else float(row[k])
                if k in ("mach", "reynolds")
                else float(f"{float(row[k]):.8g}")
                for k in COLUMNS
            ]
        )
    from .mode_web import validate_survey
    from .sensitivity_web import publish as publish_sensitivity
    from .sizing_web import publish as publish_sizing
    from .thermal_path_web import publish as publish_expansion

    with ZipFile(out / "survey.zip", "w") as a:
        elastic = validate_survey(lib, src, rows, a)
        box_modes = validate_survey(lib, src, (), a, boxes=True)
        sizing = publish_sizing(lib, src, solved, a)
        studies = publish_sensitivity(lib, src, solved, sizing, a, dist)
        publish_expansion(lib, src, out, dist, a, studies["margin"], solved)
        for name, raw in (
            ("survey.csv", payload),
            ("time-checks.csv", checks),
            ("report.json", (src / "report.json").read_bytes()),
        ):
            a.writestr(ZipInfo(name), raw, compress_type=ZIP_DEFLATED)
    return {
        "fields": COLUMNS,
        "rows": values,
        "states": report["states"],
        "sizing": sizing,
        "modes": elastic,
        "boxModes": box_modes,
        "jobs": {
            r["id"]: [r["gridSHA256"], r["tetraSHA256"]] for r in rows if r["prism"] == "ready"
        },
        **studies,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path)
    p.add_argument("--dest", type=Path, default=Path("examples/volume/prisms/survey"))
    a = p.parse_args()
    store(a.source, a.dest)
