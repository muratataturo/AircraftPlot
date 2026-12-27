"""Expose the same compiled numerical module, input schema and worked solutions."""

import csv
import gzip
import json
import shutil
from hashlib import sha256
from importlib import import_module
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def encode(value):
    return json.dumps(value, allow_nan=False, ensure_ascii=False, separators=(",", ":")).encode(
        "utf-8"
    )


CRM_FIELDS = {"crm": "flow", "crm85": "flow85", "crm35m": "flow35m", "crm85m": "flow85m"}


EXTRA_FIELDS = {
    "vertical": {"fin35": "flow35", "fin85": "flow85", "fin85p": "flow85p", "fin85n": "flow85n"},
    "lateral": {"ref85p": "flow85p", "ref85n": "flow85n"},
    "rans": {"rans": "flow"},
    "elastic": {"flex85": "flow85"},
    "custom": {"bwb35": "flow35"},
}


def solver_trace(folder, case, profile):
    """Retain all iterations, including restarts, and check the final state."""
    path = "history.csv" if case in ("su2", "rans") else case + "-history.csv"
    final = folder / path
    stages = sorted(folder.glob("stage-*-history.csv")) if case == "rans" else []
    rows = []
    files = [*stages, final]
    if case.startswith("sa-"):
        files = sorted(folder.glob("stage-*-history.csv")) or [folder / "history.csv"]
    rans = profile["solver"] == "SU2 RANS"
    for stage, name in enumerate(files, 1):
        with name.open(encoding="utf-8-sig", newline="") as stream:
            reader = csv.reader(stream, skipinitialspace=True)
            header = [v.strip().strip('"') for v in next(reader)]
            for idx, fields in enumerate(reader):
                values = dict(zip(header, map(float, fields), strict=True))
                if values["Inner_Iter"] != idx:
                    raise ValueError("Interrupted SU2 history")
                rows.append(
                    [
                        stage,
                        values["rms[Rho]"],
                        values["CL"],
                        values["CD"],
                        values["CMy"],
                        *([values["rms[nu]"]] if rans else []),
                    ]
                )
    if (
        len(rows) != profile["iterations"]
        or rows[-1][1] != profile["logRho"]
        or (rans and rows[-1][-1] != profile["logNu"])
    ):
        raise ValueError(f"Unmatched SU2 pressure and convergence history {case}")
    return rows


def publish_fields(root, dist, output):
    refs = {}
    traces = {}
    studies = {"su2": "su2/flow", **{k: "crm/" + v for k, v in CRM_FIELDS.items()}}
    for folder, fields in EXTRA_FIELDS.items():
        studies.update({key: folder + "/" + stem for key, stem in fields.items()})
    for case, stem in studies.items():
        path = root / "examples/volume" / stem
        info = json.loads(path.with_suffix(".fields.json").read_bytes())
        vtk = gzip.decompress(path.with_suffix(".vtk.gz").read_bytes())
        if len(vtk) != info["bytes"] or sha256(vtk).hexdigest() != info["sha256"]:
            raise ValueError("VTK checksum mismatch")
        profile = "loads" if case == "su2" else case
        recipe = (path.parent / (profile + ".json")).read_bytes()
        record = json.loads(recipe)
        if (
            sha256(recipe).hexdigest() != info["recipeSHA256"]
            or (case not in ("crm", "crm85", "su2", "rans"))
            != (record["pressure"].get("method") == "roe-muscl")
            or (case == "rans") != (record["pressure"]["solver"] == "SU2 RANS")
            or (case in ("flex85", "bwb35")) != (record["pressure"]["schema"] == "aero-displaced/1")
            or (case == "rans") != (info.get("cellType") == "HEX8")
            or record["pressure"]["sideslip"]
            != ({"fin85p": 3, "ref85p": 3, "fin85n": -3, "ref85n": -3, "su2": 3}.get(case, 0))
            or record["pressure"]["cells"] != info["cells"]
            or record["pressure"]["mach"] != info["mach"]
            or record["geometry"]["sha256"] != info["surface"]
        ):
            raise ValueError("VTK field is attached to another study")
        traces[case] = solver_trace(path.parent, case, record["pressure"])
        dest = output / (stem + ".vtk")
        dest.parent.mkdir(exist_ok=True, parents=True)
        # Share repeated CRM point/connectivity arrays across operating points.
        # Reassemble the complete, hash-checked VTK before plotting or downloading.
        base_url = "./examples/volume/"
        if path.parent.name in ("crm", "lateral", "vertical"):
            offset = info["offsets"]["Mach"]
            common, fields = vtk[:offset], vtk[offset:]
            name = "mesh-" + sha256(common).hexdigest() + ".bin.gz"
            mesh = output / name
            if not mesh.exists() or gzip.decompress(mesh.read_bytes()) != common:
                mesh.write_bytes(gzip.compress(common, compresslevel=6, mtime=0))
            target = stem + ".fields.gz"
            (output / target).write_bytes(gzip.compress(fields, compresslevel=6, mtime=0))
            refs[case] = dict(
                info, url=base_url + target, meshUrl=base_url + name, meshBytes=offset
            )
        else:
            target = stem + ".vtk.gz"
            shutil.copyfile(path.with_suffix(".vtk.gz"), output / target)
            refs[case] = dict(info, url=base_url + target, compressed=True)
        # Remove only old uncompressed build outputs with the exact same bytes.
        if (
            dest.is_file()
            and not dest.is_symlink()
            and sha256(dest.read_bytes()).hexdigest() == info["sha256"]
        ):
            dest.unlink()
    from .prism_web import publish

    publish(root, dist, output, refs, traces, solver_trace)
    (dist / "volume-fields.json").write_bytes(encode(refs))
    (dist / "volume-cfd-traces.json").write_bytes(encode(traces))


def material_examples(source):
    def read(name):
        with (source / "material" / name).open(encoding="utf-8", newline="") as f:
            return list(csv.DictReader(f))

    history = read("history.csv")
    results = []
    for i, run in enumerate(read("cycles.csv"), 1):
        if run["case"] != "box" or run["steps"] != "8":
            continue
        fields = ("loadFactor", "maxDispMm", "maxPlasticPct", "dissipatedJ")
        trace = [{k: float(r[k]) for k in fields} for r in history if int(r["run"]) == i]
        if (
            [r["loadFactor"] for r in trace] != [n / 8 for n in (*range(1, 9), *range(7, -1, -1))]
            or trace[-1]["maxDispMm"] != float(run["maxDispMm"])
            or trace[7]["maxDispMm"] != float(run["atLoadMm"])
        ):
            raise ValueError("Missing or inconsistent material cycle")
        results.append(
            {
                "law": run["law"],
                "g": int(run["gLoad"]),
                "peakGradient": float(run["peakGradient"]),
                "trace": trace,
            }
        )
    if len(results) != 8:
        raise ValueError("Incomplete plasticity cycle data")
    return results


def relief_data(folder, dist):
    """Expose only accepted load cases and whitelisted FEM input edits."""
    settings = json.loads((folder / "recipes.json").read_bytes())
    allowed = {
        "steps",
        "pressureGrid",
        "pressurePa",
        "support",
        "inertiaKg",
        "skinThicknessMm",
        "payloadKg",
        "payloadXPct",
        "payloadYPct",
        "payloadZPct",
        "payloadRadiusPct",
        "payloadLayout",
    }

    def read(name):
        with (folder / name).open(encoding="utf-8-sig", newline="") as f:
            return list(csv.DictReader(f))

    groups = {key: [] for key in settings}
    for r in read("sections.csv"):
        groups[r["name"]].append(
            dict(
                side=r["side"],
                **{
                    k: float(r[k])
                    for k in ("yM", "etaPct", "zMm", "twistDeg", "fitRmsMm", "areaM2")
                },
            )
        )
    results = []
    for row in read("comparison.csv"):
        key = row["name"]
        if len(groups[key]) != 82 or float(row["relative"]) > 1e-6 or float(row["minJ"]) <= 0:
            raise ValueError("Incomplete FEM case " + key)
        results.append(
            dict(
                code=row["code"],
                level=row["level"],
                cuts=groups[key],
                fem={k: v for k, v in settings[key].items() if k in allowed},
                **{
                    k: float(row[k])
                    for k in (
                        "pressurePa",
                        "maxDispMm",
                        "maxMisesMPa",
                        "misesP99MPa",
                        "skinMisesMPa",
                        "fixedNodes",
                        "leftZmm",
                        "rightZmm",
                    )
                },
            )
        )
    if len(results) != 12 or len({(r["code"], r["level"]) for r in results}) != 12:
        raise ValueError("Incomplete support and payload study")
    (dist / "relief.json").write_bytes(encode(results))


def equilibrium_data(folder, dist, expected=15):
    """Only display paired sets with matching equilibria and independent checks."""
    recipes = json.loads((folder / "recipes.json").read_bytes())

    def rows(name):
        with (folder / name).open(encoding="utf-8-sig", newline="") as f:
            return list(csv.DictReader(f))

    traces = {key: [] for key in recipes}
    for step in rows("steps.csv"):
        history = traces[step["case"]]
        if int(step["iteration"]) != len(history):
            raise ValueError("Missing outer iteration")
        history.append(
            {
                **{
                    k: float(step[k])
                    for k in (
                        "iteration",
                        "cl",
                        "cd",
                        "cmy",
                        "maxDispMm",
                        "maxMisesMPa",
                        "skinMisesMPa",
                        "gapMm",
                        "relativeL2",
                        "minFluidJ",
                        "forceError",
                    )
                },
                "settled": step["settled"] == "True",
            }
        )
    checks = {v["case"]: v for v in rows("checks.csv")}
    examples = []
    for row in rows("comparison.csv"):
        name = row["case"]
        check = checks[name]
        history = traces[name]
        first, last = history[0], history[-1]
        if (
            not last["settled"]
            or last["gapMm"] > 0.05
            or last["relativeL2"] > 1e-4
            or len(history) != int(row["updates"]) + 1
            or any(s["settled"] for s in history[:-1])
            or any(s["minFluidJ"] < 0.2 or s["forceError"] > 1e-9 for s in history)
            or abs(first["maxDispMm"] - float(row["initialDispMm"])) > 1e-7
            or abs(last["maxDispMm"] - float(row["maxDispMm"])) > 1e-7
            or abs(last["gapMm"] - float(check["gapMm"])) > 1e-9
            or float(check["forceRelL2"]) > 1.1e-6
            or float(check["coefficientError"]) > 1e-9
        ):
            raise ValueError("Unverified aeroelastic result " + name)
        examples.append(
            {
                "case": name,
                **recipes[name],
                "history": history,
                "forceRelL2": float(check["forceRelL2"]),
                "coefficientError": float(check["coefficientError"]),
                **{
                    k: float(row[k])
                    for k in (
                        "cells",
                        "solidCells",
                        "leftZmm",
                        "rightZmm",
                        "skinMassKg",
                        "fixedNodes",
                    )
                },
            }
        )
    if (
        len(examples) != expected
        or set(checks) != set(recipes)
        or len(recipes) != expected
        or {e["case"] for e in examples} != set(recipes)
    ):
        raise ValueError("Incomplete equilibrium study")
    (dist / "equilibrium.json").write_bytes(encode(examples))


def validation_data(root, dist):
    """Keep the sensitivity view and downloadable numerical tables in sync."""
    source = root / "examples/volume"
    relief_data(source / "relief", dist)
    equilibrium_data(source / "equilibrium", dist)

    def read(name, columns):
        with (source / name).open(encoding="utf-8-sig", newline="") as stream:
            return [
                {
                    k: (
                        row[k]
                        if k
                        in (
                            "id",
                            "case",
                            "method",
                            "wallLoad",
                            "side",
                            "source",
                            "level",
                            "configuration",
                            "flowWarning",
                            "solidWarning",
                            "flowMeshWarning",
                        )
                        else float(row[k])
                    )
                    for k in columns.split()
                }
                for row in csv.DictReader(stream)
            ]

    data = {
        "material": material_examples(source),
        "cycle": read(
            "cycle/comparison.csv",
            "increments totalSteps atLoadMm residualMm maxPlasticPct plasticVolumePct "
            "maxStressRelL2 maxForceRelL2 dissipatedJ storedJ externalWorkJ workGapPct",
        ),
        "cycleTrace": read(
            "cycle/steps.csv",
            "increments step loadFactor maxDispMm maxMisesMPa maxPlasticPct plasticVolumePct "
            "dissipatedJ strainEnergyJ relative minJ",
        ),
        "regular": read("refinement-both.csv", "id N margin lengths meanLift meanDrag maxDispMm"),
        "sphere": read("sphere.csv", "N margin CD reference difference_pct"),
        "su2": read("su2/sensitivity.csv", "case cells flowMeshWarning solidCells CL CD maxDispMm"),
        "wind": read(
            "crm/wind-tunnel.csv",
            "case source configuration nominalMach alpha measuredCL measuredCD CL CD CLerrorPct CDerrorPct",
        ),
        "vertical": read(
            "vertical/sideslip.csv",
            "case configuration mach sideslip CL CD CFy CMz maxDispMm maxMisesMPa logRho cells",
        ),
        "reflected": read(
            "vertical/reflected.csv",
            "case reflected sideslip maxDispMm maxMisesMPa misesP99MPa misesP999MPa",
        ),
        "slopes": read(
            "vertical/slopes.csv",
            "configuration CFyPerRad CMzPerRad CFyAtZero CMzAtZero CFyEvenResidual CMzEvenResidual",
        ),
        "elastic": read(
            "elastic/coupling.csv",
            "iteration innerIterations logRho minFluidJ maxFluidJ interfaceMm relativeL2 motionMaxMm CL CD CMy maxDispMm maxMisesMPa misesP99MPa settled",
        ),
        "custom": read(
            "custom/coupling.csv",
            "iteration innerIterations logRho minFluidJ maxFluidJ interfaceMm relativeL2 motionMaxMm CL CD CMy maxDispMm maxMisesMPa misesP99MPa settled",
        ),
        "twist": read(
            "tunnel/twist.csv",
            "case mach alpha repeats qPsf eta measuredDeg minimumDeg maximumDeg calculatedDeg errorDeg bendingDeg torsionDeg cut4mDeg",
        ),
        "skin": read(
            "vertical/skin.csv",
            "skinThicknessMm pressurePa youngGpa skinYoungGpa skinDensity maxDispMm maxMisesMPa skinMassKg",
        ),
        "levels": read(
            "rans/levels.csv",
            "level cells wallQuads CL CD CMy logRho logNu medianYPlus maxYPlus",
        ),
        "viscous": read("rans/comparison.csv", "method CL CD CMy"),
        "wall": json.loads((source / "rans/audit.json").read_bytes()),
        "crm": read(
            "crm/sensitivity.csv",
            "case method flowCells solidCells flowWarning solidWarning Mach qFEM_Pa CL CD maxDispMm maxMisesMPa",
        ),
    }
    (dist / "volume-comparisons.json").write_bytes(encode(data))


def model_reviews(lib):
    """Cases requiring source review even if a numerical solve converges."""
    result = {}
    for key, record in lib.catalog(archived=True).items():
        omitted = record.get("omitted", "").split("|")
        if "propSource" in lib.catalog()[key]:
            result[key] = "historical-rotor"
        elif key == "w34245527":
            result[key] = "open-frame"
        elif any(
            x.split("/")[0] in {"span", "area", "length", "width", "volume", "diameter"}
            for x in omitted
        ):
            result[key] = "excluded-dimension"
        elif lib.grade(record) == "partial":
            result[key] = "partial"
    return result


def prepare(lib, root, dist):
    module = import_module(lib.__name__ + ".volume.engine")
    cfg = import_module(lib.__name__ + ".volume.settings")
    examples = json.loads((root / "examples/volume/conditions.json").read_text())
    binary = module.BASE / "kernel.wasm"
    dist.mkdir(exist_ok=True, parents=True)
    shutil.copyfile(binary, dist / "volume.wasm")
    shutil.copyfile(module.BASE / "roe.wasm", dist / "roe.wasm")
    shutil.copyfile(module.BASE / "paired.wasm", dist / "paired.wasm")
    shutil.copyfile(module.BASE / "modes.wasm", dist / "modes.wasm")
    shutil.copyfile(module.BASE / "actuator.wasm", dist / "actuator.wasm")
    shutil.copyfile(module.BASE / "nodal.wasm", dist / "nodal.wasm")
    guide = {
        "schema": cfg.SCHEMA,
        "values": module.NAMES,
        "parts": module.PARTS,
        "fields": cfg.FIELDS,
        "choices": cfg.CHOICES,
        "integer": cfg.INTEGER,
        "defaults": cfg.DEFAULTS,
        "errors": module.ERRORS,
        "speed": cfg.SPEED,
        "interval": cfg.INTERVAL,
        "bandColumns": cfg.BAND_COLUMNS,
        "heatColumns": cfg.HEAT_COLUMNS,
        "solidColumns": cfg.FEM_COLUMNS,
        "reliefColumns": cfg.RELIEF_COLUMNS,
        "flowColumns": cfg.FLOW_COLUMNS,
        "examples": examples,
        "sha256": sha256(binary.read_bytes()).hexdigest(),
    }
    (dist / "volume.json").write_bytes(encode(guide))
    validation_data(root, dist)
    (dist / "volume-review.json").write_bytes(encode(model_reviews(lib)))
    return guide


def add(archive, name, data):
    item = ZipInfo(name, (2026, 12, 18, 0, 0, 0))
    item.compress_type = ZIP_DEFLATED
    item.external_attr = 0o100644 << 16
    archive.writestr(item, data, compresslevel=6)


def worked_files(output, z, key, record, study, guide, export):
    record["volume"] = {"schema": guide["schema"], "settings": study.inputs}
    record["volumeResult"] = study.summary()
    data = encode(record)
    # The extended cases already serve a matching input JSON. Keep the complete
    # solved JSON in the original download ZIP without copying it to Pages twice.
    if output is not None:
        (output / f"{key}.json").write_bytes(data)
    add(z, key + ".json", data)
    add(z, key + ".csv", export.histories(study).encode("utf-8-sig"))
    add(z, key + "-span.csv", export.span_csv(study).encode("utf-8-sig"))
    if study.stats["flowState"] != "off":
        add(z, key + "-skin.vtk", study.vtk("skin"))
    for kind in ("solid", "flow", "heat"):
        if kind == "flow" and study.stats["flowState"] == "external":
            continue
        if study.stats[kind + "State"] != "off":
            add(z, key + "-" + kind + ".vtk", study.vtk(kind))


def fitted_case(volume, folder, key, *, geometry=None):
    geometry = geometry or folder
    record = json.loads((folder / (key + ".json")).read_bytes())
    geo = record["geometry"]
    fitted = volume.Surface.load(
        geometry / "loads.stl",
        unit=geo["unit"],
        mass_kg=geo["massKg"],
        area_m2=geo["areaM2"],
        expected=geo["sha256"],
        pressure=record["pressure"],
        tetra=geometry / "loads.tet",
        expected_tetra=record["tetraSha256"],
    )
    params = volume.validate_volume(record["volume"])["settings"]
    return record, volume.solve(fitted, params, budget=384)


def build_transport(root, output, dist, volume, guide, export):
    folder = output / "crm"
    folder.mkdir(exist_ok=True)
    refs = {}
    with ZipFile(output / "crm-airframe.zip", "w") as z:
        for name in ("LICENSE", "VOLUME.md"):
            add(z, name, (root / name).read_bytes())
        for source in sorted((root / "examples/volume/crm").iterdir()):
            if not source.is_file() or source.name.startswith("."):
                continue
            if source.name.endswith(".vtk.gz"):
                name = source.stem
                add(z, name, gzip.decompress(source.read_bytes()))
            else:
                shutil.copyfile(source, folder / source.name)
                add(z, source.name, source.read_bytes())
        for key in CRM_FIELDS:
            record, study = fitted_case(volume, folder, key)
            integrals = json.loads((folder / (key + "-integrals.json")).read_bytes())
            for name, field in (("CL", "meanCpLift"), ("CD", "meanCpDrag")):
                if abs(study.stats[field] - integrals[name]) > 2e-6:
                    raise ValueError(
                        "Imported CRM pressure does not match the integrated CFD force"
                    )
            worked_files(None, z, key + "-run", record, study, guide, export)
            refs[key] = study.stats
    (dist / "volume-crm-reference.json").write_bytes(encode(refs))


def build_additional(root, output, dist, volume, guide, export):
    """Separate example bundles keep the original downloads and links stable."""
    refs = {}
    for directory, cases in EXTRA_FIELDS.items():
        folder = output / directory
        folder.mkdir(exist_ok=True)
        with ZipFile(output / (directory + "-airframe.zip"), "w") as z:
            for name in ("LICENSE", "VOLUME.md"):
                add(z, name, (root / name).read_bytes())
            if directory == "lateral":
                for name in ("loads.stl", "loads.tet", "mesh.json", "solid.json", "geometry.json"):
                    source = output / "crm" / name
                    shutil.copyfile(source, folder / name)
                    add(z, name, source.read_bytes())
            for source in sorted((root / "examples/volume" / directory).iterdir()):
                if not source.is_file() or source.name.startswith("."):
                    continue
                if source.name.endswith(".vtk.gz"):
                    add(z, source.stem, gzip.decompress(source.read_bytes()))
                else:
                    shutil.copyfile(source, folder / source.name)
                    add(z, source.name, source.read_bytes())
            for key in cases:
                record, study = fitted_case(volume, folder, key)
                if directory == "rans":
                    audit = json.loads((folder / "audit.json").read_bytes())
                    for name, load, pressure in (
                        ("CL", "meanLift", "meanCpLift"),
                        ("CD", "meanDrag", "meanCpDrag"),
                    ):
                        p = audit["projection"]["pressure"]["full"][name]
                        t = audit["projection"]["shear"]["full"][name]
                        if (
                            not audit["settled"]
                            or abs(study.stats[load] - p - t) > 2e-10
                            or abs(study.stats[pressure] - p) > 2e-10
                        ):
                            raise ValueError("RANS force transfer mismatch")
                    body = volume.Surface.load(
                        folder / "loads.stl",
                        area_m2=record["geometry"]["areaM2"],
                        expected=record["geometry"]["sha256"],
                        pressure=record["pressure"],
                        tetra=folder / "loads.tet",
                        expected_tetra=record["tetraSha256"],
                    )
                    baseline = volume.solve(
                        body, dict(study.inputs, wallLoad="pressure"), budget=384
                    )
                    refs["pressureOnly"] = baseline.stats
                    worked_files(None, z, "pressure-only", record.copy(), baseline, guide, export)
                else:
                    if directory in ("elastic", "custom"):
                        sequence = json.loads((folder / "iterations.json").read_bytes())
                        if (
                            not sequence[-1]["settled"]
                            or sequence[-1]["recipeSHA256"]
                            != sha256((folder / (key + ".json")).read_bytes()).hexdigest()
                            or abs(study.stats["maxDispMm"] - sequence[-1]["solid"]["maxDispMm"])
                            > 1e-5
                        ):
                            raise ValueError(
                                "Final displacement does not match the aeroelastic case"
                            )
                    integrals = json.loads((folder / (key + "-integrals.json")).read_bytes())
                    for name, field in (("CL", "meanLift"), ("CD", "meanDrag")):
                        if abs(study.stats[field] - integrals[name]) > 2e-6:
                            raise ValueError("Euler force transfer mismatch")
                worked_files(None, z, key + "-run", record, study, guide, export)
                refs[key] = study.stats
    build_skin(root, output, volume, guide, export, refs)
    (dist / "volume-extended-reference.json").write_bytes(encode(refs))


def build_skin(root, output, volume, guide, export, refs):
    """Two full FEM replays, with the same pressure loading and different skins."""
    from scripts.benchmark_skin import run

    folder = output / "vertical"
    with (folder / "skin.csv").open(encoding="utf-8-sig", newline="") as f:
        samples = {float(r["skinThicknessMm"]): r for r in csv.DictReader(f)}
    with ZipFile(output / "skin-airframe.zip", "w") as z:
        for name in ("LICENSE", "VOLUME.md"):
            add(z, name, (root / name).read_bytes())
        for name in (
            "README.md",
            "skin.csv",
            "loads.stl",
            "loads.tet",
            "geometry.json",
            "solid.json",
            "fin85p.json",
        ):
            add(z, name, (folder / name).read_bytes())
        for key, thickness in (("bare", 0), ("bonded", 2)):
            record, study = run(thickness, folder)
            row = samples[thickness]
            for k in ("maxDispMm", "maxMisesMPa", "skinMassKg", "strainEnergyJ"):
                if abs(study.stats[k] - float(row[k])) > 2e-6 * max(1, abs(study.stats[k])):
                    raise ValueError(f"Skin study mismatch {key} {k}")
            refs[key] = study.stats
            worked_files(None, z, key + "-run", record, study, guide, export)


def paired_examples(root, dist, output):
    src = root / "examples/volume/paired/comparison.csv"
    with src.open(encoding="utf-8", newline="") as f:
        table = list(csv.DictReader(f))
    names = ("box", "bwb", "evlift", "solar", "freya", "oa-a320")
    expected = [(key, n) for key in names for n in (32, 48, 64)]
    if [(a["key"], int(a["resolution"])) for a in table] != expected:
        raise ValueError("Missing paired grid study")
    data = []
    for a in table:
        row = {
            k: float(a[k])
            for k in (
                "resolution",
                "fluidCells",
                "solidCells",
                "volumeDifferencePct",
                "pitchM",
                "cl",
                "cd",
                "maxDispMm",
                "maxMisesMPa",
                "initialDispMm",
                "initialCD",
                "projectedCD",
                "su2CD",
                "dCL",
                "cpRms",
                "steps",
                "gapMm",
            )
        }
        if (
            float(a["forceError"]) > 1e-9
            or row["gapMm"] > 0.05
            or float(a["relativeL2"]) > 1e-4
            or float(a["su2LogRho"]) > -9
        ):
            raise ValueError("Unsettled coupled or independent solve")
        data.append(dict(row, key=a["key"], gridSHA256=a["gridSHA256"]))
    (dist / "paired-comparisons.json").write_bytes(encode(data))
    (output / "paired").mkdir(exist_ok=True)
    shutil.copyfile(src, output / "paired/comparison.csv")
    controls = src.with_name("domain.csv")
    with controls.open(encoding="utf-8", newline="") as f:
        domains = list(csv.DictReader(f))
    if [(r["key"], int(r["domainScale"])) for r in domains] != [
        (key, s) for key in ("box", "bwb") for s in (4, 8, 16)
    ]:
        raise ValueError("Incomplete domain study")
    for r in domains:
        base = next(a for a in table if a["key"] == r["key"] and a["resolution"] == "32")
        if r["tetraSHA256"] != base["tetraSHA256"] or r["resolution"] != base["resolution"]:
            raise ValueError("The farfield controls must preserve the solid mesh")
    (dist / "paired-domains.json").write_bytes(
        encode(
            [
                dict(
                    key=r["key"],
                    **{k: float(r[k]) for k in ("domainScale", "halfWidthM", "maxDispMm", "cd")},
                )
                for r in domains
            ]
        )
    )
    shutil.copyfile(controls, output / "paired/domain.csv")


def euler_examples(src, dist):
    """Bind each independently integrated SU2 reference to one Euler + FEM solve."""

    def read(name):
        with (src / name).open(encoding="utf-8-sig", newline="") as f:
            return list(csv.DictReader(f))

    paired = {(r["case"], r["method"]): r for r in read("su2.csv")}
    studies = []
    for row in read("comparison.csv"):
        case, method = row["case"], row["method"]
        match = paired.pop((case, method))
        if row["settled"] != "True" or float(match["su2LogRho"]) > -9:
            raise ValueError("Only settled Euler studies can be compared")
        fields = (
            "mach",
            "angle",
            "sideslip",
            "cl",
            "cd",
            "cmy",
            "maxDispMm",
            "maxMisesMPa",
            "pressureGap",
        )
        extra = ("su2CL", "su2CD", "su2CMy", "cpRms", "cpMax")
        info = {
            "case": case,
            "method": method,
            "cells": int(row["cells"]),
            "steps": int(row["iteration"]),
        }
        info.update({k: float(row[k]) for k in fields})
        info.update({k: float(match[k]) for k in extra})
        for local, ref in (("cl", "CL"), ("cd", "CD"), ("cmy", "CMy")):
            if abs(info[local] - info["su2" + ref] - float(match["d" + ref])) > 1e-12:
                raise ValueError("Inconsistent Euler baseline")
        studies.append(info)
    if paired or len(studies) != 21:
        raise ValueError("Incomplete Euler comparisons")
    (dist / "euler-comparisons.json").write_bytes(encode(studies))


def publish_euler(lib, root, dist, output):
    """Only the input grids are needed to compute a new flow in the browser."""
    e = import_module(lib.__name__ + ".volume.euler")
    src = root / "examples/volume"
    euler_examples(src / "euler", dist)
    dest = output / "euler"
    dest.mkdir(exist_ok=True, parents=True)
    catalog = {}
    definitions = {
        "body": ("su2", "loads", 0.35, 6, 3),
        "bwb": ("custom", "bwb35", 0.35, 5, 0),
        "crm": ("crm", "crm85", 0.85, 2.5, 0),
        "fin": ("vertical", "fin85", 0.85, 2.5, 0),
    }
    with ZipFile(output / "euler-airframe.zip", "w") as z:
        for name in ("LICENSE", "VOLUME.md"):
            add(z, name, (root / name).read_bytes())
        for f in sorted((src / "euler").iterdir()):
            if f.is_file() and f.suffix in (".csv", ".md", ".eg3", ".json"):
                data = f.read_bytes()
                add(z, f.name, data)
                (dest / f.name).write_bytes(data)
        for key, (path, case, mach, angle, sideslip) in definitions.items():
            folder = src / path
            raw = (dest / (key + ".eg3")).read_bytes()
            magic, n, t, b, f, area, length, *extra = e.HEADER.unpack_from(raw)
            stl = (folder / "loads.stl").read_bytes()
            tet = (folder / "loads.tet").read_bytes()
            digest = sha256(stl).digest()
            if (
                magic != e.MAGIC
                or len(raw) != 96 + n * 24 + t * 16 + b * 12 + f * 4
                or extra[-1] != digest
                or tet[8:40] != digest
            ):
                raise ValueError("Euler and structural surfaces differ")
            add(z, key + "/loads.stl", stl)
            add(z, key + "/loads.tet", tet)
            catalog[key] = {
                "path": path,
                "case": case,
                "nodes": n,
                "cells": t,
                "faces": b,
                "mach": mach,
                "angle": angle,
                "sideslip": sideslip,
                "area": area,
                "length": length,
                "sha256": sha256(raw).hexdigest(),
                "surface": digest.hex(),
                "solid": sha256(tet).hexdigest(),
            }
    meta = {
        "grids": catalog,
        "columns": e.COLUMNS,
        "cap": e.MAX_STEPS,
        "methods": e.METHODS,
        "wall": e.EULER_METHODS,
        "kernelSHA256": sha256((e.BASE / "roe.wasm").read_bytes()).hexdigest(),
    }
    (dist / "euler.json").write_bytes(encode(meta))


def build_volume(lib, root, dist, public):
    from .pack_wingbox import build as build_wingbox

    guide = prepare(lib, root, dist)
    volume = import_module(lib.__name__ + ".volume")
    export = import_module(lib.__name__ + ".volume.export")
    cli = import_module(lib.__name__ + ".__main__")
    output = public / "examples" / "volume"
    output.mkdir(exist_ok=True, parents=True)
    publish_fields(root, dist, output)
    publish_euler(lib, root, dist, output)
    paired_examples(root, dist, output)
    snapshot = root / "examples/volume/baselines.json"
    batch = json.loads(snapshot.read_text(encoding="utf-8"))
    if (
        batch["schema"] != "volume-batch/1"
        or [row[0] for row in batch["all"]] != list(lib.catalog())
        or [row[0] for row in batch["table6"]] != list(range(600))
        or any(
            [row[:2] for row in batch[k]] != [row[:2] for row in batch[k + "_5L"]]
            for k in ("all", "table6")
        )
    ):
        raise ValueError("3D screening snapshot no longer matches the catalog")
    from .survey_web import publish as publish_survey

    survey = root / "examples/volume/prisms/survey"
    batch["survey"] = publish_survey(lib, survey, output, dist)
    (output / snapshot.name).write_bytes(encode(batch))
    summaries = {}
    with ZipFile(output / "volume-examples.zip", "w") as z:
        for f in (
            "VOLUME.md",
            "LICENSE",
            "examples/volume/conditions.json",
            "examples/volume/README.md",
        ):
            add(z, Path(f).name, (root / f).read_bytes())
        relief = output / "relief"
        relief.mkdir(exist_ok=True, parents=True)
        for name in ("README.md", "comparison.csv", "sections.csv", "checks.csv", "recipes.json"):
            file = root / "examples/volume/relief" / name
            shutil.copyfile(file, relief / name)
            add(z, "relief/" + name, file.read_bytes())
        coupled = output / "equilibrium"
        coupled.mkdir(exist_ok=True, parents=True)
        for name in ("README.md", "comparison.csv", "checks.csv", "steps.csv", "recipes.json"):
            file = root / "examples/volume/equilibrium" / name
            shutil.copyfile(file, coupled / name)
            add(z, "equilibrium/" + name, file.read_bytes())
        cycle = output / "cycle"
        cycle.mkdir(exist_ok=True, parents=True)
        for name in ("README.md", "comparison.csv", "steps.csv", "checks.csv"):
            file = root / "examples/volume/cycle" / name
            shutil.copyfile(file, cycle / name)
            add(z, "cycle/" + name, file.read_bytes())
        material = output / "material"
        material.mkdir(exist_ok=True, parents=True)
        for f in sorted((root / "examples/volume/material").iterdir()):
            if f.is_file() and f.suffix in (".csv", ".md", ".json"):
                shutil.copyfile(f, material / f.name)
                add(z, "material/" + f.name, f.read_bytes())
        for key, changes in guide["examples"].items():
            record = cli.report({"plastic": "box", "finite": "box", "heat": "evlift"}.get(key, key))
            study = volume.solve(record["design"], changes)
            worked_files(output, z, key, record, study, guide, export)
            summaries[key] = study.stats
        for name in ("lifting-body.stl", "lifting-body.json", "refinement-both.csv", "sphere.csv"):
            source = root / "examples/volume" / name
            if source.is_file():
                shutil.copyfile(source, output / name)
                add(z, name, source.read_bytes())
        record = json.loads((output / "lifting-body.json").read_bytes())
        geo = record["geometry"]
        local = volume.Surface.load(
            output / "lifting-body.stl",
            unit=geo["unit"],
            mass_kg=geo["massKg"],
            area_m2=geo["areaM2"],
            expected=geo["sha256"],
        )
        study = volume.solve(local, volume.validate_volume(record["volume"])["settings"])
        worked_files(output, z, "lifting-body-run", record, study, guide, export)
        (dist / "volume-stl-reference.json").write_bytes(encode(study.stats))
        folder = output / "su2"
        folder.mkdir(exist_ok=True)
        for source in sorted((root / "examples/volume/su2").glob("*")):
            if not source.is_file() or source.name.startswith("."):
                continue
            if source.name.endswith(".vtk.gz"):
                add(z, "su2/" + source.stem, gzip.decompress(source.read_bytes()))
            else:
                shutil.copyfile(source, folder / source.name)
                add(z, "su2/" + source.name, source.read_bytes())
        record, study = fitted_case(volume, folder, "loads")
        worked_files(output, z, "su2/fitted-run", record, study, guide, export)
        (dist / "volume-fitted-reference.json").write_bytes(encode(study.stats))
    (dist / "volume-reference.json").write_bytes(encode(summaries))
    build_transport(root, output, dist, volume, guide, export)
    build_additional(root, output, dist, volume, guide, export)
    build_wingbox(root, output, dist, add)
    with ZipFile(output / "tunnel-airframe.zip", "w") as archive:
        for name in ("LICENSE", "VOLUME.md"):
            add(archive, name, (root / name).read_bytes())
        tables = output / "tunnel"
        tables.mkdir(exist_ok=True)
        for name in (
            "README.md",
            "twist.csv",
            "readings.csv",
            "resultants.csv",
            "verification.csv",
        ):
            source = root / "examples/volume/tunnel" / name
            shutil.copyfile(source, tables / name)
            add(archive, name, source.read_bytes())


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    lib = import_module(("iaea" if (root / "iaea").is_dir() else "aircraftplot") + ".creative")
    build_volume(lib, root, root / "web/src/generated", root / "web/public")
