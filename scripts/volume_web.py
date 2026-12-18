"""Expose the same compiled numerical module, input schema and worked solutions."""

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


def build_volume(lib, root, dist, public):
    guide = prepare(lib, root, dist)
    volume = import_module(lib.__name__ + ".volume")
    export = import_module(lib.__name__ + ".volume.export")
    cli = import_module(lib.__name__ + ".__main__")
    output = public / "examples" / "volume"
    output.mkdir(exist_ok=True, parents=True)
    snapshot = root / "examples/volume/baselines.json"
    if snapshot.exists():
        batch = json.loads(snapshot.read_text(encoding="utf-8"))
        if (
            batch["schema"] != "volume-batch/1"
            or [row[0] for row in batch["all"]] != list(lib.catalog())
            or [row[0] for row in batch["table6"]] != list(range(600))
            or any(
                [row[:2] for row in batch[k]] != [row[:2] for row in batch[k + "_5L"]]
                for k in ("all", "table6")
                if k == "table6" or batch[k + "_5L"]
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
            shutil.copyfile(source, folder / source.name)
            add(z, "su2/" + source.name, source.read_bytes())
        record = json.loads((folder / "loads.json").read_bytes())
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
        study = volume.solve(fitted, volume.validate_volume(record["volume"])["settings"])
        worked_files(output, z, "su2/fitted-run", record, study, guide, export)
        (dist / "volume-fitted-reference.json").write_bytes(encode(study.stats))
    (dist / "volume-reference.json").write_bytes(encode(summaries))


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    lib = import_module(("iaea" if (root / "iaea").is_dir() else "aircraftplot") + ".creative")
    build_volume(lib, root, root / "web/src/generated", root / "web/public")
