"""Validate measurements of the input schedule separately from model outputs."""

import csv
import json
import math
from hashlib import sha256
from importlib import import_module
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def records(path):
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def publish(lib, source, out, dist):
    e = import_module(lib.__name__ + ".engineering")
    x = import_module(e.__name__ + ".x57")
    electrical = import_module(e.__name__ + ".battery")
    raw = (source / "report.json").read_bytes()
    data = json.loads(raw)
    scenarios = data["scenarios"]
    inputs = data["files"]
    if (
        data["schema"] != "aero-x57-sfp/1"
        or [s["id"] for s in scenarios]
        != ["reference", "soc05", "soc10", "soc15", "soc20", "loss20"]
        or set(inputs)
        != {"comparison.csv", "segments.csv", "history.csv", "losses.csv", "study.json"}
        or json.loads((source / "study.json").read_bytes()) != x.scenario()
        or (data["series"], data["parallel"], data["packs"]) != (x.SERIES, x.PARALLEL, x.PACKS)
        or data["article"] != x.PAPER
        or data["supplement"] != x.SUPPLEMENT
    ):
        raise ValueError("Unexpected X-57 study")
    segments = records(source / "segments.csv")
    for row, (name, seconds, watts) in zip(segments, x.LOAD, strict=True):
        if not (
            row["segment"] == name
            and int(row["seconds"]) == seconds
            and float(row["referenceWPerCell"]) == watts
            and float(row["terminalKw"]) == watts * x.CELLS / 1000
            and math.isclose(float(row["energyKwh"]), seconds * watts * x.CELLS / 3.6e6)
        ):
            raise ValueError("X-57 duty cycle differs")
    history = records(source / "history.csv")
    if len(history) != len(scenarios) * 681:
        raise ValueError("Thermal sample count mismatch")
    settings = {}
    for item, comparison in zip(scenarios, records(source / "comparison.csv"), strict=True):
        config = item["study"]
        info = item["result"]
        fixed = info["selection"] == "fixed"
        name = item["id"]
        if (
            not all(str(v) == comparison[k] for k, v in info.items())
            or info["id"] != name
            or config
            != x.scenario(info["reservePct"], objective="mass" if fixed else info["selection"])
        ):
            raise ValueError("Inconsistent X-57 study configuration")
        analysis = e.run(lib.design("x57"), config, modules=["battery", "mission"])
        duty = analysis["mission"]
        solved = analysis["battery"]
        if fixed:
            pack = electrical.pack_trial(
                duty["legs"], analysis["settings"], x.SERIES, x.PACKS * x.PARALLEL, True
            )
        else:
            pack = solved["best"]
        if not (
            all(math.isclose(duty[k], v, abs_tol=1e-9) for k, v in data["fromSegments"].items())
            and all(
                math.isclose(pack[k], info[k], abs_tol=1e-8)
                for k in (
                    "series",
                    "parallel",
                    "lossKwh",
                    "cells",
                    "endSoc",
                    "peakC",
                    "minBusV",
                    "nominalKwh",
                    "kg",
                )
            )
            and (fixed or solved["feasible"] == info["feasible"])
            and info["cellErrorK"] < 0.001
            and info["solidErrorK"] < 0.02
        ):
            raise ValueError("Unexpected pack result")
        seq = [r for r in history if r["id"] == name]
        if not (
            len(seq) == 1 + info["steps"]
            and all(
                float(r["seconds"]) == 5 * i
                and abs(
                    float(r["generatedJ"])
                    - float(r["rejectedJ"])
                    - float(r["cellStoredJ"])
                    - float(r["bodyStoredJ"])
                )
                < 0.001
                for i, r in enumerate(seq)
            )
            and max(float(r["cellC"]) for r in seq) == info["peakCellC"]
            and math.isclose(float(seq[-1]["generatedJ"]) / 3.6e6, pack["lossKwh"])
        ):
            raise ValueError("X-57 temperature or energy inconsistency")
        item["temperatures"] = [round(float(r["cellC"]), 5) for r in seq]
        del item["pack"]
        settings[name] = item.pop("study")
    data["schedule"] = [{"name": n, "seconds": t, "kw": w * x.CELLS / 1000} for n, t, w in x.LOAD]
    (dist / "x57.json").write_text(
        json.dumps(data, allow_nan=False, separators=(",", ":")), encoding="utf-8"
    )
    with ZipFile(out / "x57.zip", "w") as z:
        z.writestr(ZipInfo("report.json"), raw, compress_type=ZIP_DEFLATED)
        for name, digest in inputs.items():
            field = (source / name).read_bytes()
            if sha256(field).hexdigest() != digest:
                raise ValueError(f"X-57 digest mismatch {name}")
            z.writestr(ZipInfo(name), field, compress_type=ZIP_DEFLATED)
        if (source / "README.md").is_file():
            z.writestr(
                ZipInfo("README.md"),
                (source / "README.md").read_bytes(),
                compress_type=ZIP_DEFLATED,
            )
    return settings
