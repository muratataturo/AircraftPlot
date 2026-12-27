"""Validate each multirotor solution against current catalog and cell inputs."""

import csv
import importlib
import io
import json
import math
import re
from hashlib import sha256
from zipfile import ZIP_DEFLATED, ZipFile


def check_packs(lib, data):
    rotor = importlib.import_module(lib.__name__ + ".rotor")
    engineering = importlib.import_module(lib.__name__ + ".engineering")
    if not (
        data["schema"] == "aero-rotor-packs/1"
        and data["formats"] == rotor.pack_options()
        and data["trace"] == ["seconds", "cellC", "minC", "maxC"]
        and [c["id"] for c in data["cases"]] == list(rotor.REFERENCES)
    ):
        raise ValueError("Stale hover study")
    for c in data["cases"]:
        key = c["id"]
        d = lib.design(key)
        if not (
            d == c["design"]
            and c["packs"].keys() == data["formats"].keys()
            and re.fullmatch("[0-9a-f]{64}", c["tetraSHA256"])
            and 0 < c["residual"]["residual"] <= 1.05e-6
            and c["residual"]["rigidError"] < 1e-9
            and c["residual"]["orthogonality"] < 1e-9
            and len(c["modes"]) == 4
            and all(m["hz"] > 0 for m in c["modes"])
            and c["elements"] > 0
            and c["dofs"] > 0
        ):
            raise ValueError("Mismatch in rotor geometry or modes " + key)
        for name, cfg in data["formats"].items():
            pack = c["packs"][name]
            a = engineering.run(d, engineering.study(cfg), ["mission", "battery"])
            search = a["battery"]
            if not (
                search["feasible"] == pack["feasible"]
                and search["rejected"] == pack["rejected"]
                and math.isclose(search["minimum"]["kg"], pack["lowerKg"])
                and math.isclose(search["minimum"]["liters"], pack["lowerL"])
                and a["settings"]["budgetKg"] == pack["massBudgetKg"]
                and a["settings"]["budgetL"] == pack["volumeBudgetL"]
            ):
                raise ValueError("Electrical limits differ " + key)
            if not search["feasible"]:
                if pack["state"] != "infeasible" or pack.get("trials"):
                    raise ValueError("An infeasible pack cannot have a thermal solution")
                continue
            combos = {}
            for item in search["candidates"]:
                n = item["series"]
                for p in range(item["minParallel"], item["maxParallel"] + 1):
                    combos[n * p] = min(combos.get(n * p, (n, p)), (n, p))
            trials = pack["trials"]
            limit = a["settings"]["maxCellC"]
            if [r["cells"] for r in trials] != sorted(combos)[: len(trials)] or not trials:
                raise ValueError("Missing integer candidates " + key)
            for j, step in enumerate(trials):
                cells = step["cells"]
                if not (
                    (step["series"], step["parallel"]) == combos[cells]
                    and math.isclose(
                        step["kg"], cells * search["minimum"]["kg"] / search["minimum"]["cells"]
                    )
                    and math.isclose(step["peakCellC"] + step["marginK"], limit)
                    and (step["peakCellC"] <= limit)
                    == (j == len(trials) - 1 and pack["state"] == "ok")
                ):
                    raise ValueError("Invalid pack order " + key)
            if pack["state"] != "ok":
                if pack["state"] != "infeasible" or len(trials) != len(combos):
                    raise ValueError("Incomplete thermal search " + key)
                continue
            trace = pack["trace"]
            final = trials[-1]
            reference = pack["reference"]
            ends = {v[0]: v[1] for v in trace}
            if not (
                len(trace) == reference["steps"] + 1 == 181
                and [v[0] for v in trace] == [5 * i for i in range(181)]
                and all(len(v) == 4 and v[2] <= v[3] for v in trace)
                and max(v[1] for v in trace) == final["peakCellC"]
                and ends[final["peakTimeS"]] == final["peakCellC"]
                and ends[900] == final["endCellC"]
                and reference["imbalanceJ"] == final["imbalanceJ"] < 1e-3
                and 0 <= reference["cellErrorK"] < 0.1
                and 0 <= reference["solidErrorK"] < 0.1
                and [p["seconds"] for p in pack["response"]] == [150, 300, 900]
                and all(
                    p["cellC"] == ends[p["seconds"]]
                    and p["minJ"] > 0
                    and p["relative"] <= 1e-8
                    and p["maxMisesMPa"] >= p["misesP99MPa"] >= 0
                    and p["maxDispMm"] >= 0
                    for p in pack["response"]
                )
            ):
                raise ValueError("Thermal history or free FEM handoff differs " + key)


def publish(lib, root, dist, public):
    rotor = importlib.import_module(lib.__name__ + ".rotor")
    report = rotor.study()
    folder = root / "examples/rotor"
    output = public / "examples/rotor"
    output.mkdir(exist_ok=True, parents=True)
    raw = (folder / "packs.json").read_bytes()
    packs = json.loads(raw)
    check_packs(lib, packs)
    files = {
        "packs.json": raw,
        "hover.json": json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False).encode()
        + b"\n",
        "hover.csv": rotor.table(report).encode("utf-8-sig"),
        "README.md": (folder / "README.md").read_bytes(),
    }
    stream = io.StringIO(newline="")
    writer = csv.writer(stream, lineterminator="\n")
    fields = (
        "cells",
        "series",
        "parallel",
        "kg",
        "peakCellC",
        "peakTimeS",
        "endSoc",
        "lossKwh",
        "marginK",
    )
    writer.writerow(["id", "format", "state", "feasible", "lowerKg", "budgetKg", *fields])
    for case in packs["cases"]:
        for name, p in case["packs"].items():
            for item in p.get("trials") or [{}]:
                state = "temperature" if item.get("marginK", 0) < 0 else p["state"]
                writer.writerow(
                    [
                        case["id"],
                        name,
                        state,
                        p["feasible"],
                        p["lowerKg"],
                        p["massBudgetKg"],
                        *(item.get(k) for k in fields),
                    ]
                )
    files["candidates.csv"] = stream.getvalue().encode("utf-8-sig")
    with ZipFile(output / "examples.zip", "w", compression=ZIP_DEFLATED) as archive:
        for name, data in files.items():
            archive.writestr(name, data)
            (output / name).write_bytes(data)
        cli = importlib.import_module(lib.__name__ + ".__main__")
        for case in packs["cases"]:
            for name, cfg in packs["formats"].items():
                key = case["id"]
                design = cli.report(key) | {"engineering": lib.engineering.study(cfg)}
                archive.writestr(
                    key + "/" + name + ".json", json.dumps(design, indent=2, allow_nan=False)
                )
    (dist / "rotor-packs.json").write_text(
        json.dumps(
            {
                "sha256": sha256(raw).hexdigest(),
                "designs": {c["id"]: c["design"] for c in packs["cases"]},
            },
            allow_nan=False,
        ),
        encoding="utf-8",
    )
