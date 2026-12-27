"""Cross-check the published solid-heat examples without scientific dependencies."""

import csv
import gzip
import json
import math
import re
from hashlib import sha256
from itertools import pairwise
from shutil import copyfile


def read(path):
    return json.loads(path.read_bytes())


def check_heat(checks):
    if not (
        all(math.isfinite(v) for v in checks.values())
        and all(0 <= checks[key] <= 1e-7 for key in ("heatBalance", "energyIdentity", "residual"))
        and 0 <= checks["directSolveK"] <= 1e-6
        and 0 <= checks.get("cauchyMPa", 0) <= 1e-6
        and all(0 <= checks[k] <= 1e-6 for k in ("nodalForceL2", "force", "moment"))
    ):
        raise ValueError("Independent heat or stress check failed")


def check_pack(folder, study, outer):
    rec = outer["settings"]
    if rec.get("thermalLoad", "off") == "off":
        if any(k in study for k in ("thermal", "leg")):
            raise ValueError("A heat input was not enabled")
        return
    a = study["thermal"]
    check_heat(a)
    if (
        not a["minC"] <= a["meanC"] <= a["maxC"]
        or a["heatResidual"] > 1e-7
        or abs(a["inputW"] - 1000 * rec["heatKw"]) > 1e-7
        or abs(1 - a["rejectedW"] / a["inputW"]) > 1e-7
    ):
        raise ValueError("Incorrect solid heat budget")
    if "leg" not in study:
        return
    report = read(folder / "power.json")
    battery = report["battery"]
    leg = battery["legs"][study["leg"]]
    pack = battery["pack"]
    loss = sum(r["lossKw"] * r["minutes"] / 60 for r in battery["legs"])
    if not (
        report["schema"] == "aero-cruise-loads/1"
        and report["design"] == study["design"]
        and report["job"] == outer["job"]
        and report["state"] == read(folder / "audit.json")["scales"]
        and battery["state"] == "ok"
        and leg["index"] == study["leg"]
        and leg["eligible"]
        and pack["cells"] == pack["series"] * pack["parallel"]
        and rec["payloadKg"] == pack["kg"] < rec["inertiaKg"] == battery["grossKg"]
        and rec["support"] == "inertia"
        and rec["thermalLoad"] == "station"
        and rec["heatKw"] == leg["lossKw"]
        and rec["ambientC"] == leg["ambientC"]
        and math.isclose(loss, pack["lossKwh"], abs_tol=1e-9)
    ):
        raise ValueError("Cruise leg and structural inputs disagree")
    study["battery"] = battery


def verify(item, parent, defaults):
    cfg = item["settings"]
    values = item["values"]
    steps = item["steps"]
    unload = cfg["cycle"] == "unload"
    n = cfg["steps"]
    expected = [(j if j <= n else 2 * n - j) / n for j in range(1, (2 if unload else 1) * n + 1)]
    check_heat(item["verification"])
    if not (
        item["schema"] == "aero-wall-heat/1"
        and cfg == {**defaults, **parent["settings"], **item["fem"]}
        and cfg["pressureGrid"] == "tet4"
        and cfg["mode"] == "coupled"
        and cfg["wallLoad"] == "total"
        and cfg["pressurePa"] == parent["q"]
        and cfg["thermalLoad"] in ("uniform", "station")
        and values["solidCells"] == parent["solidCells"]
        and math.isclose(values["payloadKg"], cfg["payloadKg"], abs_tol=1e-8)
        and 0 < values["heatedCells"] <= values["solidCells"]
        and values["minC"] <= values["meanC"] <= values["maxC"]
        and math.isclose(values["inputW"], cfg["heatKw"] * 1000)
        and abs(1 - values["rejectedW"] / values["inputW"]) <= 1e-7
        and max(values["heatBalance"], values["heatResidual"]) <= 1e-7
        and [r["loadFactor"] for r in steps] == expected
        and all(0 <= r["relative"] <= cfg["tolerance"] and r["minJ"] > 0 for r in steps)
        and all(steps[-1][k] == values[k] for k in ("maxDispMm", "maxMisesMPa", "maxPlasticPct"))
        and (
            not unload
            or (
                cfg["law"] == "finiteJ2"
                and values["maxPlasticPct"] > 0
                and 0 < values["maxDispMm"] < steps[n - 1]["maxDispMm"]
                and all(y["dissipatedJ"] >= x["dissipatedJ"] for x, y in pairwise(steps))
            )
        )
    ):
        raise ValueError(f"{item['id']}: invalid thermal inputs or load history")


def publish(source, target, dist, studies):
    data = source / "thermal"
    dest = target / "thermal"
    dest.mkdir(parents=True, exist_ok=True)
    defaults = read(dist / "volume.json")["defaults"]
    cases = []
    seen = set()
    table = data / "comparison.csv"
    with table.open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            key = row["variant"]
            if not re.fullmatch("[a-z0-9-]+", key) or key in seen:
                raise ValueError("Invalid or duplicate heat example")
            seen.add(key)
            name = key + ".json"
            field = key + ".bin.gz"
            item = read(data / name)
            parent = studies[row["case"]]
            info = item["preview"]
            raw = gzip.decompress((data / field).read_bytes())
            if not (
                item["id"] == key
                and item["run"] == row["case"]
                and sha256((source / item["run"] / "loads.json").read_bytes()).hexdigest()
                == item["recipeSHA256"]
                and info["schema"] == "aero-heated-preview/1"
                and info["triangles"] == parent["preview"]["triangles"]
                and len(raw) == info["bytes"] == 28 * info["points"] + 12 * info["triangles"]
                and sha256(raw).hexdigest() == info["sha256"]
                and all(str(v) == row[k] for k, v in item["values"].items())
                and all(
                    str(item["settings"][k]) == v
                    for k, v in row.items()
                    if k in item["settings"] and k not in item["values"]
                )
                and float(row["atFullLoadMm"])
                == item["steps"][item["settings"]["steps"] - 1]["maxDispMm"]
                and all(
                    str(item["verification"][k]) == row[k]
                    for k in ("directSolveK", "energyIdentity", "maxFluxWm2")
                )
            ):
                raise ValueError(f"{key}: heat field, archive or CSV mismatch")
            verify(item, parent, defaults)
            for file in (name, field):
                copyfile(data / file, dest / file)
            cases.append(item)
    required = {"center", "uniform", "pair", "skin", "unload", "vent"}
    if "sa-evlift24" in studies:
        required.add("battery")
    if not required.issubset(seen):
        raise ValueError("Incomplete wall-heat comparison")
    copyfile(table, dest / table.name)
    (dist / "wall-heat.json").write_text(
        json.dumps(cases, ensure_ascii=False, allow_nan=False, separators=(",", ":")),
        encoding="utf-8",
    )


def records(path):
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def responses(src, source, studies, audit, models, stages):
    """Check a comparison of snapshot and isothermal load cases without SciPy."""
    primary = studies.get(audit["source"])
    if not primary:
        if "responses" in audit:
            raise ValueError("Missing parent RANS study")
        return []
    info = read(src / "response.json")
    wall = source / audit["source"] / "loads.json"
    end = stages[2]
    stats = info["stats"]
    params = read(src / "transient.json")["parameters"]
    if not (
        info["schema"] == "aero-cruise-response/1"
        and info["leg"] == 1
        and end["kind"] == "cruise"
        and info["seconds"] == end["seconds"] == stats["thermalSeconds"]
        and info["referenceC"] == stats["referenceC"] == params["initialC"]
        and info["recipeSHA256"] == sha256(wall.read_bytes()).hexdigest() == audit["wallSHA256"]
        and info["tetraSHA256"] == primary["tetraSHA256"]
        and info["settings"]["support"] == "inertia"
        and info["settings"]["thermalLoad"] == "off"
        and info["settings"]["payloadKg"] == params["packKg"]
        and stats["heatState"] == "prescribed"
        and stats["solidState"] == "converged"
        and stats["fixedNodes"] == 0
        and stats["flowState"] == "external"
        and all(math.isclose(stats[k], end[k], abs_tol=1e-8) for k in ("minC", "maxC", "meanC"))
        and {
            "response.json",
            "response-solid.vtk",
            "response-skin.vtk",
            "response.csv",
            "response-section.vtk",
            "response-section.csv",
        }.issubset(audit["files"])
    ):
        raise ValueError("Cruise FEM result does not match its temperature or wall")
    compact = []
    for record, row, model in zip(
        audit["responses"], records(src / "response.csv"), models, strict=True
    ):
        if not (
            record["case"] == model["id"]
            and record["leg"] == info["leg"]
            and record["seconds"] == end["seconds"]
            and round(record["cellC"], 6) == model["series"][end["index"]]
            and all(str(v) == row[k] for k, v in record.items())
        ):
            raise ValueError("Wrong response scenario")
        for mode in ("", "isothermal-"):
            if not (
                record[mode + "minJ"] > 0
                and record[mode + "maxMisesMPa"] >= 0
                and record[mode + "maxDispMm"] >= 0
                and record[mode + "relative"] <= 1e-8
                and all(
                    0 <= record[mode + k] <= 1e-6
                    for k in (
                        "nodalForceL2",
                        "force",
                        "moment",
                        "nodeErrorK",
                        "wallForceN",
                        "fluxErrorWm2",
                        "cauchyMPa",
                    )
                )
            ):
                raise ValueError("Thermo-mechanical verification failed")
        if model["id"] == "base" and any(
            record[k] != stats[k]
            for k in ("maxDispMm", "maxMisesMPa", "misesP99MPa", "relative", "minJ")
        ):
            raise ValueError("Response metadata differs from the reference")
        compact.append(
            {
                k: record[k]
                for k in (
                    "case",
                    "seconds",
                    "maxDispMm",
                    "maxMisesMPa",
                    "isothermal-maxDispMm",
                    "isothermal-maxMisesMPa",
                    "maxC",
                    "minC",
                    "cellC",
                )
            }
        )
    return compact


def transient(source, target, dist, studies):
    from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

    src = source / "transient"
    dest = target / "transient"
    dest.mkdir(parents=True, exist_ok=True)
    result = read(src / "transient.json")
    audit = read(src / "check.json")
    power = read(src / "power.json")
    files = audit["files"]
    primary = studies.get(audit["source"])
    stages = result["legEnds"]
    steps = records(src / "time-steps.csv")
    options = records(src / "cooling.csv")
    values = records(src / "cell-history.csv")
    history = records(src / "history.csv")
    if not (
        result["schema"] == "aero-pack-transient/1"
        and audit["schema"] == "aero-pack-check/1"
        and power["schema"] == "aero-cruise-loads/1"
        and power["job"] == result["job"]
        and power["design"] == result["design"] == "evlift"
        and (not primary or power["battery"] == primary["battery"])
        and result["maxResidual"] <= 1e-8
        and result["maxImbalanceJ"] <= 0.001
        and len(values) == len(history) == result["steps"] + 1
        and len(stages) == 1 + len(power["battery"]["legs"]) == len(audit["reference"])
        and len(audit["levels"]) == len(steps) == 5
        and audit["levels"][-1]["solidErrorK"] <= 2e-4
        and audit["levels"][-1]["cellErrorK"] <= 1e-6
    ):
        raise ValueError("Unverified battery transient")
    with ZipFile(src / "job.zip") as archive:
        meta = result["job"]
        if (
            meta != json.loads(archive.read("job.json"))
            or meta["tetraSHA256"] != sha256(archive.read("loads.tet")).hexdigest()
            or meta["gridSHA256"] != sha256(archive.read("body.eg3")).hexdigest()
        ):
            raise ValueError("Thermal grid mismatch")
    for ref, actual in zip(audit["levels"], steps, strict=True):
        if not all(str(v) == actual[k] for k, v in ref.items()):
            raise ValueError("Time convergence table mismatch")
    for value, row in zip(values, history, strict=True):
        if (
            row["leg"] != value["leg"]
            or row["seconds"] != value["seconds"]
            or row["cellC"] != value["base"]
            or abs(
                float(row["generatedJ"])
                - float(row["rejectedJ"])
                - float(row["bodyStoredJ"])
                - float(row["cellStoredJ"])
            )
            > 0.001
        ):
            raise ValueError("Inconsistent thermal history")
    for entry in stages:
        if not all(entry[k] == float(v) for k, v in history[entry["index"]].items()):
            raise ValueError("Thermal leg end mismatch")
    models = []
    for item in options:
        k = item["case"]
        row = {name: float(value) for name, value in item.items() if name != "case"}
        peak = max(values, key=lambda v: float(v[k]))
        if (
            float(peak[k]) != row["peakCellC"]
            or float(peak["seconds"]) != row["peakTimeS"]
            or float(values[-1][k]) != row["endCellC"]
            or row["maxImbalanceJ"] > 0.001
            or abs(row["generatedJ"] - row["rejectedJ"] - row["cellStoredJ"] - row["bodyStoredJ"])
            > 0.001
        ):
            raise ValueError("Thermal comparison mismatch")
        models.append({"id": k, "series": [round(float(v[k]), 6) for v in values], **row})
    if [m["id"] for m in models] != [
        "base",
        "paired",
        "aft",
        "weak",
        "strong",
        "vent",
        "insulated",
    ]:
        raise ValueError("Missing a cooling option")
    solid = responses(src, source, studies, audit, models, stages)
    if solid:
        copyfile(src / "response.csv", dest / "response.csv")
    with ZipFile(dest / "thermal.zip", "w") as archive:
        if solid:
            archive.writestr(
                ZipInfo("loads.json"),
                (source / audit["source"] / "loads.json").read_bytes(),
                compress_type=ZIP_DEFLATED,
            )
        for name in ("check.json", *files):
            if not re.fullmatch(r"[a-z0-9][a-z0-9.-]+", name):
                raise ValueError("Unexpected filename")
            raw = (src / name).read_bytes()
            if name != "check.json" and sha256(raw).hexdigest() != files[name]:
                raise ValueError("Transient export mismatch")
            archive.writestr(ZipInfo(name), raw, compress_type=ZIP_DEFLATED)
    for name in ("time-steps.csv", "cooling.csv", "cell-history.csv", "check.json"):
        copyfile(src / name, dest / name)
    payload = {
        "cases": models,
        "responses": solid,
        "parameters": result["parameters"],
        "legs": power["battery"]["legs"],
        "pack": power["battery"]["pack"],
        "end": stages,
        "seconds": [round(float(v["seconds"]), 6) for v in values],
    }
    (dist / "flight-heat.json").write_text(
        json.dumps(payload, allow_nan=False, separators=(",", ":")), encoding="utf-8"
    )
