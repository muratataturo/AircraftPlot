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


def publish_fields(root, dist, output):
    refs = {}
    studies = {"su2": "su2/flow", **{k: "crm/" + v for k, v in CRM_FIELDS.items()}}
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
            or (case in ("crm35m", "crm85m")) != (record["pressure"].get("method") == "roe-muscl")
            or record["pressure"]["cells"] != info["cells"]
            or record["pressure"]["mach"] != info["mach"]
            or record["geometry"]["sha256"] != info["surface"]
        ):
            raise ValueError("VTK field is attached to another study")
        dest = output / (stem + ".vtk")
        dest.parent.mkdir(exist_ok=True, parents=True)
        dest.write_bytes(vtk)
        refs[case] = dict(info, url="./examples/volume/" + stem + ".vtk")
    (dist / "volume-fields.json").write_bytes(encode(refs))


def validation_data(root, dist):
    """Keep the sensitivity view and downloadable numerical tables in sync."""
    source = root / "examples/volume"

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
                            "source",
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
        "regular": read("refinement-both.csv", "id N margin lengths meanLift meanDrag maxDispMm"),
        "sphere": read("sphere.csv", "N margin CD reference difference_pct"),
        "su2": read("su2/sensitivity.csv", "case cells flowMeshWarning solidCells CL CD maxDispMm"),
        "wind": read(
            "crm/wind-tunnel.csv",
            "case source configuration nominalMach alpha measuredCL measuredCD CL CD CLerrorPct CDerrorPct",
        ),
        "crm": read(
            "crm/sensitivity.csv",
            "case method flowCells solidCells flowWarning solidWarning Mach qFEM_Pa CL CD maxDispMm maxMisesMPa",
        ),
    }
    (dist / "volume-comparisons.json").write_bytes(encode(data))


def model_reviews(lib):
    """Cases requiring source review even if a numerical solve converges."""
    result = {}
    for key, record in lib.catalog().items():
        omitted = record.get("omitted", "").split("|")
        if key == "w34245527":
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


def fitted_case(volume, folder, key):
    record = json.loads((folder / (key + ".json")).read_bytes())
    geo = record["geometry"]
    fitted = volume.Surface.load(
        folder / "loads.stl",
        unit=geo["unit"],
        mass_kg=geo["massKg"],
        area_m2=geo["areaM2"],
        expected=geo["sha256"],
        pressure=record["pressure"],
        tetra=folder / "loads.tet",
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
                add(z, name, (folder / name).read_bytes())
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
            worked_files(folder, z, key + "-run", record, study, guide, export)
            refs[key] = study.stats
    (dist / "volume-crm-reference.json").write_bytes(encode(refs))


def build_volume(lib, root, dist, public):
    guide = prepare(lib, root, dist)
    volume = import_module(lib.__name__ + ".volume")
    export = import_module(lib.__name__ + ".volume.export")
    cli = import_module(lib.__name__ + ".__main__")
    output = public / "examples" / "volume"
    output.mkdir(exist_ok=True, parents=True)
    publish_fields(root, dist, output)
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
    shutil.copyfile(snapshot, output / snapshot.name)
    summaries = {}
    with ZipFile(output / "volume-examples.zip", "w") as z:
        for f in (
            "VOLUME.md",
            "LICENSE",
            "examples/volume/conditions.json",
            "examples/volume/README.md",
        ):
            add(z, Path(f).name, (root / f).read_bytes())
        for key, changes in guide["examples"].items():
            record = cli.report({"plastic": "box", "heat": "evlift"}.get(key, key))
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
                add(z, "su2/" + source.stem, (folder / source.stem).read_bytes())
            else:
                shutil.copyfile(source, folder / source.name)
                add(z, "su2/" + source.name, source.read_bytes())
        record, study = fitted_case(volume, folder, "loads")
        worked_files(output, z, "su2/fitted-run", record, study, guide, export)
        (dist / "volume-fitted-reference.json").write_bytes(encode(study.stats))
    (dist / "volume-reference.json").write_bytes(encode(summaries))
    build_transport(root, output, dist, volume, guide, export)


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    lib = import_module(("iaea" if (root / "iaea").is_dir() else "aircraftplot") + ".creative")
    build_volume(lib, root, root / "web/src/generated", root / "web/public")
