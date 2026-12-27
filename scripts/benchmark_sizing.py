"""Re-size every catalog pack whose 3D temperature exceeds the screening target."""

import argparse
import csv
import gzip
import importlib
import math
from hashlib import sha256
from pathlib import Path

from .benchmark_prisms import BASE, DATA, PACKAGE, V, read, save
from .benchmark_transient import table
from .survey_web import parse
from .verify_transient import verify_history

sizing = importlib.import_module(V.__name__ + ".hybrid.sizing")
lib = importlib.import_module(PACKAGE + ".creative")
SRC = DATA / BASE / "survey"


def evaluate(folder, row):
    key = row["id"]
    d = lib.design(key, archived=True)
    pair = sizing.paired.generate(d, 24, scale=8)
    if pair.report["tetraSHA256"] != row["tetraSHA256"]:
        raise ValueError("Different catalog or grid")
    dest = folder / key
    if not dest.exists():
        n = 0

        def progress(r):
            nonlocal n
            n += 1
            if n == 1 or n % 25 == 0:
                print(key, n, r["cells"], r["peakCellC"], flush=True)

        selection = sizing.select(pair, key, d, progress=progress)
        sizing.save(dest, pair, selection)
    result = read(dest / "selection.json")
    target = float(row["targetC"])
    first = result["initial"]
    if (
        first["peakCellC"] != float(row["peakCellC"])
        or result["state"] != "ok"
        or target != result["limitC"]
    ):
        raise ValueError("Review incomplete or changed result " + key)
    selected = result["selected"]
    data = read(dest / "battery.json")
    summary = read(dest / "mission/transient.json")
    if not (
        data == sizing.mission.battery(d, arrangement=(selected["series"], selected["parallel"]))
        and summary["job"] == pair.report
        and summary["peakCellC"] == selected["peakCellC"] <= target
        and (dest / "loads.tet").read_bytes() == pair.tetra
    ):
        raise ValueError("Inconsistent selected configuration")
    with (dest / "evaluations.csv").open(encoding="utf-8", newline="") as f:
        log = list(csv.DictReader(f))
    trials = lib.engineering.run(d, modules=["battery"])["battery"]["candidates"]
    # Independent enumeration including every feasible factorization.
    eligible = {
        (s["series"] * n, s["series"], n)
        for s in trials
        for n in range(s["minParallel"], s["maxParallel"] + 1)
        if s["series"] * n <= selected["cells"]
    }
    ordered = {}
    for count, s, n in sorted(eligible):
        ordered.setdefault(count, (s, n))
    if len(log) != result["evaluations"] or not len(log) > 1:
        raise ValueError("Missing integer search history")
    for r, (cells, combination) in zip(log, ordered.items(), strict=True):
        if (
            int(r["cells"]) != cells
            or (int(r["series"]), int(r["parallel"])) != combination
            or not math.isfinite(float(r["peakCellC"]))
            or (float(r["peakCellC"]) <= target) != (r is log[-1])
        ):
            raise ValueError("The count ordering or constraint test is inconsistent")
    checks = verify_history(pair.tetra, data, summary, dest / "mission")
    row = {
        "id": key,
        "initialS": first["series"],
        "initialP": first["parallel"],
        "initialKg": first["kg"],
        "initialPeakC": first["peakCellC"],
        "targetC": target,
        "evaluations": len(log),
        "previousCells": int(log[-2]["cells"]),
        "previousPeakC": float(log[-2]["peakCellC"]),
        **selected,
        "cellErrorK": checks["cellErrorK"],
        "solidErrorK": checks["solidErrorK"],
        "tableSHA256": sha256((dest / "evaluations.csv").read_bytes()).hexdigest(),
    }
    print(
        key, "accepted", selected["cells"], selected["peakCellC"], checks["cellErrorK"], flush=True
    )
    save(dest / "comparison.json", row)
    return row


def build(dest):
    dest.mkdir(exist_ok=True, parents=True)
    rows = parse(gzip.decompress((SRC / "survey.csv.gz").read_bytes()))
    chosen = [
        r
        for r in rows
        if r["transient"] == "solved" and float(r["peakCellC"]) > float(r["targetC"])
    ]
    cases = [evaluate(dest, r) for r in chosen]
    table(dest / "sizing.csv", cases)
    print(len(cases), "designs", sum(r["evaluations"] for r in cases), "transient solves")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dest", type=Path)
    build(parser.parse_args().dest)
