"""Compute or resume a free nonlinear solid at each time level of every sized pack."""

import argparse
import gzip
import math
from collections import defaultdict
from contextlib import nullcontext
from pathlib import Path

import meshio
import numpy as np

from .benchmark_expansion import SRC, X, parse, read, table, verify
from .package_prisms import archive
from .sizing_web import key_check
from .thermal_path_web import timeline


def check(item, endpoints, source, fields, add=None):
    key = key_check(item["id"])
    pack = read(source / "battery.json")["pack"]
    ident = read(source / "mission/transient.json")
    grid = ident["job"]["tetraSHA256"]
    raw = (fields / "history.csv").read_bytes()
    if not (
        key == ident["design"]
        and all(pack[k] == int(item[k]) for k in ("series", "parallel"))
        and ident["steps"] > 0
        and ident["maxStepS"] == 5
    ):
        raise ValueError("Check battery and thermal model")
    measured = timeline(
        raw, endpoints, pack={**pack, "peaks": [None] * 10 + [ident["peakCellC"]]}, grid=grid
    )
    peaks = read(fields / "peaks.json")
    if measured["peaks"] != peaks or ident["steps"] != measured["steps"]:
        raise ValueError("Check mechanical peak locations")
    path = parse(raw)
    for trace, thermal in zip(
        path, parse((source / "mission/history.csv").read_bytes()), strict=True
    ):
        if not all(
            math.isclose(float(trace[k]), float(thermal[k]), abs_tol=1e-8)
            for k in ("seconds", "leg", "cellC", "minC", "maxC", "meanC")
        ):
            raise ValueError("Temperature and force histories diverge")
    if add:
        for label in ("history.csv", "peaks.json"):
            add(f"{key}/{label}", fields / label)
    checks = []
    original = meshio.read(source / "mission/solid-000.vtk")
    for step in sorted(set(peaks.values())):
        prefix = f"step-{step:05d}"
        data = read(fields / (prefix + ".json"))
        heat = meshio.read(fields / (prefix + "-heat.vtk"))
        np.testing.assert_array_equal(heat.points, original.points)
        np.testing.assert_array_equal(heat.cells_dict["tetra"], original.cells_dict["tetra"])
        np.testing.assert_array_equal(
            heat.point_data["contact_share"], original.point_data["contact_share"]
        )
        if not (
            data["tetraSHA256"] == grid
            and data["settings"]["payloadKg"] == pack["kg"]
            and data["seconds"] == float(path[step]["seconds"])
            and data["leg"] == int(path[step]["leg"])
            and all(data["stats"][k] == float(path[step][k]) for k in X.STATS)
        ):
            raise ValueError("Peak VTK and history mismatch")
        checks.append(
            verify(fields / (prefix + ".vtk"), data, heat, ident["parameters"]["initialC"])
        )
        if add:
            for ext in (".vtk", ".json", "-heat.vtk"):
                add(f"{key}/{prefix}{ext}", fields / (prefix + ext))
    return {
        "id": key,
        "tetraSHA256": grid,
        "steps": measured["steps"],
        **{k + "Step": i for k, i in peaks.items()},
        **{k: float(path[i][k]) for k, i in peaks.items()},
        "checked": len(checks),
        "maxForceError": max(r["nodalForceL2"] for r in checks),
        "maxStressErrorMPa": max(r["cauchyMPa"] for r in checks),
        "sha256": measured["sha256"],
    }


def build(directory, ends, dest, *, publish=False, output=None, ids=None):
    if ids and (publish or output):
        raise ValueError("Use the entire selection for publication")
    dest.mkdir(exist_ok=True, parents=True)
    if ids:
        result = []
        for k in ids:
            key = key_check(k)
            pack = read(directory / key / "battery.json")["pack"]
            result.append({"id": key, **{v: pack[v] for v in ("series", "parallel")}})
    else:
        raw = (directory / "margin.csv").read_bytes()
        if publish and raw != (SRC / "margin.csv").read_bytes():
            raise ValueError("Selected packs changed")
        result = [r for r in parse(raw) if r["state"] == "ok"]
    endpoints = defaultdict(list)
    for r in parse((ends / "expansion.csv").read_bytes()):
        endpoints[r["id"]].append(r)
    if publish and (ends / "expansion.csv").read_bytes() != (SRC / "expansion.csv").read_bytes():
        raise ValueError("Reviewed endpoint checks changed")
    summary = []
    with archive(output) if output else nullcontext() as add:
        if add:
            add("expansion.csv", ends / "expansion.csv")
        for item in result:
            key = key_check(item["id"])
            case = directory / key
            work = dest / key
            if not work.exists():
                X.history(case, work)
            review = check(item, endpoints[key], case, work, add)
            summary.append(review)
            print(key, review["steps"], review["checked"], review["maxForceError"], flush=True)
            if add:
                for r in endpoints[key]:
                    label = f"solid-{int(r['leg']) + 1:03d}"
                    for ext in (".json", ".vtk"):
                        add(
                            f"{key}/ends/{label}{ext}",
                            ends / key / (label + ext),
                            r["solidSHA256"] if ext == ".vtk" else None,
                        )
                add(f"{key}/ends/solid.vtk.series", ends / key / "solid.vtk.series")
        table(dest / "peaks.csv", summary)
        if add:
            add("peaks.csv", dest / "peaks.csv")
    if publish:
        output_dir = SRC / "response"
        output_dir.mkdir(exist_ok=True)
        for entry in summary:
            key = entry["id"]
            payload = (dest / key / "history.csv").read_bytes()
            (output_dir / (key + ".csv.gz")).write_bytes(gzip.compress(payload, mtime=0))
        table(SRC / "peaks.csv", summary)
    return summary


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("directory", type=Path, help="Results from benchmark_margin")
    p.add_argument("ends", type=Path, help="Snapshots from benchmark_expansion")
    p.add_argument("dest", type=Path, help="Directory of per-airframe time histories")
    p.add_argument("--ids", nargs="+")
    p.add_argument("--publish", action="store_true")
    p.add_argument("--output", type=Path, help="Archive the verified VTKs and CSVs")
    build(**vars(p.parse_args()))
