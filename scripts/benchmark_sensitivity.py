"""Perturb the transient thermal model for the sized and re-sized packs.

Apply three external film coefficients on each of three regenerated solids.
Change contact UA or halve the time step separately on the baseline solid.
These are sensitivity samples. They cannot bound unsampled cases.
"""

import argparse
import math
from pathlib import Path

from .benchmark_sizing import SRC, lib, sizing
from .benchmark_transient import table
from .sensitivity_web import SAMPLES
from .survey_web import parse

T = sizing.transient
BASE = (24, 25, 5, 1)


def run_one(pair, key, battery, sample, **placement):
    n, film, dt, ratio = sample
    p = battery["pack"]
    ua = battery["thermal"]["cellUA"] * p["cells"] * ratio
    bc = T.Boundary(film=film, dt=dt, contactW=ua, **placement)
    sol = T.on_pair(pair, key, battery, bc)
    out = sol.summary
    if (
        out["elements"] != pair.report["solidCells"]
        or pair.report["resolution"] != n
        or out["maxImbalanceJ"] > 0.001 + 1e-7 * p["lossKwh"] * 3.6e6
    ):
        raise ValueError("Check grid or energy accounting")
    return {
        "resolution": n,
        "film": film,
        "maxStepS": dt,
        "contactScale": ratio,
        "contactW": ua,
        "tetraSHA256": pair.report["tetraSHA256"],
        "volumeDifferencePct": pair.report["volumeDifferencePct"],
        "elements": out["elements"],
        "steps": out["steps"],
        "peakCellC": out["peakCellC"],
        "peakTimeS": out["peakTimeS"],
        "peakSolidC": out["peakSolidC"],
        "endCellC": sol.trace[-1]["cellC"],
        "imbalanceJ": out["maxImbalanceJ"],
    }


def experiment(key, battery, meshes):
    for sample in SAMPLES:
        n = sample[0]
        if n not in meshes:
            meshes[n] = sizing.paired.generate(lib.design(key, archived=True), n, scale=8)
        yield run_one(meshes[n], key, battery, sample)


def build(dest, selected=None):
    dest.mkdir(exist_ok=True, parents=True)
    entries = parse((selected if selected else SRC / "time-checks.csv").read_bytes())
    cases = []
    for item in entries:
        key = item["id"]
        local = dest / (key + ".csv")
        if not local.exists():
            d = lib.design(key, archived=True)
            s, p = int(item["series"]), int(item["parallel"])
            m = sizing.mission.battery(d, arrangement=(s, p))
            measurements = []
            for r in experiment(key, m, {}):
                data = {
                    "id": key,
                    "series": s,
                    "parallel": p,
                    "targetC": float(item["targetC"]),
                    **r,
                }
                measurements.append(data)
                print(
                    key,
                    r["resolution"],
                    r["film"],
                    r["maxStepS"],
                    r["contactScale"],
                    round(r["peakCellC"], 5),
                    flush=True,
                )
            table(local, measurements)
        rows = parse(local.read_bytes())
        for r, sample in zip(rows, SAMPLES, strict=True):
            if (
                any(r[k] != item[k] for k in ("id", "series", "parallel"))
                or float(r["targetC"]) != float(item["targetC"])
                or not math.isfinite(float(r["peakCellC"]))
                or (sample == BASE and float(r["peakCellC"]) != float(item["peakCellC"]))
                or tuple(float(r[k]) for k in ("resolution", "film", "maxStepS", "contactScale"))
                != sample
            ):
                raise ValueError("Review cached sample " + key)
        cases.extend(rows)
    table(dest / "sensitivity.csv", cases)
    print(len(entries), "packs", len(cases), "samples")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dest", type=Path)
    parser.add_argument("--selected", type=Path, help="Use the generated sizing.csv")
    args = parser.parse_args()
    build(args.dest, args.selected)
