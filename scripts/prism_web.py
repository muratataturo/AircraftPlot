"""Validate and publish worked full-span SA cases. Requires only the standard library."""

import csv
import gzip
import json
import math
import re
import struct
from hashlib import sha256
from importlib import import_module
from shutil import copyfile
from zipfile import ZipFile

from . import (
    electric_cruise,
    flutter_web,
    lift_web,
    prism_levels,
    pulse_web,
    vibration_test,
    wall_heat_web,
)


def read(path):
    return json.loads(path.read_bytes())


def sha(path):
    return sha256(path.read_bytes()).hexdigest()


def check_balance(study, audit):
    """Require every signed force and moment, including the lateral components."""
    for name, value in audit["full"].items():
        parts = sum(audit[k][name] for k in ("pressureFull", "shearFull", "normalViscousFull"))
        halves = sum(audit["sideLoads"][k][name] for k in ("negativeY", "positiveY"))
        if not (abs(parts - value) <= 2e-8 and abs(halves - value) <= 2e-8):
            raise ValueError(f"Wall components do not add to {name}")
    for mode, result in study["parts"].items():
        if not (
            result["minJ"] > 0
            and 0 <= result["relative"] <= 1e-7
            and all(math.isfinite(value) for value in result.values())
        ):
            raise ValueError("Structural solve did not converge")
        parts = ["pressureFull"]
        if mode != "pressure":
            parts.append("shearFull")
        if mode == "total":
            parts.append("normalViscousFull")
        for stat, k in (("meanLift", "CL"), ("meanDrag", "CD"), ("meanSide", "CSF")):
            if not abs(result[stat] - sum(audit[p][k] for p in parts)) <= 2e-8:
                raise ValueError(f"{mode} load and {stat} differ")


def reference_hash(raw):
    """Redo case.reference using just struct, including rounded STL normals."""
    header = struct.Struct("<8s4I5d32s")
    magic, n, cells, faces, far, *_ = header.unpack_from(raw)
    start = header.size + 24 * n + 16 * cells
    if (
        magic != b"AEROEUL1"
        or len(raw) != start + 12 * faces + 4 * far
        or n > 100000
        or faces > 150000
    ):
        raise ValueError("Invalid reference grid")
    updated = bytearray(raw)
    nodes = {}
    wall = sha256(
        b"Creative Mode - SU2 pressure interface / m".ljust(80, b" ") + struct.pack("<I", faces)
    )
    for pos in range(start, start + 12 * faces, 12):
        ids = struct.unpack_from("<3I", raw, pos)
        for j in ids:
            if j >= n:
                raise ValueError("Invalid wall point")
            if j not in nodes:
                offset = header.size + 24 * j
                xyz = struct.unpack_from("<3d", raw, offset)
                point = struct.unpack("<3f", struct.pack("<3f", *xyz))
                struct.pack_into("<3d", updated, offset, *point)
                nodes[j] = point
        a, b, c = (nodes[k] for k in ids)
        u, v = ([p[k] - a[k] for k in range(3)] for p in (b, c))
        x = u[1] * v[2] - u[2] * v[1]
        y = u[2] * v[0] - u[0] * v[2]
        z = u[0] * v[1] - u[1] * v[0]
        m = math.sqrt(x * x + y * y + z * z)
        if not m > 0:
            raise ValueError("Invalid reference face")
        wall.update(struct.pack("<12fH", x / m, y / m, z / m, *a, *b, *c, 0))
    updated[64:96] = wall.digest()
    return sha256(updated).hexdigest()


def check_outer(folder, audit, study, outer):
    """Cross-check the public input archive, CSV and fixed-point convergence."""
    job = outer["job"]
    with ZipFile(folder / "job.zip") as archive:
        initial = reference_hash(archive.read("body.eg3"))
        if not (
            set(archive.namelist()) == {"job.json", "body.eg3", "loads.tet"}
            and job == json.loads(archive.read("job.json"))
            and job["gridSHA256"]
            == audit["gridSHA256"]
            == sha256(archive.read("body.eg3")).hexdigest()
            and job["tetraSHA256"]
            == audit["tetraSHA256"]
            == sha256(archive.read("loads.tet")).hexdigest()
            and job["stlSHA256"] == audit["stlSHA256"]
            and job["conditions"] == audit["configuration"]
        ):
            raise ValueError("Published job and audit differ")
    steps = outer["steps"]
    with (folder / "coupling.csv").open(encoding="utf-8", newline="") as f:
        csv_rows = list(csv.DictReader(f))
    if not (
        len(steps) == len(csv_rows)
        and study["coupled"] == (len(steps) > 1)
        and steps[0]["currentGridSHA256"] == initial
        and steps[0]["appliedMm"] == 0
    ):
        raise ValueError("Missing coupling history or changed reference grid")
    coefficients = ("CL", "CD", "CMy", "CSF", "CMx", "CMz")
    limits = {"interfaceMm": 0.05, "relativeL2": 1e-4, **{"delta" + k: 1e-5 for k in coefficients}}
    for i, (row, source) in enumerate(zip(steps, csv_rows, strict=True)):
        if not (
            row["step"] == i
            and row["logRho"] <= -9
            and row["logNu"] <= -7
            and row["minFluidJ"] > 0
            and row["minJ"] > 0
            and 0 <= row["relative"] <= 1e-7
            and 0 <= row["transferError"] <= 1e-9
            and source == {k: str(v) if v is not None else "" for k, v in row.items()}
        ):
            raise ValueError(f"Invalid coupled state at step {i}")
        for k in coefficients:
            delta = abs(row[k] - steps[i - 1][k]) if i else None
            if row["delta" + k] != delta:
                raise ValueError(f"{k} change differs from the history")
        settled = i > 0 and all(0 <= row[k] <= limit for k, limit in limits.items())
        if row["settled"] != settled or settled != (study["coupled"] and i == len(steps) - 1):
            raise ValueError("Invalid stopping point")
    final = steps[-1]
    if not (
        outer["limits"] == limits
        and all(final[k] == v for k, v in audit["full"].items())
        and all(final[k] == audit[k] for k in ("iterations", "logRho", "logNu"))
        and abs(final["maxDispMm"] - study["parts"]["total"]["maxDispMm"]) <= 1e-6
    ):
        raise ValueError("Final coupled solution and wall audit differ")


def publish(root, dist, output, refs, traces, solver_trace):
    lib = import_module(("iaea" if (root / "iaea").exists() else "aircraftplot") + ".creative")
    src = root / "examples/volume/prisms"
    target = output / "prisms"
    target.mkdir(exist_ok=True, parents=True)
    studies = {}
    for path in sorted(src.glob("sa-*/study.json")):
        folder = path.parent
        study = read(path)
        key = study["id"]
        if (
            not re.fullmatch("sa-[a-z0-9-]+", key)
            or key != folder.name
            or key in refs
            or study["geometry"] not in ("", "su2", "vertical", "custom", "rans")
        ):
            raise ValueError("Unexpected full-span case")
        geometry = src.parent / study["geometry"] if study["geometry"] else folder
        preview = study["preview"]
        wall = gzip.decompress((folder / "wall.bin.gz").read_bytes())
        if not (
            preview["schema"] == "aero-wall-preview/1"
            and len(wall) == preview["bytes"] == 28 * preview["points"] + 12 * preview["triangles"]
            and preview["triangles"] == study["verification"]["surfaceTriangles"]
            and sha256(wall).hexdigest() == preview["sha256"]
        ):
            raise ValueError(f"{key}: preview digest mismatch")
        record = read(folder / "loads.json")
        p = record["pressure"]
        a = read(folder / "audit.json")
        check_balance(study, a)
        field = read(folder / "flow.fields.json")
        mixed = field["cellType"] == "TET4+PRISM6"
        coupled = study["coupled"]
        if not (
            p["schema"] == ("aero-viscous-fsi/1" if coupled else "aero-viscous/1")
            and p["domain"] == "full"
            and p["solver"] == "SU2 RANS"
            and not field["halfDomain"]
            and not a["halfDomain"]
            and p["mach"] == field["mach"] == a["configuration"]["mach"]
            and p["angle"] == a["configuration"]["angle"]
            and p["sideslip"] == a["configuration"]["sideslip"]
            and p["dynamicPa"] == a["scales"]["dynamicPa"]
            and p["cells"] == field["cells"]
            and p["logRho"] <= -9
            and p["logNu"] <= -7
            and a["settled"]
            and a["stlSHA256"]
            == record["geometry"]["sha256"]
            == field["surface"]
            == sha(geometry / "loads.stl")
            and a["tetraSHA256"] == record["tetraSha256"] == sha(geometry / "loads.tet")
            and field["recipeSHA256"] == sha(folder / "loads.json")
            and len(p["normalViscous"]) * 3 == len(p["vectors"])
            and max(study["verification"]["errors"].values()) <= 2e-8
            and all(
                0 <= study["verification"]["equilibrium"][k] <= 1e-6
                for k in ("nodalForceL2", "force", "moment")
            )
            and max(abs(x) for x in a["transmittedMinusSolverFull"].values()) <= 2e-8
        ):
            raise ValueError(f"{key}: full-span result, pressure or structural file differs")
        vtk = gzip.decompress((folder / "flow.vtk.gz").read_bytes())
        if (
            not len(vtk) == field["bytes"] <= 192 * 1024**2
            or sha256(vtk).hexdigest() != field["sha256"]
        ):
            raise ValueError(f"{key}: VTK digest mismatch")
        del vtk
        trace = solver_trace(folder, key, p)
        if mixed:
            outer = read(folder / "coupling.json")
            check_outer(folder, a, study, outer)
            wall_heat_web.check_pack(folder, study, outer)
            if (
                outer["coupled"] != coupled
                or (coupled and not outer["settled"])
                or not field["tetrahedra"] + field["prisms"] == p["cells"]
                or field["pointType"] != "double"
                or outer["steps"][-1]["currentGridSHA256"] != a["currentGridSHA256"]
                or not outer["settings"] == record["volume"]["settings"]
                or abs(outer["steps"][-1]["CL"] - a["full"]["CL"]) > 1e-10
            ):
                raise ValueError(f"{key}: coupling trace differs from the final state")
            for i, stage in enumerate(a["stages"], 1):
                for f in ("history.csv", "wing.cfg"):
                    if stage["sha256"][f] != sha(folder / f"stage-{i:02d}-{f}"):
                        raise ValueError(f"{key}: solver history changed")
        else:
            if (
                field["cellType"] != "HEX8"
                or coupled
                or any(a["sourceSHA256"][f] != sha(folder / f) for f in ("history.csv", "wing.cfg"))
            ):
                raise ValueError("Unexpected HEX8 result")
            outer = None
        dest = target / key
        dest.mkdir(exist_ok=True)
        recipe_bytes = (folder / "loads.json").stat().st_size
        if not 64 <= recipe_bytes <= 16 * 1024**2:
            raise ValueError("Surface load file exceeds the browser limit")
        for f in sorted(folder.iterdir()):
            if not f.is_file() or f.name.startswith("."):
                continue
            if f.name == "loads.json" or f.name.endswith("history.csv"):
                packed = gzip.compress(f.read_bytes(), compresslevel=6, mtime=0)
                (dest / (f.name + ".gz")).write_bytes(packed)
            else:
                copyfile(f, dest / f.name)
        traces[key] = trace
        refs[key] = {
            **field,
            "url": "./examples/volume/prisms/" + key + "/flow.vtk.gz",
            "compressed": True,
        }
        studies[key] = {
            **study,
            "tetraSHA256": a["tetraSHA256"],
            "recipeSHA256": field["recipeSHA256"],
            "recipeBytes": recipe_bytes,
            "settings": record["volume"]["settings"],
            "gridHash": a["gridSHA256"] if mixed else None,
            "conditions": a["configuration"] if mixed else None,
            "cells": p["cells"],
            "mach": p["mach"],
            "angle": p["angle"],
            "sideslip": p["sideslip"],
            "iterations": p["iterations"],
            "rho": p["logRho"],
            "nu": p["logNu"],
            "re": p["reynolds"],
            "q": p["dynamicPa"],
            "y": a["yPlus"],
            "ca": a["full"],
            "sides": a["sideLoads"],
            "pressure": a["pressureFull"],
            "shear": a["shearFull"],
            "normal": a["normalViscousFull"],
            "stages": len(a.get("stages", [])) or 1,
            "layers": a.get("layers", 0),
            "prisms": a.get("prisms", 0),
            "chord": a["refLengthM"],
            "area": a["refAreaM2"],
            "mass": None
            if study["geometry"]
            else (
                study["draft"]["d"]["mass"]
                if "draft" in study
                else lib.design(study["design"])["mass"]
            ),
            "velocity": a["scales"]["velocityMS"],
            "coupling": outer["steps"] if outer else [],
        }
    electric_cruise.publish(lib, src / "electric", target / "electric", dist, studies)
    pulse_web.publish(src, target, dist)
    flutter_web.publish(src.parent / "flutter", output / "flutter", dist)
    vibration_test.publish(target / "gvt", dist)
    lift_web.publish(src / "lift", target / "lift", dist)
    prism_levels.publish(src, dist)
    wall_heat_web.publish(src, target, dist, studies)
    wall_heat_web.transient(src, target, dist, studies)
    for f in ("comparison.csv", "README.md", "levels.csv"):
        if (src / f).is_file():
            copyfile(src / f, target / f)
    (dist / "viscous.json").write_text(
        json.dumps(studies, ensure_ascii=False, allow_nan=False, separators=(",", ":")),
        encoding="utf-8",
    )
