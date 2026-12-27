"""Match the vertical force of an elastic aircraft across successively rebuilt grids.

Solve and postprocess in a work directory. Each response is recomputed from
the original undeformed grid. Postprocessing reconstructs the dimensional
pitch moment, loads and interface fields from the saved files of every trial.
"""

import argparse
import csv
import gzip
from hashlib import sha256
from importlib import import_module
from pathlib import Path
from zipfile import ZipFile

from . import benchmark_equilibrium as base
from .benchmark_euler import NAME, e, v
from .benchmark_relief import read, table
from .volume_web import add, encode

matched = import_module(v.__name__ + ".matched")
paired = import_module(v.__name__ + ".paired")
creative = import_module(NAME + ".creative")

# Brackets in degrees, unchanged across the compared grid levels.
GENERATED = {
    "box": (3, 10),
    "bwb": (1, 8),
    "evlift": (-1, 8),
    "solar": (-2, 6),
    "freya": (-1, 8),
    "oa-a320": (2, 12),
}
# The upper endpoints reproduce the previous fixed-angle equilibrium study.
FITTED = {
    "body-one": (0, 6),
    "bwb-pair": (1, 5),
    "crm-pair": (-1.5, 2.5),
    "fin85p-pair": (-1.5, 2.5),
}
CASES = {
    **{f"{code}-{n}": (code, n) for code in GENERATED for n in (24, 32, 48)},
    **{code: (code, 0) for code in FITTED},
}


def recipe(key):
    design, n = CASES[key]
    source = "auto-" + design if n else design
    spec = base.inputs(source)
    flow = {k: val for k, val in spec["flow"].items() if k != "angle"}
    return {
        "creative": spec["creative"],
        "body": spec["body"],
        "resolution": n,
        "interval": (GENERATED if n else FITTED)[design],
        "source": source,
        "flow": {**flow, "method": "mirror"},
        "structure": spec["structure"],
    }


def paths(work, key, generate=False):
    opts = recipe(key)
    if not opts["resolution"]:
        return base.geometry(work, opts["source"])
    mesh = work / ("mesh-" + key)
    if generate:
        paired.generate(creative.design(opts["creative"]), opts["resolution"]).write(mesh)
    return mesh / "body.eg3", mesh / "loads.tet"


def solve(work, key):
    p = recipe(key)
    low, high = p["interval"]
    work.mkdir(parents=True, exist_ok=True)
    if (work / key).exists():
        raise FileExistsError(work / key)
    grid, solid = paths(work, key, True)
    report = matched.run(
        grid,
        solid,
        mass_kg=p["structure"]["inertiaKg"],
        structure=p["structure"],
        lower=low,
        upper=high,
        output=work / key,
        progress=lambda r: print(
            key,
            r["index"],
            r["angle"],
            r["cl"],
            r["relative"],
            r["updates"],
            r["flowSteps"],
            flush=True,
        ),
        **p["flow"],
    )
    print(key, report["state"], report["target"]["targetCL"], flush=True)
    return report


def digest(raw):
    return sha256(raw).hexdigest()


def summary(work, key, grid, tet):
    """Rebuild the search from the original mesh and each coupling audit."""
    opt = recipe(key)
    spec = opt["structure"]
    raw = read(work / key / "balance.json")
    g = e.Grid.read(grid)
    lo, hi = opt["interval"]
    settings = opt["flow"]
    target = matched.inputs(
        lower=lo,
        upper=hi,
        area=g.area,
        dynamic_pa=0.7 * settings["static_pa"] * settings["mach"] ** 2,
        mass_kg=spec["inertiaKg"],
        tolerance=0.002,
        trials=10,
    )
    target.update(
        flow=settings,
        structure=spec,
        youngGpa=70,
        relaxation=1,
        updates=10,
        lengthM=g.length,
        originM=list(map(float, g.origin)),
        gridSHA256=digest(g.data),
        tetraSHA256=digest(tet.read_bytes()),
    )
    if target != raw["target"] or not raw["points"] or len(raw["points"]) > target["maxTrials"]:
        raise ValueError("Unexpected inputs or no converged points: " + key)
    if opt["resolution"]:
        mesh = read(grid.with_name("mesh.json"))
        model = paired.generate(creative.design(opt["creative"]), opt["resolution"])
        if (
            mesh != model.report
            or model.grid.data != g.data
            or model.tetra != tet.read_bytes()
            or g.stl != grid.with_name("loads.stl").read_bytes()
        ):
            raise ValueError("Design, generated grid and saved mesh differ")
    else:
        mesh = None
        if g.stl != tet.with_name("loads.stl").read_bytes():
            raise ValueError("Fitted wall mismatch")
    points = []
    for i in range(len(raw["points"])):
        stage = matched.describe(target, points)
        audit = read(work / key / f"trial-{i:02}" / "coupling.json")
        if stage["state"] != "sample" or audit["inputs"]["kernelSHA256"] != digest(
            (e.BASE / "roe.wasm").read_bytes()
        ):
            raise ValueError("Unexpected angle or solver")
        points.append(matched.record(target, audit, i, stage["next"]))
    report = matched.describe(target, points)
    if raw != report or raw["state"] not in {"matched", "unbracketed", "limit", "resolution"}:
        raise ValueError("Search mismatch or unfinished trial")
    return report, g, mesh


def recheck(work, key, report, grid, tet):
    """Recover the wind-axis force and moment about the mass centroid from skin VTK."""
    import meshio
    import numpy as np

    from .verify_equilibrium import check

    target = report["target"]
    if key in FITTED:
        # At the original fixed-angle endpoint both routes should agree.
        table_path = base.INPUT / "equilibrium" / "comparison.csv"
        with table_path.open(encoding="utf-8-sig") as fp:
            [ref] = [r for r in csv.DictReader(fp) if r["case"] == key]
        [point] = [r for r in report["points"] if r["angle"] == float(ref["angle"])]
        if target["gridSHA256"] != ref["gridSHA256"]:
            raise ValueError("Fixed-angle reference uses a different grid")
        for name in (
            "cl",
            "cd",
            "maxDispMm",
            "maxMisesMPa",
            "skinMisesMPa",
            "skinMassKg",
            "payloadKg",
        ):
            np.testing.assert_allclose(point[name], float(ref[name]), rtol=1e-7, atol=1e-9)
    tests = []
    for row in report["points"]:
        folder = work / key / f"trial-{row['index']:02}"
        checks = check(folder, grid)
        out = folder / "final"
        stats = read(out / "stats.json")
        opt = read(out / "settings.json")
        audit = read(folder / "coupling.json")
        final = read(out / "report.json")
        settings = read(out / "loads.json")["volume"]["settings"]
        if (
            not target["structure"].items() <= audit["structure"].items() <= opt.items()
            or not target["structure"].items() <= settings.items() <= opt.items()
            or not opt["youngGpa"] == audit["youngGpa"] == target["youngGpa"]
            or opt["law"] != "neo"
            or stats["solidState"] != "converged"
            or stats["fixedNodes"]
            or stats["relative"] > opt["tolerance"]
            or stats["minJ"] <= 0
            or (out / "loads.tet").read_bytes() != tet.read_bytes()
            or any(
                r["settled"] != (i == len(audit["steps"]) - 1)
                or r["minFluidJ"] < 0.2
                or max(r["balanceN"], r["balanceNm"]) > 1e-4
                for i, r in enumerate(audit["steps"])
            )
        ):
            raise ValueError("Structural settings, convergence or mass check failed")
        skin = meshio.read(out / "skin.vtk")
        pos = skin.points.astype(float) + skin.point_data["CFD_wall_displacement_m"]
        a, b, c = pos.reshape(-1, 3, 3).transpose(1, 0, 2)
        pressure = skin.point_data["gauge_pressure_Pa"].reshape(-1, 1)
        f = -np.repeat(np.cross(b - a, c - a) / 6, 3, axis=0) * pressure
        cg = np.array([stats["cg" + axis] for axis in "XYZ"])
        moment = np.cross(pos - cg, f).sum(0)
        angle, beta = np.deg2rad([row["angle"], target["flow"]["sideslip"]])
        x, y, z = f.sum(0)
        axial = x * np.cos(angle) + z * np.sin(angle)
        force = [
            z * np.cos(angle) - x * np.sin(angle),
            axial * np.cos(beta) + y * np.sin(beta),
            y * np.cos(beta) - axial * np.sin(beta),
            moment[1],
        ]
        expected = [row[k] for k in ("liftN", "pressureDragN", "sideN", "pitchCgNm")]
        scale = target["areaM2"] * target["dynamicPa"]
        errs = (np.array(force) - expected) / scale
        errs[-1] /= target["lengthM"]
        if not np.max(abs(errs)) < 2e-8:
            raise ValueError("Mismatch integrating skin pressure about the centre of mass")
        if row["cgShiftM"] is not None:
            np.testing.assert_allclose(row["cgShiftM"], -moment[1] / z, rtol=1e-6, atol=1e-7)
        np.testing.assert_allclose(row["deltaN"], force[0] - target["weightN"], atol=scale * 1e-8)
        np.testing.assert_allclose(stats["inertialMassKg"], target["massKg"], rtol=1e-8)
        np.testing.assert_allclose(
            [row["maxDispMm"], row["maxMisesMPa"], row["skinMisesMPa"], row["cl"]],
            [stats["maxDispMm"], stats["maxMisesMPa"], stats["skinMisesMPa"], final["stats"]["cl"]],
            rtol=1e-8,
        )
        tests.append(
            {
                "case": key,
                "index": row["index"],
                "angle": row["angle"],
                "pressureError": float(abs(errs).max()),
                **checks,
            }
        )
    return tests


def surface(folder, g):
    """3D display fields sampled on the exact node IDs of the original grid."""
    import meshio
    import numpy as np

    skin = meshio.read(folder / "skin.vtk")
    n, tri = np.unique(g.faces, return_inverse=True)
    orig = g.xyz[n]
    tri = tri.reshape(-1, 3)
    ids = tri.ravel()
    np.testing.assert_array_equal(orig[ids].astype("<f4"), skin.points)

    def nodal(name):
        values = skin.point_data[name]
        rows = np.empty((len(n), values.shape[1]))
        rows[ids] = values
        np.testing.assert_array_equal(rows[ids], values)
        return rows

    xyz = np.load(folder / "xyz.npy", allow_pickle=False)[n]
    displacement = nodal("bonded_displacement_m")
    pressure = nodal("external_Cp")
    stress = skin.cell_data["membrane_von_Mises_MPa"][0].reshape(-1, 1)
    if not all(np.isfinite(arr).all() for arr in (orig, xyz, displacement, pressure, stress)):
        raise ValueError("Invalid display field")
    node = np.hstack([orig, displacement, pressure]).astype("<f4")
    return (
        node.tobytes() + tri.astype("<u4").tobytes() + stress.astype("<f4").tobytes(),
        len(n),
        len(tri),
    )


def inspect_case(work, key):
    grid, tet = paths(work, key)
    report, g, mesh = summary(work, key, grid, tet)
    checks = recheck(work, key, report, grid, tet)
    return report, g, mesh, checks


def products(work, key):
    _grid, _tet = paths(work, key)
    recipe_data = recipe(key)
    report, g, mesh, checks = inspect_case(work, key)
    index = report["selected"]
    p = work / key
    meta = {
        "key": key,
        **recipe_data,
        "fluidCells": len(g.cells),
        "solidCells": int(read(p / "trial-00/final/stats.json")["solidCells"]),
        "mesh": mesh,
        "search": report,
        "maxima": {
            k: max(abs(v[k]) for v in checks)
            for k in checks[0]
            if k not in {"case", "index", "angle"}
        },
    }
    raw = None
    if index is not None:
        raw, nodes, faces = surface(p / f"trial-{index:02}" / "final", g)
        meta["field"] = {
            "file": key + ".bin",
            "nodes": nodes,
            "faces": faces,
            "bytes": len(raw),
            "sha256": digest(raw),
        }
    summary_rows = [
        {
            "case": key,
            "resolution": meta["resolution"],
            "cells": meta["fluidCells"],
            "tetrahedra": meta["solidCells"],
            "mach": meta["flow"]["mach"],
            "staticPa": meta["flow"]["static_pa"],
            "sideslip": meta["flow"]["sideslip"],
            "areaM2": report["target"]["areaM2"],
            "weightN": report["target"]["weightN"],
            "targetCL": report["target"]["targetCL"],
            "state": report["state"],
            "selected": int(i == index),
            **item,
        }
        for i, item in enumerate(report["points"])
    ]
    return meta, raw, checks, summary_rows


def instructions(meta):
    subject = meta["key"]
    target = meta["search"]["target"]
    flags = [
        "body.eg3 loads.tet replay",
        f"--mass-kg {target['massKg']}",
        f"--lower {target['lower']} --upper {target['upper']}",
        f"--tolerance {target['relativeTolerance']} --trials {target['maxTrials']}",
        f"--mach {meta['flow']['mach']} --static-pa {meta['flow']['static_pa']}",
        f"--sideslip {meta['flow']['sideslip']} --method {meta['flow']['method']}",
    ]
    for key, value in sorted(meta["structure"].items()):
        if key not in {"support", "inertiaKg"}:
            flags.append(f"--set {key}={value}")
    args = " ".join(flags)
    return f"""Lift and weight • {subject} • v1.13.0

With one installed package and its [euler] dependencies, run one command
from this directory. Pick an unused output directory in place of replay.

python -m iaea.creative.volume.matched {args}
python -m aircraftplot.creative.volume.matched {args}

Read balance.json for the targets, termination state and selected trial.
Indices start at zero. Each trial-NN/final folder contains the last paired
3D flow and nonlinear structural solution. Open flow.vtk, solid.vtk and
skin.vtk with ParaView. Coordinates and displacements use metres. The
external pressure coefficient is dimensionless. Check field name suffixes
for Pa or MPa. Pitch is about the mass centroid, positive around +y.

See SOURCES.md for numerical data provenance and the separate terms
for each dataset. The automatic aircraft are generated concepts.
The fitted CRM geometry and the synthetic vertical fin are described in
examples/volume/crm and examples/volume/vertical at the same tag.

The solve compares wind-axis lift with gross weight. Inertia relief removes
unsupported rigid-body loads. It does not enforce thrust or moment balance.
Coarse inviscid grids can produce large numerical drag. These examples are
engineering exercises with assumed geometry, mass, materials and loads.
Do not use for flight planning, structural substantiation or certification.

Find the independent pressure and structural checks in checks.json.
SHA256SUMS covers every other file here. Check it with sha256sum -c SHA256SUMS.
https://github.com/muratataturo/IAEA/tree/v1.13.0/examples/volume/balance
https://github.com/muratataturo/AircraftPlot/tree/v1.13.0/examples/volume/balance
""".encode()


def archive(work, path, key, meta, checks):
    grid, tet = paths(work, key)
    files = {
        "README.txt": instructions(meta),
        "LICENSE": (base.ROOT / "LICENSE").read_bytes(),
        **{
            name: (creative.DATA / name).read_bytes()
            for name in ("SOURCES.md", "GPL-3.0.txt", "FAST-LICENSE.txt")
        },
        "analysis.json": encode(meta),
        "checks.json": encode(checks),
        "body.eg3": grid.read_bytes(),
        "loads.tet": tet.read_bytes(),
        "loads.stl": tet.with_name("loads.stl").read_bytes(),
    }
    if meta["mesh"]:
        files["mesh.json"] = grid.with_name("mesh.json").read_bytes()
        report = import_module(NAME + ".creative.__main__").report
        files["design.json"] = encode(report(meta["creative"]))
    with ZipFile(path, "x") as z:
        hashes = {}

        def store(name, raw):
            hashes[name] = digest(raw)
            add(z, name, raw)

        for name, data in files.items():
            store(name, data)
        folder = work / key
        for name in ("balance.json", "balance.csv"):
            store(name, (folder / name).read_bytes())
        for p in meta["search"]["points"]:
            sub = folder / f"trial-{p['index']:02}"
            for name in (
                "coupling.csv",
                "coupling.json",
                "final/flow.vtk",
                "final/history.csv",
                "final/loads.json",
                "final/loads.tet",
                "final/loads.stl",
                "final/report.json",
                "final/settings.json",
                "final/skin.vtk",
                "final/solid.vtk",
                "final/stats.json",
                "final/xyz.npy",
            ):
                f = sub / name
                store(f.relative_to(folder).as_posix(), f.read_bytes())
        add(
            z,
            "SHA256SUMS",
            "".join(v + "  " + k + "\n" for k, v in hashes.items()).encode(),
        )


def collect(work, keys, assets, out):
    if out.exists() or assets.exists():
        raise FileExistsError("Choose new output and archive directories")
    assets.mkdir(parents=True)
    out.mkdir(parents=True)
    items = []
    rows = []
    checks = []
    with ZipFile(out / "fields.zip", "x") as z:
        for key in keys:
            meta, raw, tests, trials = products(work, key)
            name = f"balance-{key}.zip"
            archive(work, assets / name, key, meta, tests)
            meta["archive"] = {
                "file": name,
                "sha256": digest((assets / name).read_bytes()),
                "bytes": (assets / name).stat().st_size,
            }
            if raw is not None:
                add(z, meta["field"]["file"], raw)
            items.append(meta)
            rows.extend(trials)
            checks.extend(tests)
            print(key, meta["search"]["state"], len(tests), meta["archive"]["bytes"], flush=True)
    table(out / "comparison.csv", rows)
    table(out / "checks.csv", checks)
    data = {
        "schema": "aero-weight-study/1",
        "cases": items,
        "hashes": {
            name: digest((out / name).read_bytes())
            for name in ("comparison.csv", "checks.csv", "fields.zip")
        },
    }
    (out / "study.json.gz").write_bytes(gzip.compress(encode(data), mtime=0))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("work", type=Path)
    p.add_argument("--cases", nargs="+", choices=list(CASES), default=list(CASES))
    p.add_argument("--phase", choices=["solve", "check", "package"], default="solve")
    p.add_argument("--assets", type=Path)
    p.add_argument("--out", type=Path)
    a = p.parse_args()
    if len(set(a.cases)) != len(a.cases):
        p.error("Use distinct cases")
    if a.phase == "package":
        collect(a.work, a.cases, a.assets or a.work / "archives", a.out or a.work / "web")
    else:
        for key in a.cases:
            if a.phase == "check" or (a.work / key / "balance.json").exists():
                print(key, inspect_case(a.work, key)[0]["state"], flush=True)
            else:
                solve(a.work, key)


if __name__ == "__main__":
    main()
