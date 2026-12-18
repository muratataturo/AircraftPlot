"""Validate the two full 3D runs and build a portable data and source archive.

Run after 'creative.volume.screen' on the catalog and on Table 6 at N=24.
The site directory is only modified with --site. No web build is needed.
"""

import argparse
import csv
import importlib
import io
import json
import math
import struct
from collections import Counter
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

from .volume_web import add, model_reviews

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
VERSION = "1.4.0"

# These four tables were integrated by the 1.3.0 HEX8/D3Q19 implementation.
# Record the actual integration engine separately from the bundled engine,
# which also supports additional TET4 boundary conditions.
REFERENCE_TABLES = {
    "all": "298597632b46572104f0158bf2a5ff459b0b7d621e7d8014020733090a768069",
    "table6": "6ad0fc0c2309c9429ec4be5906536b6deeeff80b8b12b28b521bad4035af4594",
    "all_5L": "6124f61c363c568ee0af1575b594783e767e1d31bafce4dc4104197c07639a5f",
    "table6_5L": "fc94fd609786f53eef54f0bae62591732be13e071bac3069df20b1392c20f23a",
}

lib = importlib.import_module(PACKAGE + ".creative")
bulk = importlib.import_module(lib.__name__ + ".volume.screen")
engine = importlib.import_module(lib.__name__ + ".volume.engine")
STATES = ("flowState", "coupledState", "verticalState")
SUMMARY_FIELDS = [
    "solidCells",
    "meanLift",
    "meanDrag",
    "coupled_maxDispMm",
    "coupled_maxMisesMPa",
    "vertical_maxDispMm",
    "vertical_maxMisesMPa",
    "flowResidual",
    "blockage",
    "maxMach",
    "maxDensityChange",
]
HEADER = ["id", "shape", "flowState", "coupledState", "verticalState", *SUMMARY_FIELDS]
BINARY_MASK = bytes([0] + [1] * 255)


def grid_hash(design):
    """Occupancy includes grid dimensions but ignores length scale and part labels."""
    model = engine.Kernel()
    info = model.mesh(engine.facets(design), 24, 0.375)
    dims = struct.pack("<3I", *(int(info[k]) for k in ("nx", "ny", "nz")))
    mask = model.read(info["ptrMask"], "B", info["gridCells"]).tobytes().translate(BINARY_MASK)
    return sha256(dims + mask).hexdigest(), info


def compare(value, expected):
    if isinstance(expected, str):
        return value == bulk._plain(expected)
    return math.isclose(float(value), expected, rel_tol=2e-12, abs_tol=1e-14)


def inspect(row, case, lengths=2.5):
    index, key, design, resolution = case
    record = lib.catalog()[key]
    inputs = bulk.settings({"resolution": resolution, "lengths": lengths})
    expected = {
        "id": key,
        "index": index,
        "origin": record["origin"],
        "name": record["name"],
        "source": lib.reference(record),
        "coverage": lib.grade(record),
        **{"design_" + k: x for k, x in design.items()},
        **{"input_" + k: inputs[k] for k in bulk.BULK_INPUTS},
    }
    if None in row or None in row.values():
        raise ValueError(f"Damaged row {index}")
    for k, value in expected.items():
        if not compare(row[k], value):
            raise ValueError(f"{index} {key} unexpected {k}")
    for col, value in row.items():
        if col not in expected and col not in STATES and value and not math.isfinite(float(value)):
            raise ValueError(f"{key} non-finite {col}")
    if not all(row[k] for k in STATES):
        raise ValueError(f"No status for {key}")
    if row["flowState"] in ("settled", "snapshot") and (
        any(not row[k] for k in bulk.FLOW) or float(row["samples"]) != round(40 * lengths)
    ):
        raise ValueError(f"Missing CFD samples for {key}")
    for prefix in ("coupled", "vertical"):
        if row[prefix + "State"] != "converged":
            continue
        stats = {k: float(row[prefix + "_" + k]) for k in bulk.SOLID}
        if (
            stats["relative"] > inputs["tolerance"]
            or stats["minJ"] <= 0
            or stats["step"] != inputs["steps"]
        ):
            raise ValueError(f"Invalid equilibrium at {key}")
        if prefix == "vertical" and not math.isclose(
            stats["fz"], design["mass"] * 9.80665 * inputs["gLoad"], rel_tol=1e-9
        ):
            raise ValueError(f"Wrong total vertical force at {key}")


def compact(x):
    return float(f"{float(x):.8g}") if x else None


def check(source, path, shapes, signatures, baseline=None):
    extended = baseline is not None
    lengths = 5.0 if extended else 2.5
    prior = (
        csv.DictReader(io.StringIO(baseline.decode("utf-8-sig"), newline="")) if extended else None
    )
    raw = path.read_bytes()
    text = io.StringIO(raw.decode("utf-8-sig"), newline="")
    rows = csv.DictReader(text)
    status = {k: Counter() for k in STATES}
    unique = set()
    compact_rows = []
    for row, case in zip(rows, bulk.cases(source, 24), strict=True):
        i, key, d, _ = case
        inspect(row, case, lengths)
        if extended:
            original = next(prior)
            for k in [*bulk.GRID, *("vertical_" + v for v in bulk.SOLID)]:
                if row[k] != original[k] and not (
                    row[k] and original[k] and compare(row[k], float(original[k]))
                ):
                    raise ValueError(f"Static mesh or load changed at {i}/{key} {k}")
            shape = shapes[i]
        else:
            digest, a = grid_hash(d)
            for k in bulk.GRID:
                if row[k] and not compare(row[k], a[k]):
                    raise ValueError(f"Grid at {key} cannot be reproduced")
            shape = shapes.setdefault(digest, len(shapes) + 1)
            signatures.writerow([source, i, key, shape, digest])
        unique.add(shape)
        for col in STATES:
            status[col][row[col]] += 1
        compact_rows.append(
            [
                i if source == "table6" else key,
                shape,
                *[
                    row[k]
                    if row[k] not in ("snapshot", "settled", "converged")
                    else {"snapshot": 0, "settled": 1, "converged": 1}[row[k]]
                    for k in STATES
                ],
                *[compact(row[k]) for k in SUMMARY_FIELDS],
            ]
        )
        if (i + 1) % 1000 == 0:
            print(source, i + 1, "checked", flush=True)
    status.update(
        records=len(compact_rows), distinctGrids=len(unique), sha256=sha256(raw).hexdigest()
    )
    print(source, status, flush=True)
    return raw, status, compact_rows


def encode_screen(data):
    # One row per line to keep the generated snapshot easy to inspect and diff.
    def encode(x):
        return json.dumps(x, allow_nan=False, ensure_ascii=False, separators=(",", ":"))

    lines = ['{"schema":"volume-batch/1","fields":' + encode(HEADER)]
    for key in data:
        lines.append(',"' + key + '":[\n' + ",\n".join(encode(row) for row in data[key]) + "\n]")
    return ("".join(lines) + "}\n").encode("utf-8")


def package(directory, extended, output, site=False):
    shapes = {}
    buffer = io.StringIO(newline="")
    signatures = csv.writer(buffer)
    signatures.writerow(["collection", "index", "id", "shape", "occupancy_sha256"])
    raw, states, short = {}, {}, {}
    for source, name in (("all", "aircraft-3d.csv"), ("table6", "box-600-3d.csv")):
        raw[name], states[source], short[source] = check(
            source, directory / name, shapes, signatures
        )
        refs = [row[1] for row in short[source]]
        later = name.replace(".csv", "-5L.csv")
        raw[later], states[source + "_5L"], short[source + "_5L"] = check(
            source, extended / name, refs, None, baseline=raw[name]
        )
    if len(short["all"]) != len(lib.catalog()) or len(short["table6"]) != 600:
        raise ValueError("Incomplete batch")
    raw["grid-signatures.csv"] = buffer.getvalue().encode("utf-8-sig")
    reviews = model_reviews(lib)
    report = io.StringIO(newline="")
    writer = csv.writer(report)
    writer.writerow(["id", "review", "omitted", "source"])
    for key, reason in reviews.items():
        item = lib.catalog()[key]
        writer.writerow([key, reason, item.get("omitted", ""), lib.reference(item)])
    raw["model-review.csv"] = report.getvalue().encode("utf-8-sig")
    states["modelReview"] = dict(Counter(reviews.values()))
    payload = encode_screen(short)
    if site:
        (ROOT / "examples/volume/baselines.json").write_bytes(payload)
    states.update(
        gridResolution=24,
        kernelSHA256=sha256((engine.BASE / "kernel.wasm").read_bytes()).hexdigest(),
    )
    if all(states[k]["sha256"] == digest for k, digest in REFERENCE_TABLES.items()):
        states["screeningKernelSHA256"] = (
            "bfd76dd06afa67e0e851f7c922238c9371d40b8150a945df2d1420684d726c98"
        )
        states["screeningVersion"] = "1.3.0"
    raw["states.json"] = (json.dumps(states, sort_keys=True, indent=2) + "\n").encode()
    output.mkdir(exist_ok=True, parents=True)
    path = output / f"aircraft-3d-{VERSION}.zip"
    with ZipFile(path, "w") as z:
        for name, data in raw.items():
            add(z, name, data)
        for name in ("VOLUME.md", "ENGINEERING.md", "CREATIVE.md", "LICENSE"):
            add(z, name, (ROOT / name).read_bytes())
        for name in ("SOURCES.md", "FAST-LICENSE.txt", "GPL-3.0.txt"):
            add(z, name, (lib.DATA / name).read_bytes())
        for folder, patterns in (
            (lib.DATA, ["*.json", "*.txt", "*.md"]),
            (lib.DATA.parent, ["*.py"]),
            (lib.DATA.parent / "engineering", ["*.py"]),
            (engine.BASE, ["*.py", "*.h", "*.c", "*.def", "*.wasm"]),
            (engine.BASE / "rans", ["*.py"]),
            (engine.BASE / "wingbox", ["*.py"]),
            (ROOT / "scripts/sources", ["*.py", "*.md", "*.xlsx", "*.zip"]),
            (
                ROOT / "scripts",
                [
                    "build_volume.py",
                    "volume_web.py",
                    "pack_flow.py",
                    "package_volume.py",
                    "benchmark_crm.py",
                    "benchmark_euler.py",
                    "benchmark_material.py",
                    "compare_euler.py",
                    "package_euler.py",
                    "benchmark_fin.py",
                    "benchmark_rans.py",
                    "benchmark_skin.py",
                    "benchmark_elastic.py",
                    "benchmark_tunnel.py",
                    "benchmark_wingbox.py",
                    "pack_wingbox.py",
                    "check_lateral.py",
                    "package_research.py",
                    "package_su2.py",
                    "verify_volume.py",
                    "example_surface.py",
                ],
            ),
            (ROOT / "tests", ["test_volume.py", "test_wingbox.py", "test_euler.py"]),
            (
                ROOT / "examples/volume/su2",
                ["*.json", "*.stl", "*.tet", "*.cfg", "*.csv", "*.md", "*.vtk.gz"],
            ),
            (
                ROOT / "examples/volume/crm",
                ["*.json", "*.stl", "*.tet", "*.cfg", "*.csv", "*.md", "*.vtk.gz"],
            ),
            *(
                (
                    ROOT / "examples/volume" / folder,
                    [
                        "*.json",
                        "*.stl",
                        "*.tet",
                        "*.cfg",
                        "*.csv",
                        "*.md",
                        "*.vtk.gz",
                        "*.csv.gz",
                        "*.eg3",
                    ],
                )
                for folder in (
                    "vertical",
                    "lateral",
                    "rans",
                    "elastic",
                    "wingbox",
                    "tunnel",
                    "euler",
                    "custom",
                    "material",
                )
            ),
            (
                ROOT / "examples/volume",
                ["conditions.json", "lifting-body.json", "*.stl", "*.md", "*.csv"],
            ),
        ):
            for pattern in patterns:
                for file in sorted(folder.glob(pattern)):
                    add(z, file.relative_to(ROOT).as_posix(), file.read_bytes())
        add(z, "examples/volume/baselines.json", payload)
        add(
            z,
            "README.md",
            (
                f"# Creative Mode · Full airframe 3D · {VERSION}\n\n"
                "機体カタログの全設計案を aircraft-3d.csv、箱翼の600案を box-600-3d.csv に収録。"
                "末尾が -5L.csv の表は流れの計算時間を2倍にしています。条件と列の定義は VOLUME.md を参照してください。登録件数には派生型、重複、仮定を補った案が含まれ、"
                "同一の格子形状になる例があります。grid-signatures.csv は最長辺24分割での格子の比較用です。"
                "実機の製造、認証、運航、安全判断には使えません。\n\n"
                "The optional screeningVersion and screeningKernelSHA256 in states.json identify "
                "the earlier calculation of unchanged HEX8 and D3Q19 tables. The kernelSHA256 "
                "entry identifies the code included here. TET4 and beam studies are in examples/volume.\n\n"
                "The catalog and the 600 Table 6 variants use separate zero-based indices. "
                "The -5L.csv tables double the flow duration from 2.5 to 5 convective times. Check flowState, coupledState and verticalState. Snapshots remain time dependent. "
                "Pressure transfer and distributed 2 g load are two independent equilibria. "
                "Check model-review.csv for partial inputs, excluded dimensions and unsupported open frames. "
                "Geometries and material assumptions are illustrative. Missing values are blank. "
                "See VOLUME.md and retain all data credits and terms in SOURCES.md.\n\n"
                "Python 3.11+ from this directory. Reproduce a row or a range without downloading aircraft data.\n\n"
                "\x60\x60\x60sh\npython -m pip install wasmtime==51.0.0\n"
                f"python -m {PACKAGE}.creative.volume bwb --mode coupled --grid 24 --vtk bwb\n"
                f"python -m {PACKAGE}.creative.volume.screen sample.csv --start 0 --limit 5\n"
                f"python -m {PACKAGE}.creative.volume.screen trial.csv --source table6 --limit 1\n"
                "\x60\x60\x60\n"
            ).encode(),
        )
    print(path)
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("extended", type=Path, help="Second run with --lengths 5")
    parser.add_argument("output", type=Path)
    parser.add_argument("--site", action="store_true", help="Also write the compact site dataset")
    args = parser.parse_args()
    package(args.directory, args.extended, args.output, args.site)
