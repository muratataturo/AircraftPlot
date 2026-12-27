"""Validate and publish the incidence search, including all rejected points."""

import csv
import gzip
import json
import math
import re
import shutil
import struct
from hashlib import sha256
from importlib import import_module
from io import StringIO
from zipfile import ZipFile

from .volume_web import encode


def digest(data):
    return sha256(data).hexdigest()


def field(raw, data, point):
    n, f = data["nodes"], data["faces"]
    if (
        min(n, f) <= 0
        or f > 500000
        or n > 500000
        or len(raw) != 28 * n + 16 * f
        or len(raw) != data["bytes"]
        or digest(raw) != data["sha256"]
    ):
        raise ValueError("Mismatched airframe data")
    tri = struct.iter_unpack("<III", raw[28 * n : 28 * n + 12 * f])
    linked = set()
    for face in tri:
        if max(face) >= n or len(set(face)) != 3:
            raise ValueError("Invalid airframe connectivity")
        linked.update(face)
    if len(linked) != n:
        raise ValueError("Unused airframe node")
    peak = 0
    for x, y, z, u, v, w, c in struct.iter_unpack("<7f", raw[: 28 * n]):
        if not all(map(math.isfinite, (x, y, z, u, v, w, c))):
            raise ValueError("Invalid wall state")
        peak = max(peak, math.hypot(u, v, w) * 1e3)
    stress = [s for (s,) in struct.iter_unpack("<f", raw[28 * n + 12 * f :])]
    if (
        not all(math.isfinite(s) and s >= 0 for s in stress)
        or not math.isclose(max(stress), point["skinMisesMPa"], rel_tol=2e-6, abs_tol=1e-8)
        or peak > point["maxDispMm"] * 1.000001
    ):
        raise ValueError("Wall field inconsistent with the selected solution")


def compare(item, row):
    for k, value in item.items():
        v = row[k]
        if (value is None and v != "") or (isinstance(value, str) and v != value):
            raise ValueError("Inconsistent case data")
        if (
            value is not None
            and not isinstance(value, str)
            and not (math.isfinite(value) and float(v) == value)
        ):
            raise ValueError("Comparison table differs from solver trace")


def validate(case, incidence, trials, audits):
    key = case["key"]
    report = case["search"]
    target = report["target"]
    s = case["structure"]
    flow = case["flow"]
    mass = s["inertiaKg"]
    q = 0.7 * flow["static_pa"] * flow["mach"] ** 2
    scale = q * target["areaM2"]
    weight = mass * 9.80665
    link = case["archive"]
    if not (
        re.fullmatch(r"[a-z0-9][a-z0-9-]{1,48}", key)
        and link["file"] == "balance-" + key + ".zip"
        and re.fullmatch("[a-f0-9]{64}", link["sha256"])
        and link["bytes"] > 0
        and report["schema"] == "aero-matched-equilibrium/1"
        and s == target["structure"]
        and flow == target["flow"]
        and s["support"] == "inertia"
        and mass == target["massKg"]
        and s["payloadKg"] >= 0
        and mass > s["payloadKg"]
        and weight == target["weightN"]
        and scale > 0
        and q == target["dynamicPa"]
        and target["targetCL"] == weight / scale
        and case["interval"] == [target["lower"], target["upper"]]
        and -15 <= target["lower"] < target["upper"] <= 15
        and 1e-5 <= target["relativeTolerance"] <= 0.05
        and 2 <= target["maxTrials"] <= 16
        and len(trials) == len(report["points"]) == len(audits) > 0
    ):
        raise ValueError("Unexpected matched-lift setup")
    if case["resolution"]:
        mesh = case["mesh"]
        if not (
            mesh["resolution"] == case["resolution"]
            and mesh["domainScale"] == 8
            and all(
                mesh[k] == target[k] for k in ("gridSHA256", "tetraSHA256", "areaM2", "lengthM")
            )
            and all(mesh[k] == case[k] for k in ("fluidCells", "solidCells"))
        ):
            raise ValueError("Inconsistent automatic mesh")
    elif case["mesh"] is not None:
        raise ValueError("Fitted case cannot use automatic mesh metadata")
    pairs = []

    def propose():
        return incidence.next_trial(
            target["lower"],
            target["upper"],
            target["relativeTolerance"],
            target["maxTrials"],
            pairs,
        )

    for i, r in enumerate(report["points"]):
        state, angle = propose()
        if not (
            state == "sample"
            and r["index"] == i
            and r["angle"] == angle
            and math.isclose(r["inertialMassKg"], mass, rel_tol=1e-8)
            and math.isclose(r["coreMassKg"] + r["payloadKg"] + r["skinMassKg"], mass, rel_tol=1e-8)
            and r["payloadKg"] == s["payloadKg"]
            and r["liftN"] == r["cl"] * scale
            and r["deltaN"] == r["liftN"] - weight
            and r["relative"] == r["deltaN"] / weight
            and r["updates"] >= 1
            and r["gapMm"] <= 0.05
            and r["relativeL2"] <= 1e-4
            and r["minJ"] > 0
            and r["minFluidJ"] >= 0.2
            and r["forceError"] <= 1e-9
            and r["transmissionError"] <= 2e-9
        ):
            raise ValueError("Invalid equilibrium or trial order")
        pairs.append([angle, r["relative"]])
        compare(
            {
                "case": key,
                "resolution": case["resolution"],
                "weightN": weight,
                "targetCL": target["targetCL"],
                "areaM2": target["areaM2"],
                "mach": flow["mach"],
                "sideslip": flow["sideslip"],
                "staticPa": flow["static_pa"],
                "cells": case["fluidCells"],
                "tetrahedra": case["solidCells"],
                "selected": int(i == report["selected"]),
                "state": report["state"],
                **r,
            },
            trials[i],
        )
        compare({"case": key, "index": i, "angle": angle}, audits[i])
    state, _ = propose()
    if (
        state == "sample"
        or state != report["state"]
        or report["next"] is not None
        or report["selected"] != (len(pairs) - 1 if state == "matched" else None)
        or ("field" in case) != (state == "matched")
        or any(max(abs(float(r[k])) for r in audits) != v for k, v in case["maxima"].items())
        or case["maxima"]["pressureError"] > 2e-8
    ):
        raise ValueError("Invalid result or independent pressure check")


def publish(lib, root, generated, public):
    source = root / "examples/volume/balance"
    out = public / "examples/balance"
    incidence = import_module(lib.__name__ + ".volume.incidence")
    study = json.loads(gzip.decompress((source / "study.json.gz").read_bytes()))
    cases = study["cases"]
    keys = {v["key"] for v in cases}
    if study["schema"] != "aero-weight-study/1" or not cases or len(keys) != len(cases):
        raise ValueError("Empty or duplicated study")
    for name in ("comparison.csv", "checks.csv", "fields.zip"):
        if digest((source / name).read_bytes()) != study["hashes"][name]:
            raise ValueError("Unexpected archive hash")

    def table(name):
        rows = list(csv.DictReader(StringIO((source / name).read_text(encoding="utf-8-sig"))))
        if {x["case"] for x in rows} != keys:
            raise ValueError("Missing case from table")
        return rows

    trials = table("comparison.csv")
    audits = table("checks.csv")
    for case in cases:
        key = case["key"]
        validate(
            case,
            incidence,
            [r for r in trials if r["case"] == key],
            [r for r in audits if r["case"] == key],
        )
    if out.is_dir():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    with ZipFile(source / "fields.zip") as z:
        if sorted(z.namelist()) != sorted(c["key"] + ".bin" for c in cases if "field" in c):
            raise ValueError("Unexpected display files")
        for case in cases:
            if "field" not in case:
                continue
            name = case["key"] + ".bin"
            view = case["field"]
            if view["file"] != name or z.getinfo(name).file_size > 32 * 1024**2:
                raise ValueError("Bad field descriptor")
            raw = z.read(name)
            result = case["search"]
            field(raw, view, result["points"][result["selected"]])
            (out / name).write_bytes(raw)
    for name in ("comparison.csv", "checks.csv"):
        shutil.copyfile(source / name, out / name)
    raw = encode(study)
    (out / "study.json").write_bytes(raw)
    (generated / "balance-index.json").write_bytes(
        encode({"file": "study.json", "sha256": digest(raw), "bytes": len(raw)})
    )
