"""Free thermal expansion in each segment of the selected battery missions.

Check Cauchy stresses, the deformation gradient and nodal equilibrium in
the exported coordinates. The thermal solution is verified separately by
benchmark_margin against an independent time integration.
"""

import argparse
import importlib
import math
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

import meshio
import numpy as np

from .benchmark_sizing import SRC, V, lib, parse, read, save, sizing, table
from .sizing_web import key_check
from .verify_transient import snapshot

X = importlib.import_module(V.__name__ + ".hybrid.expansion")


def verify(path, info, thermal, ref):
    body = meshio.read(path)
    data = thermal.point_data["temperature_C"].ravel()
    grid = thermal.points, thermal.cells_dict["tetra"]
    cfg = info["settings"]
    stats = info["stats"]
    if not (
        info["schema"] == X.SCHEMA
        and info["wall"] is None
        and info["referenceC"] == ref
        and cfg["youngGpa"] == 70
        and cfg["alphaMicro"] == 23
        and cfg["poisson"] == 0.3
        and stats["flowState"] == "off"
        and stats["heatState"] == "prescribed"
        and stats["solidState"] == "converged"
        and stats["minJ"] > 0
        and stats["relative"] <= 1e-8
        and stats["fixedNodes"] == 0
    ):
        raise ValueError("Expected a free thermal response")
    check = snapshot(body, None, cfg, grid, data, ref)
    point = body.point_data
    u = point["displacement_m"]
    mass = point["nodal_mass_kg"].ravel()
    x = body.points - np.average(body.points, weights=mass, axis=0)
    np.testing.assert_allclose(np.average(u, weights=mass, axis=0), 0, atol=1e-10)
    np.testing.assert_allclose(np.average(np.cross(x, u), weights=mass, axis=0), 0, atol=1e-9)
    np.testing.assert_allclose(np.linalg.norm(u, axis=1).max() * 1000, stats["maxDispMm"])
    cell = {k: v["tetra"] for k, v in body.cell_data_dict.items()}
    stress = cell["cauchy_MPa"]
    dev = stress - np.trace(stress, axis1=1, axis2=2)[:, None, None] / 3 * np.eye(3)
    mises = np.sqrt(1.5 * (dev**2).sum((1, 2)))
    ids = np.argsort(mises)
    vol = cell["volume_m3"].ravel()
    j = np.searchsorted(vol[ids].cumsum(), 0.99 * vol.sum())
    np.testing.assert_allclose(mises, cell["peak_von_Mises_MPa"].ravel(), atol=1e-10)
    np.testing.assert_allclose(mises.max(), stats["maxMisesMPa"], atol=1e-10)
    np.testing.assert_allclose(mises[ids[j]], stats["misesP99MPa"], atol=1e-10)
    np.testing.assert_allclose(cell["min_det_F"].min(), stats["minJ"])
    if not check["nodalForceL2"] <= 1.1e-8 or not check["cauchyMPa"] <= 1e-7:
        raise ValueError("Thermal stress or equilibrium check failed")
    return check


def case(directory, out, key):
    source = directory / key
    summary = read(source / "mission/transient.json")
    battery = read(source / "battery.json")
    pack = battery["pack"]
    mesh = sizing.paired.generate(lib.design(key, archived=True), 24, scale=8)
    expected = sizing.mission.battery(
        lib.design(key, archived=True), arrangement=(pack["series"], pack["parallel"])
    )
    if not (
        key == summary["design"]
        and summary["job"] == mesh.report
        and expected == battery
        and math.isclose(
            summary["parameters"]["contactW"], 0.5 * pack["cells"] * battery["thermal"]["cellUA"]
        )
        and mesh.tetra == (source / "loads.tet").read_bytes()
        and mesh.grid.stl == (source / "loads.stl").read_bytes()
    ):
        raise ValueError("Different airframe or pack")
    result = []
    files = []
    for i, row in enumerate(summary["legEnds"][1:], 1):
        name = f"solid-{i:03}"
        vtk = out / (name + ".vtk")
        thermal = meshio.read(source / "mission" / (name + ".vtk"))
        n = len(thermal.points)
        e = len(thermal.cells_dict["tetra"])
        np.testing.assert_array_equal(
            thermal.points, np.frombuffer(mesh.tetra, "<f8", 3 * n, 56).reshape(n, 3)
        )
        np.testing.assert_array_equal(
            thermal.cells_dict["tetra"],
            np.frombuffer(mesh.tetra, "<u4", 4 * e, 56 + 24 * n).reshape(e, 4),
        )
        T = thermal.point_data["temperature_C"].ravel()
        solid, info = X.frame(mesh.grid.stl, mesh.tetra, summary, i - 1, T)
        vtk.write_bytes(solid.vtk("solid"))
        check = verify(vtk, info, thermal, summary["parameters"]["initialC"])
        save(out / (name + ".json"), {**info, "verification": check})
        files.append({"name": name + ".vtk", "time": info["seconds"]})
        result.append(
            {
                "id": key,
                "series": pack["series"],
                "parallel": pack["parallel"],
                "leg": i - 1,
                "kind": row["kind"],
                "seconds": row["seconds"],
                "cellC": row["cellC"],
                **{
                    k: info["stats"][k]
                    for k in (
                        "minC",
                        "meanC",
                        "maxC",
                        "maxDispMm",
                        "misesP99MPa",
                        "maxMisesMPa",
                        "minJ",
                        "strainEnergyJ",
                        "relative",
                    )
                },
                **check,
                "tetraSHA256": info["tetraSHA256"],
                "solidSHA256": sha256(vtk.read_bytes()).hexdigest(),
            }
        )
    save(out / "solid.vtk.series", {"file-series-version": "1.0", "files": files})
    table(out / "expansion.csv", result)
    return result


def build(directory, dest, *, publish=False, ids=None):
    dest.mkdir(parents=True, exist_ok=True)
    if publish and ids:
        raise ValueError("Use all selected packs to publish")
    if not ids:
        raw = (directory / "margin.csv").read_bytes()
        if publish and raw != (SRC / "margin.csv").read_bytes():
            raise ValueError("Margin searches differ")
        ids = [r["id"] for r in parse(raw) if r["state"] == "ok"]
    cases = []
    for key in ids:
        key_check(key)
        with TemporaryDirectory(dir=dest) as tmp:
            out = Path(tmp)
            result = case(directory, out, key)
            folder = dest / key
            folder.mkdir(exist_ok=True)
            for f in out.iterdir():
                f.replace(folder / f.name)
            cases.extend(result)
            print(key, len(cases), max(r["maxMisesMPa"] for r in result), flush=True)
    table(dest / "expansion.csv", cases)
    if publish:
        table(SRC / "expansion.csv", cases)
    return cases


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("directory", type=Path)
    p.add_argument("dest", type=Path)
    p.add_argument("--publish", action="store_true")
    p.add_argument("--ids", nargs="+")
    build(**vars(p.parse_args()))
