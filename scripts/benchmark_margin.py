"""Look for a discrete mass minimum across all 12 specified samples.

Start with reduced contact UA as a cheap rejection test, then run the other
samples on every surviving count. Nothing is inferred about monotonicity.
Retain each rejected count, its first failed sample and the full final history.
"""

import argparse
import math
from collections import defaultdict
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

from .benchmark_prisms import read, save
from .benchmark_sensitivity import T, lib, run_one, sizing, table
from .benchmark_sizing import SRC, parse, verify_history
from .sensitivity_web import samples
from .sizing_web import key_check

ORDER = sizing.ORDER
BUFFER = 1


def options(d):
    result = lib.engineering.run(d, modules=["mission", "battery"])
    return result["battery"]["candidates"]


def reusable(rows, key, d, m, meshes, limit):
    """Reuse only a complete passing sensitivity sweep for this exact pack and grid."""
    pack = m["pack"]
    if not rows or any(
        r["id"] != key
        or int(r["series"]) != pack["series"]
        or int(r["parallel"]) != pack["parallel"]
        or float(r["peakCellC"]) > limit
        for r in rows
    ):
        return {}
    topologies = {}
    for n in sorted({a[0] for a in ORDER}):
        meshes[n] = sizing.paired.generate(d, n, scale=8)
        g = meshes[n].report
        topologies[n] = (g["tetraSHA256"], g["solidCells"], g["volumeDifferencePct"])
    samples(rows, d, pack, lib.engineering, topologies, limit + BUFFER)
    cache = {}
    for r in rows:
        sample = tuple(float(r[k]) for k in ("resolution", "film", "maxStepS", "contactScale"))
        cache[sample] = {
            k: (v if k == "tetraSHA256" else int(v) if k in ("elements", "steps") else float(v))
            for k, v in r.items()
            if k not in ("id", "series", "parallel", "targetC")
        }
        cache[sample].update(
            zip(
                ("resolution", "film", "maxStepS", "contactScale"),
                ORDER[ORDER.index(sample)],
                strict=True,
            )
        )
    return cache


def screen(key, d, counts, limit, targets, baseline=()):
    meshes = {}
    for j, (total, s, p) in enumerate(counts):
        m = sizing.mission.battery(d, arrangement=(s, p))
        if m["state"] != "ok" or m["pack"]["cells"] != total:
            raise ValueError("Invalid feasible pair")
        if m["pack"]["kg"] >= d["mass"]:
            break
        cache = reusable(baseline, key, d, m, meshes, limit) if j == 0 else {}
        accepted = True
        trials = []
        for sample in ORDER:
            n = sample[0]
            if n not in meshes:
                meshes[n] = sizing.paired.generate(d, n, scale=8)
            row = cache.get(sample) or run_one(meshes[n], key, m, sample)
            trials.append({"id": key, "series": s, "parallel": p, "targetC": limit, **row})
            if not math.isfinite(row["peakCellC"]):
                raise ValueError("Non-finite temperature")
            if row["peakCellC"] > limit:
                accepted = False
                break
        peak = max(trials, key=lambda a: a["peakCellC"])
        record = {
            "id": key,
            "series": s,
            "parallel": p,
            "cells": total,
            "kg": m["pack"]["kg"],
            "endSoc": m["pack"]["endSoc"],
            "lossKwh": m["pack"]["lossKwh"],
            "evaluated": len(trials),
            "passes": int(accepted),
            **{
                k: peak[k]
                for k in (
                    "resolution",
                    "film",
                    "maxStepS",
                    "contactScale",
                    "peakCellC",
                    "peakTimeS",
                    "targetC",
                )
            },
        }
        targets.append(record)
        if j % 100 == 0 or accepted:
            print(key, j + 1, total, peak["peakCellC"], accepted, flush=True)
        if accepted:
            return trials, m, meshes[24]
    return [], None, None


def run(key, parent, limit, baseline=()):
    f = parent / key
    d = lib.design(key, archived=True)
    counts = sizing.totals(options(d))
    if not f.exists():
        log = []
        trials, m, pair = screen(key, d, counts, limit, log, baseline)
        with TemporaryDirectory(dir=parent) as temp:
            out = Path(temp) / "result"
            out.mkdir()
            table(out / "counts.csv", log)
            if m is not None:
                table(out / "samples.csv", trials)
                bc = T.Boundary(contactW=m["thermal"]["cellUA"] * m["pack"]["cells"] * 0.5)
                history = T.on_pair(pair, key, m, bc)
                if history.summary["peakCellC"] != trials[0]["peakCellC"]:
                    raise ValueError("Could not repeat weak contact case")
                T.save(out / "mission", pair, history)
                save(out / "battery.json", m)
                (out / "loads.tet").write_bytes(pair.tetra)
                (out / "loads.stl").write_bytes(pair.grid.stl)
            out.rename(f)
    return audit(key, d, f, limit)


def audit(key, d, f, limit):
    raw = (f / "counts.csv").read_bytes()
    log = parse(raw)
    all_counts = sorted(
        {
            (p * r["series"], r["series"], p)
            for r in options(d)
            for p in range(r["minParallel"], r["maxParallel"] + 1)
        }
    )
    distinct = {}
    for n, s, p in all_counts:
        distinct.setdefault(n, (s, p))
    final = log[-1]
    found = int(final["passes"]) == 1
    for i, (a, (n, (s, p))) in enumerate(zip(log, distinct.items())):
        if not (
            tuple(int(a[k]) for k in ("cells", "series", "parallel")) == (n, s, p)
            and a["id"] == key
            and 0 < int(a["evaluated"]) <= len(ORDER)
            and float(a["targetC"]) == limit
            and math.isfinite(float(a["peakCellC"]))
            and (float(a["peakCellC"]) <= limit)
            == (int(a["passes"]) == 1)
            == (i + 1 == len(log) and found)
        ):
            raise ValueError("Check mass order and constraints for " + key)
    if len(log) > len(distinct) or (not found and len(log) != len(distinct)):
        raise ValueError("Incomplete search " + key)
    row = {
        "id": key,
        "evaluations": len(log),
        "available": len(distinct),
        "solves": sum(int(a["evaluated"]) for a in log),
        "targetC": limit,
        "state": "ok" if found else "infeasible",
        **{
            k: final[k] if found else ""
            for k in ("series", "parallel", "kg", "peakCellC", "endSoc", "lossKwh")
        },
        "firstPeakC": log[0]["peakCellC"],
        "countsSHA256": sha256(raw).hexdigest(),
        "cellErrorK": "",
        "solidErrorK": "",
    }
    if found:
        rows = parse((f / "samples.csv").read_bytes())
        for r, sample in zip(rows, ORDER, strict=True):
            if (
                tuple(float(r[k]) for k in ("resolution", "film", "maxStepS", "contactScale"))
                != sample
                or not float(r["peakCellC"]) <= limit
                or any(r[k] != final[k] for k in ("series", "parallel", "id"))
            ):
                raise ValueError("Final sample discrepancy")
        if max(float(r["peakCellC"]) for r in rows) != float(final["peakCellC"]):
            raise ValueError("Peak mismatch")
        data = read(f / "battery.json")
        pair = sizing.paired.generate(d, 24, scale=8)
        summary = read(f / "mission/transient.json")
        if (
            data
            != sizing.mission.battery(d, arrangement=(int(final["series"]), int(final["parallel"])))
            or summary["job"] != pair.report
            or (f / "loads.tet").read_bytes() != pair.tetra
            or summary["peakCellC"] != float(rows[0]["peakCellC"])
            or summary["parameters"]["contactW"] != float(rows[0]["contactW"])
        ):
            raise ValueError("Mission discrepancy")
        err = verify_history(pair.tetra, data, summary, f / "mission")
        row.update({k: err[k] for k in ("cellErrorK", "solidErrorK")})
    print(key, row["state"], row["evaluations"], row["peakCellC"], flush=True)
    return row


def store(dest, selected):
    """Export only the named public logs, leaving large VTK histories in the archive."""
    logs = {}
    for item in selected:
        key = key_check(item["id"])
        f = dest / key
        log = (f / "counts.csv").read_bytes()
        if sha256(log).hexdigest() != item["countsSHA256"]:
            raise ValueError("Margin history changed")
        logs[key + "-counts.csv"] = log
        if item["state"] == "ok":
            logs[key + "-samples.csv"] = (f / "samples.csv").read_bytes()
    (SRC / "margin").mkdir(exist_ok=True)
    for name, data in logs.items():
        (SRC / "margin" / name).write_bytes(data)
    (SRC / "margin.csv").write_bytes((dest / "margin.csv").read_bytes())


def build(dest, all_packs=False, baseline=None, publish=False):
    if publish and not all_packs:
        raise ValueError("Use --all to publish the margin results")
    records = defaultdict(list)
    if baseline:
        for row in parse(baseline.read_bytes()):
            records[row["id"]].append(row)
    dest.mkdir(exist_ok=True, parents=True)
    source = parse((SRC / "time-checks.csv").read_bytes())
    results = []
    for r in source:
        limit = float(r["targetC"]) - BUFFER
        if all_packs or float(r["peakCellC"]) > float(r["targetC"]):
            results.append(run(r["id"], dest, limit, records[r["id"]]))
    table(dest / ("margin.csv" if all_packs else "subset.csv"), results)
    if publish:
        store(dest, results)
    print(len(results), "packs", sum(r["solves"] for r in results), "samples", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dest", type=Path)
    parser.add_argument("--all", action="store_true", dest="all_packs")
    parser.add_argument("--baseline", type=Path, help="Reuse matched baseline sensitivity.csv")
    parser.add_argument("--publish", action="store_true", help="Copy all logs into examples")
    build(**vars(parser.parse_args()))
