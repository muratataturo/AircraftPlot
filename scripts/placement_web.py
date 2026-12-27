"""Verify the placement atlas and unpack typed arrays without a CFD dependency."""

import csv
import gzip
import itertools
import json
import math
import re
import shutil
import struct
from hashlib import sha256
from importlib import import_module
from io import StringIO
from zipfile import ZipFile

from .balance_web import compare
from .volume_web import encode


def close(x, y):
    if not math.isclose(x, y, rel_tol=1.0e-6, abs_tol=1.0e-7):
        raise ValueError("Displayed quantity does not match its recorded value")


def binary(archive, entry, name):
    if (
        entry["file"] != name
        or not 0 < archive.getinfo(name).file_size == entry["bytes"] <= 32 * 1024**2
    ):
        raise ValueError("Invalid placement field")
    data = archive.read(name)
    if sha256(data).hexdigest() != entry["sha256"]:
        raise ValueError("Display checksum mismatch")
    return data


def geometry(buffer, g):
    n, m, f = (g[k] for k in ("nodes", "elements", "faces"))
    if min(n, m, f) <= 0 or len(buffer) != 12 * n + 16 * m + 12 * f:
        raise ValueError("Unexpected TET4 geometry byte count")
    xyz = list(struct.iter_unpack("<3f", buffer[: 12 * n]))
    if not all(math.isfinite(x) for row in xyz for x in row):
        raise ValueError("Invalid TET4 node")
    edges = set()
    for ids in struct.iter_unpack("<4I", buffer[12 * n : 12 * n + 16 * m]):
        if max(ids) >= n or len(set(ids)) != 4:
            raise ValueError("Bad tetrahedron")
        for i in range(4):
            face = tuple(sorted(ids[:i] + ids[i + 1 :]))
            if face in edges:
                edges.remove(face)
            else:
                edges.add(face)
    boundary = list(struct.iter_unpack("<3I", buffer[12 * n + 16 * m :]))
    if len(edges) != f or edges != {tuple(sorted(face)) for face in boundary}:
        raise ValueError("Outer surface and solid mesh differ")
    return xyz


def field(buffer, g, xyz, point, kg):
    n, m, f = (g[k] for k in ("nodes", "elements", "faces"))
    if len(buffer) != 24 * n + 4 * m + 4 * f:
        raise ValueError("Unexpected field size")
    mass = 0
    temps = []
    peak = 0
    centre = [0.0, 0.0, 0.0]
    for pos, row in zip(xyz, struct.iter_unpack("<6f", buffer[: 24 * n]), strict=True):
        if not all(map(math.isfinite, row)) or row[5] < 0 or not -273.15 < row[3] < 2500:
            raise ValueError("Invalid temperature, pressure, displacement or mass")
        mass += row[5]
        for i in range(3):
            centre[i] += pos[i] * row[5]
        temps.append(row[3])
        peak = max(peak, 1000 * math.hypot(*row[:3]))
    stress = [s for (s,) in struct.iter_unpack("<f", buffer[24 * n :])]
    if not all(math.isfinite(s) and s >= 0 for s in stress) or mass <= 0:
        raise ValueError("Negative stress or missing mass")
    close(mass, kg)
    for i, name in enumerate(("contactXM", "contactYM", "contactZM")):
        close(centre[i] / mass, point[name])
    close(peak, point["maxDispMm"])
    close(min(temps), point["minC"])
    close(max(temps), point["maxC"])
    close(max(stress[:m]), point["maxMisesMPa"])
    close(max(stress[m:]), point["skinMisesMPa"])


def validate(item, logic):
    key = item["key"]
    rows = item["positions"]
    target = item["target"]
    cfg = target["controls"]
    tape = target["battery"]
    pack = tape["pack"]
    mass = target["design"]["mass"]
    pressure = 0.7 * target["flow"]["static_pa"] * target["flow"]["mach"] ** 2
    weight = 9.80665 * mass
    length = target["lengthM"]
    entry = item["archive"]
    if not (
        re.fullmatch("[a-z0-9-]{3,60}", key)
        and item["schema"] == "aero-battery-position/1"
        and rows
        and len(rows) == len(item["records"]) <= cfg["stations"]
        and item["next"] is None
        and target["weightN"] == weight
        and length > 0
        and target["dynamicPa"] == pressure
        and target["targetCL"] == weight / (pressure * target["areaM2"])
        and pack["cells"] == pack["series"] * pack["parallel"]
        and tape["state"] == "ok"
        and tape["grossKg"] == mass > pack["kg"] > 0
        and entry["file"] == "placement-" + key + ".zip"
        and entry["bytes"] > 0
        and re.fullmatch("[0-9a-f]{64}", entry["sha256"])
    ):
        raise ValueError("Invalid placement setup")
    points = []

    def next_step():
        return logic.next_trial(
            cfg["front"], cfg["rear"], cfg["moment_tolerance"], cfg["stations"], points
        )

    for i, (row, rec) in enumerate(zip(rows, item["records"], strict=True)):
        state, x = next_step()
        lift = rec["lift"]
        reference = lift["target"]
        snap = reference["temperature"]
        checked = rec["validation"]
        ratio = row["pitchCgNm"] / (weight * length)
        seed = rows[i - 1]["angle"] if i else None
        if seed is not None and not cfg["lower"] < seed < cfg["upper"]:
            seed = None
        if not (
            state == "sample"
            and x == row["stationPct"]
            and row["index"] == i
            and row["momentRatio"] == ratio
            and row["liftRatio"] == row["deltaN"] / weight
            and snap["schema"] == "aero-static-temperature/1"
            and snap["fieldSHA256"] == row["fieldSHA256"]
            and re.fullmatch("[a-f0-9]{64}", row["fieldSHA256"])
            and snap["tetraSHA256"] == target["mesh"]["tetraSHA256"] == reference["tetraSHA256"]
            and snap["nodes"] == item["geometry"]["nodes"]
            and snap["seconds"] == row["thermalSeconds"]
            and snap["minC"] == row["minC"]
            and snap["maxC"] == row["maxC"]
            and snap["referenceC"] == tape["thermal"]["initialC"]
            and snap["alphaMicro"] == cfg["alpha_micro"]
            and snap["conductivity"] == cfg["conductivity"]
            and checked["imbalanceJ"] == row["energyErrorJ"]
            and 0 <= row["energyErrorJ"] <= 0.001 + 1e-7 * pack["lossKwh"] * 3.6e6
            and 0 <= checked["momentGap"] <= checked["momentBound"]
            and reference["relativeTolerance"] == cfg["lift_tolerance"]
            and reference["flow"] == target["flow"]
            and row["pressureWorkKw"] == row["pressureDragN"] * target["design"]["speed"] / 1000
            and reference["gridSHA256"] == target["mesh"]["gridSHA256"]
            and reference["structure"]["payloadKg"] == pack["kg"]
            and reference["structure"]["payloadXPct"] == x
            and reference["structure"]["inertiaKg"] == mass
            and reference.get("initialAngle") == seed
            and len(lift["points"]) == row["trials"] == len(rec["checks"])
            and row["trials"] - 1 == row["selected"] == lift["selected"]
            and row["marginC"] == tape["thermal"]["maxCellC"] - row["peakCellC"]
        ):
            raise ValueError("Invalid station or battery data")
        points.append([x, ratio])
        angles = []

        def angle_step(angles=angles, seed=seed):
            return logic.seeded(
                cfg["lower"], cfg["upper"], cfg["lift_tolerance"], cfg["trials"], angles, seed
            )

        for j, trial in enumerate(lift["points"]):
            phase, a = angle_step()
            if not (
                phase == "sample"
                and trial["angle"] == a
                and trial["index"] == j
                and trial["liftN"] == trial["cl"] * (pressure * target["areaM2"])
                and trial["relative"] == (trial["liftN"] - weight) / weight
                and trial["forceError"] <= 1e-9
                and trial["relativeL2"] <= 1e-4
                and trial["gapMm"] <= 0.05
                and trial["minFluidJ"] >= 0.2
                and trial["minJ"] > 0
                and trial["deltaN"] == trial["liftN"] - weight
                and rec["checks"][j]["index"] == j
                and rec["checks"][j]["angle"] == trial["angle"]
                and rec["checks"][j]["stressRelL2"] <= 1e-7
                and rec["checks"][j]["pressureError"] < 2e-8
                and rec["checks"][j]["forceRelL2"] < 1.1e-6
            ):
                raise ValueError("Unverified lift calculation")
            angles.append([a, trial["relative"]])
        if (
            angle_step()[0] != lift["state"]
            or lift["state"] != "matched"
            or lift["next"] is not None
        ):
            raise ValueError("Missing incidence solution")
        shared = set(row).intersection(lift["points"][-1]) - {"index"}
        if any(row[k] != lift["points"][-1][k] for k in shared):
            raise ValueError("Selected lift metrics differ")
        trace = rec["heat"]
        if not (
            len(trace) == rec["validation"]["steps"] + 1
            and trace[0][0] == 0
            and all(len(u) == 8 and all(map(math.isfinite, u)) and u[4] <= u[5] for u in trace)
            and all(t[0] < u[0] for t, u in itertools.pairwise(trace))
            and max(u[1] for u in trace) == row["peakCellC"]
            and max(u[5] for u in trace) == row["peakSolidC"]
            and any(
                u[0] == row["thermalSeconds"]
                and u[1] == row["cellC"]
                and u[3:6] == [row["meanC"], row["minC"], row["maxC"]]
                for u in trace
            )
        ):
            raise ValueError("Temperature history mismatch")
    state, _ = next_step()
    if state == "matched" and rows[-1]["marginC"] < 0:
        state = "temperature"
    if (
        state == "sample"
        or state != item["state"]
        or item["selected"] != (len(rows) - 1 if state == "matched" else None)
    ):
        raise ValueError("Wrong pitch or temperature decision")


def publish(lib, root, generated, public):
    source = root / "examples/volume/placement"
    study = json.loads(gzip.decompress((source / "placements.json.gz").read_bytes()))
    cases = study["cases"]
    if (
        study["schema"] != "aero-placement-study/1"
        or not cases
        or len({r["key"] for r in cases}) != len(cases)
    ):
        raise ValueError("Empty or duplicated placement study")
    logic = import_module(lib.__name__ + ".volume.incidence")
    files = ("positions.csv", "heat.csv", "checks.csv")
    for name in (*files, "fields.zip"):
        if sha256((source / name).read_bytes()).hexdigest() != study["hashes"][name]:
            raise ValueError("Inconsistent study inputs")

    def lines(name):
        return iter(list(csv.DictReader(StringIO((source / name).read_text(encoding="utf-8-sig")))))

    pos, heat, checks = map(lines, files)
    out = public / "examples/placement"
    out.mkdir(parents=True, exist_ok=True)
    index = {}
    with ZipFile(source / "fields.zip") as archive:
        for item in cases:
            validate(item, logic)
            k = item["key"]
            desc = item["geometry"]
            name = k + "-mesh.bin"
            reference = binary(archive, desc, name)
            xyz = geometry(reference, desc)
            (out / name).write_bytes(reference)
            index[name] = desc["sha256"]
            t = item["target"]
            pack = t["battery"]["pack"]
            mission = t["battery"]["legs"][t["cruiseIndex"]]
            for i, (p, r) in enumerate(zip(item["positions"], item["records"], strict=True)):
                compare(
                    {
                        "case": k,
                        "state": item["state"],
                        "chosen": int(i == item["selected"]),
                        "grid": t["controls"]["grid"],
                        "km": t["design"]["km"],
                        "speed": t["design"]["speed"],
                        "massKg": t["design"]["mass"],
                        "packKg": pack["kg"],
                        "cells": pack["cells"],
                        "cruiseKw": mission["powerKw"],
                        **p,
                    },
                    next(pos),
                )
                compare({"case": k, "position": i, **r["validation"]}, next(heat))
                for trial in r["checks"]:
                    compare({"case": k, "position": i, **trial}, next(checks))
                name = f"{k}-{i:02}.bin"
                data = binary(archive, r["field"], name)
                field(data, desc, xyz, p, pack["kg"])
                index[name] = r["field"]["sha256"]
                (out / name).write_bytes(data)
        if sorted(index) != sorted(archive.namelist()) or any(
            next(it, None) for it in (pos, heat, checks)
        ):
            raise ValueError("Extra or missing study artifacts")
    for name in files:
        shutil.copyfile(source / name, out / name)
    data = encode(study)
    (out / "placements.json").write_bytes(data)
    (generated / "placement-index.json").write_bytes(
        encode({"file": "placements.json", "sha256": sha256(data).hexdigest(), "bytes": len(data)})
    )
