"""Compute and package battery location, heating and pitch studies.

Every trial has its own steady flow and updated nonlinear structure.
The release archives keep all stations, including unbracketed attempts.
Only lift-matched states become interactive placement fields.
"""

import argparse
import csv
import gzip
from importlib import import_module
from pathlib import Path
from zipfile import ZipFile

import meshio
import numpy as np
from scipy.spatial import cKDTree

from .benchmark_balance import creative, digest
from .benchmark_euler import NAME
from .benchmark_relief import read, table
from .package_prisms import archive, file_hash
from .verify_placement import pl, verify
from .volume_web import add, encode

CASES = {
    **{
        f"{scenario}-{n}": (scenario, n)
        for scenario in ("x57", "long", "evlift")
        for n in (24, 32, 48)
    },
    "cold-24": ("cold", 24),
}


def recipe(key):
    scenario, n = CASES[key]
    if scenario == "evlift":
        # Original 58.33 m/s sits below the Euler model's lower Mach limit.
        code = "evlift"
        d = creative.design(code, speed=75)
        config = pl.Search(grid=n)
    else:
        code = "x57"
        d = creative.design(code, km=150 if scenario == "long" else 100)
        config = pl.Search(grid=n, alpha_micro=0 if scenario == "cold" else 23)
    return code, d, config


def launch(work, key):
    k, d, cfg = recipe(key)

    def log(p):
        print(
            key,
            p["position"],
            p["stationPct"],
            p["phase"],
            p.get("angle"),
            p.get("deltaN"),
            p.get("pitchCgNm"),
            flush=True,
        )

    data = pl.run(k, d, search=cfg, output=work / key, progress=log)
    print(key, data["state"], data["selected"], flush=True)


def buffers(folder, point):
    """Full solid volume with original reference nodes and an indexed wall."""
    solid = meshio.read(folder / "solid.vtk")
    wall = meshio.read(folder / "skin.vtk")
    xyz = solid.points
    n = len(xyz)
    ids = solid.cells_dict["tetra"]
    error, idx = cKDTree(xyz).query(wall.points)
    surface = idx[wall.cells_dict["triangle"]]
    if error.max() > 1e-7:
        raise ValueError("Disconnected displayed skin")
    pd = solid.point_data
    cp = np.zeros(n)
    cp[idx] = wall.point_data["external_Cp"].ravel()
    np.testing.assert_array_equal(cp[idx], wall.point_data["external_Cp"].ravel())
    disp = pd["displacement_m"]
    mass = pd["payload_mass_kg"]
    temperature = pd["nodal_temperature_C"].ravel()
    nodal = np.column_stack([disp, temperature, cp, mass])
    mises = solid.cell_data["peak_von_Mises_MPa"][0].ravel()
    skin = wall.cell_data["membrane_von_Mises_MPa"][0].ravel()
    if not all(np.isfinite(a).all() for a in (xyz, nodal, mises, skin)):
        raise ValueError("Bad placement field")
    maxima = [
        np.linalg.norm(disp, axis=1).max() * 1000,
        temperature.min(),
        temperature.max(),
        mises.max(),
        skin.max(),
    ]
    np.testing.assert_allclose(
        maxima,
        [point[k] for k in ("maxDispMm", "minC", "maxC", "maxMisesMPa", "skinMisesMPa")],
        rtol=1e-7,
        atol=1e-8,
    )
    geom = (
        xyz.astype("<f4").tobytes() + ids.astype("<u4").tobytes() + surface.astype("<u4").tobytes()
    )
    raw = (
        nodal.astype("<f4").tobytes() + mises.astype("<f4").tobytes() + skin.astype("<f4").tobytes()
    )
    return {"nodes": n, "elements": len(ids), "faces": len(surface)}, geom, raw


def artifact(name, raw):
    return {"file": name, "bytes": len(raw), "sha256": digest(raw)}


def notice(key, info):
    t = info["target"]
    cfg = pl.Search(**t["controls"])
    defaults = pl.Search()
    opts = " ".join(
        "--" + k.replace("_", "-") + " " + str(v)
        for k, v in vars(cfg).items()
        if v != getattr(defaults, k)
    )
    return f"""# Battery location, heating and pitch • {key}

Use v1.14.0 with the [euler] dependencies and an unused output folder.
Run either command from the directory containing design.json. The placement
controls are embedded in that file. Explicit command-line options override
them. To rerun in the browser, open the battery position example, select
New calculation and choose Open design JSON.

    python -m iaea.creative.volume.placement replay --read design.json {opts}
    python -m aircraftplot.creative.volume.placement replay --read design.json {opts}

The outer search solves My(CG)=0 using a distributed battery. At each
station, a new transient thermal calculation supplies the temperature
field at cruise end. Each incidence starts from the original airframe.
Lift must match gross weight on the converged Euler–TET4 configuration.
Read placement.json for the search state and placement.csv for all trials.
An unbracketed search exits with nonzero status and no selected placement.
The previous incidence is a guess only. No previous pressure is recycled.

All VTK coordinates and displacements use metres. Each position-NN/heat
folder includes the full time trace and snapshots after each mission leg.
The lift/trial-NN/final directory includes flow.vtk, solid.vtk and skin.vtk.
The loads.json files represent aerodynamic input alone. For structural replay
also pass the matching temperature.f64, a little-endian float64 value in
degrees Celsius per original TET4 node, with temperature.json and settings.json.
See scripts.verify_placement for checks of the thermal and mechanical transfer.

Power for the pack comes from a separate assumed mission polar. These
coarse inviscid grids can substantially overpredict drag. Matching lift and
pitch leaves propulsion, lateral equilibrium and stability unresolved.
Battery contact weights are not a packing or installation check.
The aircraft geometry and internal structure are idealized.
This is a numerical exercise and does not establish flight readiness.

See SOURCES.md for references and data terms. SHA256SUMS lists the files.
https://github.com/muratataturo/IAEA/tree/v1.14.0/examples/volume/placement
https://github.com/muratataturo/AircraftPlot/tree/v1.14.0/examples/volume/placement
"""


def package(folder, key, item, checks, destination):
    code, d, _ = recipe(key)
    scenario = import_module(NAME + ".creative.__main__").report(code, d)
    scenario["placement"] = {
        "schema": "aero-placement-settings/1",
        "controls": item["target"]["controls"],
    }
    with archive(destination, notice=notice(key, item)) as put:
        put("design.json", encode(scenario))
        put("checks.json", encode(checks))
        for name in ("SOURCES.md", "GPL-3.0.txt", "FAST-LICENSE.txt"):
            put(name, creative.DATA / name)

        def file(p):
            if p.is_symlink() or not p.is_file() or folder.resolve() not in p.resolve().parents:
                raise ValueError("Invalid case file")
            put(p.relative_to(folder).as_posix(), p)

        for name in (
            "mesh/body.eg3",
            "mesh/loads.stl",
            "mesh/loads.tet",
            "mesh/mesh.json",
            "placement.csv",
            "placement.json",
            "battery.json",
        ):
            file(folder / name)
        for p in item["positions"]:
            i = p["index"]
            pos = folder / f"position-{i:02}"
            for name in ("history.csv", "solid.vtk.series", "transient.json"):
                file(pos / "heat" / name)
            for j in range(len(item["target"]["battery"]["legs"]) + 1):
                file(pos / "heat" / f"solid-{j:03}.vtk")
            for name in ("balance.json", "balance.csv"):
                file(pos / "lift" / name)
            for j in range(p["trials"]):
                trial = pos / "lift" / f"trial-{j:02}"
                for name in ("coupling.json", "coupling.csv"):
                    file(trial / name)
                for name in (
                    "flow.vtk",
                    "solid.vtk",
                    "skin.vtk",
                    "temperature.f64",
                    "temperature.json",
                    "settings.json",
                    "history.csv",
                    "loads.json",
                    "loads.tet",
                    "loads.stl",
                    "stats.json",
                    "report.json",
                    "xyz.npy",
                ):
                    file(trial / "final" / name)


def collect(work, keys, output, assets):
    if assets.exists() or output.exists() or len(set(keys)) != len(keys):
        raise ValueError("Use new output folders and distinct cases")
    assets.mkdir(parents=True)
    output.mkdir(parents=True)
    cases = []
    figures = []
    checks = []
    thermal = []
    with ZipFile(output / "fields.zip", "x") as z:
        for key in keys:
            folder = work / key
            data = read(folder / "placement.json")
            target = data["target"]
            code, d, cfg = recipe(key)
            if (
                target["id"] != code
                or d != target["design"]
                or pl.Search(**target["controls"]) != cfg
                or target["settings"]
            ):
                raise ValueError("Use the published reference recipe")
            checked = verify(folder)
            item = {"key": key, "scenario": CASES[key][0], **data}
            name = f"placement-{key}.zip"
            package(folder, key, data, checked, assets / name)
            item["archive"] = {
                "file": name,
                "sha256": file_hash(assets / name),
                "bytes": (assets / name).stat().st_size,
            }
            views = []
            for point, test in zip(data["positions"], checked, strict=True):
                i = point["index"]
                pos = folder / f"position-{i:02}"
                lift = read(pos / "lift/balance.json")
                path = pos / "lift" / f"trial-{point['selected']:02}" / "final"
                counts, shape, raw = buffers(path, point)
                mesh = {**counts, **artifact(key + "-mesh.bin", shape)}
                if i == 0:
                    item["geometry"] = mesh
                    add(z, mesh["file"], shape)
                elif item["geometry"] != mesh:
                    raise ValueError("Changing position unexpectedly changed the reference grid")
                binary = artifact(f"{key}-{i:02}.bin", raw)
                add(z, binary["file"], raw)
                with (pos / "heat/history.csv").open(encoding="utf-8") as fh:
                    trace = [
                        [
                            float(v[k])
                            for k in (
                                "seconds",
                                "cellC",
                                "contactC",
                                "meanC",
                                "minC",
                                "maxC",
                                "ambientC",
                                "inputW",
                            )
                        ]
                        for v in csv.DictReader(fh)
                    ]
                stats = test["thermal"]
                tr = [{k: v for k, v in x.items() if k != "case"} for x in test["trials"]]
                views.append(
                    {
                        "lift": lift,
                        "heat": trace,
                        "field": binary,
                        "checks": tr,
                        "validation": stats,
                    }
                )
                nums = target["battery"]["pack"]
                figures.append(
                    {
                        "case": key,
                        "state": data["state"],
                        "chosen": int(i == data["selected"]),
                        "grid": cfg.grid,
                        "km": d["km"],
                        "speed": d["speed"],
                        "massKg": d["mass"],
                        "packKg": nums["kg"],
                        "cells": nums["cells"],
                        "cruiseKw": target["battery"]["legs"][target["cruiseIndex"]]["powerKw"],
                        **point,
                    }
                )
                thermal.append({"case": key, "position": i, **stats})
                checks.extend({"case": key, "position": i, **x} for x in tr)
            item["records"] = views
            cases.append(item)
            print(key, data["state"], len(views), item["archive"]["bytes"], flush=True)
    table(output / "positions.csv", figures)
    table(output / "heat.csv", thermal)
    table(output / "checks.csv", checks)
    info = {
        "schema": "aero-placement-study/1",
        "cases": cases,
        "hashes": {
            k: digest((output / k).read_bytes())
            for k in ("positions.csv", "heat.csv", "checks.csv", "fields.zip")
        },
    }
    (output / "placements.json.gz").write_bytes(gzip.compress(encode(info), mtime=0))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("--phase", choices=("solve", "check", "package"), default="solve")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--assets", type=Path)
    parser.add_argument("--cases", choices=list(CASES), nargs="+", default=list(CASES))
    a = parser.parse_args()
    if len(a.cases) != len(set(a.cases)):
        parser.error("Use distinct cases")
    if a.phase == "package":
        collect(a.work, a.cases, a.out or a.work / "gallery", a.assets or a.work / "archives")
        return
    for key in a.cases:
        if a.phase == "check" or (a.work / key).exists():
            print(key, len(verify(a.work / key)), "stations verified", flush=True)
        else:
            launch(a.work, key)


if __name__ == "__main__":
    main()
