"""Public comparisons for design choices under specific thermal assumptions."""

import json
import math
from collections import defaultdict
from hashlib import sha256
from importlib import import_module
from pathlib import Path

from .sizing_web import key_check, ordered, rows, write

pkg = "iaea" if (Path(__file__).resolve().parents[1] / "iaea").exists() else "aircraftplot"
SAMPLES = import_module(pkg + ".creative.volume.hybrid.thermal_samples").SAMPLES


def samples(records, design, pack, eng, grids, target):
    """Check identities, the twelve requested scenarios and the recorded thermal result."""
    config = eng.run(design, modules=["battery"])["settings"]
    per = config["cellUA"]
    series = int(pack["series"])
    parallel = int(pack["parallel"])
    count = series * parallel
    kg = (1 + config["overheadPct"] / 100) * config["cellGrams"] * count / 1000
    if not math.isclose(kg, float(pack.get("kg", pack.get("packKg"))), rel_tol=1e-10):
        raise ValueError("Inconsistent installed mass")
    values = {}
    for row in records:
        sample = tuple(float(row[k]) for k in ("resolution", "film", "maxStepS", "contactScale"))
        n, _, _, factor = sample
        grid = (row["tetraSHA256"], int(row["elements"]), float(row["volumeDifferencePct"]))
        if not (
            grid == grids.setdefault(n, grid)
            and len(bytes.fromhex(grid[0])) == 32
            and grid[1] > 0
            and math.isfinite(grid[2])
            and sample in SAMPLES
            and sample not in values
            and series == int(row["series"])
            and parallel == int(row["parallel"])
            and math.isclose(count * per * factor, float(row["contactW"]), rel_tol=1e-11)
            and target == float(row["targetC"])
            and int(row["steps"]) > 0
            and float(row["peakTimeS"]) >= 0
            and 0 <= float(row["imbalanceJ"]) <= 0.001 + 1e-7 * float(pack["lossKwh"]) * 3.6e6
            and math.isfinite(float(row["peakSolidC"]))
            and config["initialC"] <= float(row["peakCellC"]) < 1e4
            and float(row["endCellC"]) <= float(row["peakCellC"])
        ):
            raise ValueError("Thermal sample differs for " + row["id"])
        values[sample] = float(row["peakCellC"])
    if len(values) != len(SAMPLES):
        raise ValueError("Incomplete thermal sweep")
    peaks = [values[s] for s in SAMPLES]
    return {
        "series": series,
        "parallel": parallel,
        "kg": kg,
        "peaks": peaks,
        "targetC": target,
        "worstC": max(peaks),
        "exceed": sum(p > target for p in peaks),
    }


def grouped(src, name, keys, archive):
    raw = (src / name).read_bytes()
    write(archive, name, raw)
    cases = defaultdict(list)
    for r in rows(raw):
        cases[r["id"]].append(r)
    if list(cases) != list(keys):
        raise ValueError("Unmatched study order " + name)
    return cases


def margin_studies(src, archive, lib, eng, solved, topologies):
    summary = (src / "margin.csv").read_bytes()
    write(archive, "margin.csv", summary)
    options = rows(summary)
    boundary = defaultdict(list)
    if (src / "thresholds.csv").exists():
        raw = (src / "thresholds.csv").read_bytes()
        write(archive, "thresholds.csv", raw)
        for check in rows(raw):
            boundary[check["id"]].append(check)
    output = {}
    if [r["id"] for r in options] != list(solved):
        raise ValueError("Expected a margin search for every solved mission")
    for result in options:
        key = key_check(result["id"])
        design = lib.design(key, archived=True)
        file = "margin/" + key + "-counts.csv"
        data = (src / file).read_bytes()
        write(archive, file, data)
        log = rows(data)
        upper = float(solved[key]["targetC"]) - 1
        found = result["state"] == "ok"
        if (
            key in output
            or sha256(data).hexdigest() != result["countsSHA256"]
            or not log
            or upper != float(result["targetC"])
            or result["state"] not in ("ok", "infeasible")
            or len(log) != int(result["evaluations"])
            or len(log) > int(result["available"])
            or (not found and len(log) != int(result["available"]))
            or sum(int(v["evaluated"]) for v in log) != int(result["solves"])
        ):
            raise ValueError("Missing temperature margin history")
        expected = ordered(eng, design, int(log[-1]["cells"]) if found else 10**10)
        for r, counts in zip(log, expected, strict=True):
            if not (
                r["id"] == key
                and tuple(int(r[k]) for k in ("cells", "series", "parallel")) == counts
                and 0 < int(r["evaluated"]) <= len(SAMPLES)
                and float(r["targetC"]) == upper
                and math.isfinite(float(r["peakCellC"]))
                and (float(r["peakCellC"]) <= upper)
                == (int(r["passes"]) == 1)
                == (r is log[-1] and found)
            ):
                raise ValueError("Counts do not match the margin search")
        case = {"state": result["state"], "evaluations": len(log), "solves": int(result["solves"])}
        if found:
            if (
                not 0 <= float(result["cellErrorK"]) < 0.001
                or not 0 <= float(result["solidErrorK"]) < 0.02
                or int(log[-1]["evaluated"]) != len(SAMPLES)
                or any(
                    result[k] != log[-1][k]
                    for k in ("kg", "series", "parallel", "peakCellC", "lossKwh", "endSoc")
                )
            ):
                raise ValueError("Invalid margin choice")
            file = "margin/" + key + "-samples.csv"
            raw = (src / file).read_bytes()
            write(archive, file, raw)
            records = rows(raw)
            detail = samples(records, design, result, eng, topologies[key], upper)
            if (
                detail["worstC"] != float(result["peakCellC"])
                or detail["exceed"]
                or any(v["id"] != key for v in records)
            ):
                raise ValueError("Check maximum and case identity")
            case.update(detail)
            if len(log) > 1:
                points = boundary.pop(key, [])
                verified = []
                for record, check in zip(log[-2:], points, strict=True):
                    if (
                        any(
                            check[k] != record[k]
                            for k in (
                                "id",
                                "cells",
                                "series",
                                "parallel",
                                "targetC",
                                "passes",
                                "peakCellC",
                            )
                        )
                        or check["passes"] != check["bdfEndPasses"]
                        or abs(float(check["peakCellC"]) - float(check["bdfEndPeakC"])) > 1e-3
                        or not math.isfinite(float(check["bdfEndPeakC"]))
                        or (float(check["bdfEndPeakC"]) <= upper) != (check["passes"] == "1")
                    ):
                        raise ValueError("Independent integration did not confirm the threshold")
                    verified.append(
                        {
                            "cells": int(check["cells"]),
                            "peak": float(check["peakCellC"]),
                            "bdf": float(check["bdfEndPeakC"]),
                        }
                    )
                case.update(threshold=verified)
        output[key] = case
    if boundary:
        raise ValueError("Unexpected threshold records")
    return output


def publish(lib, src, solved, selected, archive, dist):
    eng = import_module(lib.__name__ + ".engineering")
    sized = grouped(src, "sizing-sensitivity.csv", selected, archive)
    meshes = {
        k: {24: (r["tetraSHA256"], int(r["solidCells"]), float(r["volumeDifferencePct"]))}
        for k, r in solved.items()
    }
    standard = {}
    by_key = {v["id"]: v for v in rows((src / "sizing.csv").read_bytes())}
    for key, trial in sized.items():
        item = by_key[key]
        measured = samples(trial, lib.design(key, archived=True), item, eng, meshes[key], float(item["targetC"]))
        if measured["peaks"][0] != float(item["peakCellC"]):
            raise ValueError("Different baseline peak")
        standard[key] = {**measured, "evaluations": int(item["evaluations"])}
        selected[key].update({k: measured[k] for k in ("worstC", "exceed")})
    base = {}
    if (src / "sensitivity.csv").is_file():
        full = grouped(src, "sensitivity.csv", solved, archive)
        for key, trial in full.items():
            item = solved[key]
            base[key] = samples(
                trial, lib.design(key, archived=True), item, eng, meshes[key], float(item["targetC"])
            )
            if base[key]["peaks"][0] != float(item["peakCellC"]):
                raise ValueError("Different catalog peak")
    margin = {}
    if (src / "margin.csv").is_file():
        margin = margin_studies(src, archive, lib, eng, solved, meshes)
        for key, result in margin.items():
            original = base[key]
            if result["state"] == "ok":
                if result["kg"] + 1e-8 < original["kg"]:
                    raise ValueError("Below minimum electrical pack mass")
                if (result["series"], result["parallel"]) == (
                    original["series"],
                    original["parallel"],
                ) and result["peaks"] != original["peaks"]:
                    raise ValueError("Shared thermal results disagree")
                if original["worstC"] <= result["targetC"] and not math.isclose(
                    original["kg"], result["kg"], abs_tol=1e-8
                ):
                    raise ValueError("A lighter feasible baseline exists")
            elif original["worstC"] <= float(solved[key]["targetC"]) - 1:
                raise ValueError("A feasible solution was missed")
    if dist:
        catalog = lib.catalog(archived=True)
        labels = {
            key: [catalog[key].get("ja") or catalog[key]["name"], catalog[key]["name"]]
            for key in solved
        }
        content = {
            "samples": SAMPLES,
            "labels": labels,
            "baseline": base,
            "sized": standard,
            "margin": margin,
        }
        (dist / "thermal-sensitivity.json").write_text(
            json.dumps(content, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf-8"
        )
    return {"baseline": base, "margin": margin}
