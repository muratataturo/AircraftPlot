"""Compare both sides of the heat-limited count threshold using a separate BDF solve.

The published limiting peaks below occur at a segment boundary. Reassemble
the contact load, heat capacity and conduction independently for the last
rejection and the first acceptance. Report endpoint differences in K.
"""

import argparse
import math
from pathlib import Path

from .benchmark_margin import ORDER, T, lib, parse, read, sizing, table
from .verify_transient import assemble, reference


def compare(folder, record):
    key = record["id"]
    d = lib.design(key, archived=True)
    series = int(record["series"])
    parallel = int(record["parallel"])
    battery = sizing.mission.battery(d, arrangement=(series, parallel))
    if (
        int(record["resolution"]),
        float(record["film"]),
        float(record["maxStepS"]),
        float(record["contactScale"]),
    ) != ORDER[0]:
        raise ValueError(f"Unexpected governing condition in {key}")
    p = battery["pack"]
    ua = battery["thermal"]["cellUA"] * p["cells"] * ORDER[0][-1]
    bc = T.Boundary(contactW=ua)
    pair = sizing.paired.generate(d, 24, scale=8)
    thermal = read(folder / "mission/transient.json")
    if pair.report != thermal["job"] or (folder / "loads.tet").read_bytes() != pair.tetra:
        raise ValueError("Check thermoelastic grid")
    params = T.parameters(battery, bc)
    system = assemble(pair.tetra, params)
    ref = reference(system, params, battery["legs"])
    peak = float(ref[:, -1].max())
    value = float(record["peakCellC"])
    target = float(record["targetC"])
    t = float(record["peakTimeS"])
    end = sum(r["minutes"] * 60 for r in battery["legs"][: int(ref[:, -1].argmax())])
    if not math.isclose(end, t, abs_tol=1e-6) or abs(value - peak) > 1e-3:
        raise ValueError("The selected peak does not agree with BDF at a segment end")
    return {
        "id": key,
        "series": series,
        "parallel": parallel,
        "cells": series * parallel,
        "targetC": target,
        "peakTimeS": t,
        "peakCellC": value,
        "bdfEndPeakC": peak,
        "differenceK": value - peak,
        "passes": int(value <= target),
        "bdfEndPasses": int(peak <= target),
        "contactW": ua,
    }


def build(root, summary, output):
    checks = []
    for row in parse(summary.read_bytes()):
        if int(row["evaluations"]) < 2 or row["state"] != "ok":
            continue
        folder = root / row["id"]
        final = parse((folder / "counts.csv").read_bytes())[-2:]
        if [r["passes"] for r in final] != ["0", "1"]:
            raise ValueError("Need adjacent mass-ordered counts")
        for r in final:
            result = compare(folder, r)
            checks.append(result)
            print(
                result["id"],
                result["cells"],
                result["bdfEndPeakC"],
                result["differenceK"],
                flush=True,
            )
    table(output, checks)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("summary", type=Path)
    parser.add_argument("output", type=Path)
    build(**vars(parser.parse_args()))
