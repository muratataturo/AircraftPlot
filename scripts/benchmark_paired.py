"""Repeat the paired-grid study and compare its rigid projected wall to SU2.

solve creates both grids, runs two-way coupling with the mirror wall and solves
a separate rigid projected wall. Run SU2_CFD on each su2/wing.cfg before
collect. No executable or input file is ever fetched or launched by this script.
"""

import argparse
import csv
import json
import math
from hashlib import sha256
from importlib import import_module
from pathlib import Path
from zipfile import ZipFile

import numpy as np

from .benchmark_euler import INPUT, NAME, ROOT, e, v
from .compare_euler import COEFFICIENTS, KEYS
from .package_euler import FILES, compare, fields
from .volume_web import add

creative = import_module(NAME + ".creative")
paired = import_module(v.__name__ + ".paired")
equilibrium = import_module(v.__name__ + ".equilibrium")
KEYS_AIRFRAME = ("box", "bwb", "evlift", "solar", "freya", "oa-a320")
RESOLUTIONS = (32, 48, 64)
CASES = [(k, n) for k in KEYS_AIRFRAME for n in RESOLUTIONS]
EXAMPLE = INPUT / "paired"
FLOW = {"mach": 0.35, "angle": 5, "sideslip": 0}


def read(path):
    return json.loads(path.read_bytes())


def solve(directory, key, n):
    pair = paired.generate(creative.design(key), n)
    pair.write(directory)
    paired.export_su2(pair.grid, directory / "su2", **FLOW)
    audit = equilibrium.run(
        directory / "body.eg3",
        directory / "loads.tet",
        output=directory / "fsi",
        method="mirror",
        **FLOW,
    )
    if not audit["settled"]:
        raise ValueError("Outer coupling did not settle")
    projected = e.solve(pair.grid, method="projected", **FLOW)
    projected.write(directory / "projected")
    if not projected.stats["settled"]:
        raise ValueError("Rigid projected flow did not settle")


def independent(directory, grid):
    """Same rigid airframe, tetrahedra, incident flow and pressure convention."""
    src = directory / "su2"
    local = directory / "projected"
    cfg = e.su2.parameters(src)
    if (
        float(cfg["MACH_NUMBER"]),
        float(cfg["AOA"]),
        float(cfg["SIDESLIP_ANGLE"]),
        float(cfg["FREESTREAM_PRESSURE"]),
        cfg["MUSCL_FLOW"],
    ) != (0.35, 5, 0, 101325, "NO"):
        raise ValueError("The SU2 case uses different conditions")
    if e.pack(src) != grid.data:
        raise ValueError("Different fluid mesh or reference system")
    ref = e.su2.collect(src)
    record = read(local / "report.json")
    s = record["stats"]
    if (
        record["inputs"]
        != dict(
            FLOW,
            staticPa=101325,
            method="projected",
            gridSHA256=sha256(grid.data).hexdigest(),
            kernelSHA256=sha256((e.BASE / "roe.wasm").read_bytes()).hexdigest(),
        )
        or not s["settled"]
        or ref["logRho"] > -9
    ):
        raise ValueError("Incomplete projected-wall comparison")
    for folder in (src, local):
        if (folder / "loads.stl").read_bytes() != grid.stl:
            raise ValueError("Wrong pressure location")
    tri = grid.xyz[grid.faces]
    values = np.asarray(read(local / "loads.json")["pressure"]["cp"]).reshape(-1, 3)
    cp = np.asarray(read(src / "loads.json")["pressure"]["cp"]).reshape(-1, 3)
    integrated = e.su2.coefficients(tri, values, grid.area, grid.length, grid.origin)
    if not np.allclose(integrated, [s[k] for k in KEYS[-6:]], atol=1e-9, rtol=0):
        raise ValueError("Static pressure does not reproduce the forces and moments")
    area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
    return {
        "su2Iterations": ref["iterations"],
        "su2LogRho": ref["logRho"],
        "su2CL": ref["CL"],
        "su2CD": ref["CD"],
        "su2CMy": ref["CMy"],
        "projectedCL": s["cl"],
        "projectedCD": s["cd"],
        "pressureGap": s["pressureGap"],
        "projectedSteps": s["iteration"],
        "cpRms": float(np.sqrt(np.average(np.mean((values - cp) ** 2, axis=1), weights=area))),
        "cpMax": float(np.max(abs(values - cp))),
        **{"d" + k: s[j] - ref[k] for k, j in zip(COEFFICIENTS, KEYS, strict=True)},
    }


def row(work, key, n, replay=False):
    directory = work / f"{key}-{n}"
    pair = paired.generate(creative.design(key), n)
    m = pair.report
    if read(directory / "mesh.json") != m or any(
        (directory / name).read_bytes() != raw
        for name, raw in (
            ("body.eg3", pair.grid.data),
            ("loads.stl", pair.grid.stl),
            ("loads.tet", pair.tetra),
        )
    ):
        raise ValueError(f"Cannot reproduce {key} at {n}")
    audit = read(directory / "fsi/coupling.json")
    steps = audit["steps"]
    first, last = steps[0], steps[-1]
    final = directory / "fsi/final"
    stats = read(final / "report.json")["stats"]
    if (
        not audit["settled"]
        or not last["settled"]
        or not stats["settled"]
        or audit["inputs"]
        != dict(
            FLOW,
            method="mirror",
            staticPa=101325,
            gridSHA256=m["gridSHA256"],
            kernelSHA256=sha256((e.BASE / "roe.wasm").read_bytes()).hexdigest(),
        )
        or (
            audit["youngGpa"],
            audit["poisson"],
            audit["clampPct"],
            audit["mountPct"],
            audit["relaxation"],
        )
        != (70, 0.3, 12, 42, 1)
        or [a["iteration"] for a in steps] != list(range(len(steps)))
        or stats["pressureGap"] != 0
        or stats["cl"] != last["cl"]
        or last["gapMm"] > 0.05
        or last["relativeL2"] > 1e-4
        or max(last[k] for k in ("deltaCL", "deltaCD", "deltaCMy")) > 1e-5
        or any(a["forceError"] > 1e-9 or min(a["minJ"], a["minFluidJ"]) <= 0 for a in steps)
    ):
        raise ValueError("Invalid coupled solution")
    if replay:
        fields(final, pair.grid, directory, last, moved=True)
    return {
        "key": key,
        **{
            k: m[k]
            for k in (
                "resolution",
                "domainScale",
                "pitchM",
                "fluidNodes",
                "fluidCells",
                "skinFaces",
                "solidNodes",
                "solidCells",
                "fluidQualityMin",
                "solidQualityMin",
                "smoothingSteps",
                "solidVolumeM3",
                "referenceVolumeM3",
                "volumeDifferencePct",
                "volumeError",
                "gridSHA256",
                "stlSHA256",
                "tetraSHA256",
            )
        },
        "steps": len(steps),
        "flowIterations": sum(a["inner"] for a in steps),
        "initialCL": first["cl"],
        "initialCD": first["cd"],
        "initialDispMm": first["maxDispMm"],
        **{
            k: last[k]
            for k in (
                "cl",
                "cd",
                "cmy",
                "maxDispMm",
                "maxMisesMPa",
                "minJ",
                "gapMm",
                "relativeL2",
                "minFluidJ",
                "harmonicResidual",
            )
        },
        "forceError": max(a["forceError"] for a in steps),
        "relative": stats["relative"],
        "momentumError": stats["momentumError"],
        **independent(directory, pair.grid),
    }


def domains(work, *, generate=False, replay=False):
    """Keep the wall and solid fixed. Vary only the external extent of two cases."""
    for key in ("box", "bwb"):
        reference = paired.generate(creative.design(key), 32)
        for scale in (4, 8, 16):
            directory = work / (f"{key}-32" if scale == 8 else f"{key}-32-x{scale}")
            pair = paired.generate(creative.design(key), 32, scale=scale)
            if pair.grid.stl != reference.grid.stl or pair.tetra != reference.tetra:
                raise ValueError("Changing farfield extent altered the solid")
            if generate and scale != 8:
                pair.write(directory)
                equilibrium.run(
                    directory / "body.eg3",
                    directory / "loads.tet",
                    output=directory / "fsi",
                    method="mirror",
                    **FLOW,
                )
            m = pair.report
            audit = read(directory / "fsi/coupling.json")
            steps = audit["steps"]
            last = steps[-1]
            if (
                not audit["settled"]
                or audit["inputs"]["gridSHA256"] != m["gridSHA256"]
                or (directory / "body.eg3").read_bytes() != pair.grid.data
                or (directory / "loads.tet").read_bytes() != pair.tetra
                or (directory / "loads.stl").read_bytes() != pair.grid.stl
                or not last["settled"]
                or max(a["forceError"] for a in steps) > 1e-9
            ):
                raise ValueError("Incomplete domain size comparison")
            if replay and scale != 8:
                fields(directory / "fsi/final", pair.grid, directory, last, moved=True)
            yield {
                "key": key,
                "resolution": 32,
                "domainScale": scale,
                **{
                    k: m[k]
                    for k in ("halfWidthM", "fluidCells", "solidCells", "gridSHA256", "tetraSHA256")
                },
                **{
                    k: last[k]
                    for k in ("cl", "cd", "maxDispMm", "maxMisesMPa", "relativeL2", "gapMm")
                },
            }


def save_table(path, rows):
    with path.open("x", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def package(work, output, rows):
    with (EXAMPLE / "comparison.csv").open(encoding="utf-8") as f:
        compare(rows, list(csv.DictReader(f)))
    with (EXAMPLE / "domain.csv").open(encoding="utf-8") as f:
        compare(list(domains(work, replay=True)), list(csv.DictReader(f)))
    manifest = []
    with ZipFile(output, "x") as z:

        def include(name, path):
            data = path.read_bytes()
            add(z, name, data)
            manifest.append(f"{sha256(data).hexdigest()}  {name}\n")

        for name in ("LICENSE", "VOLUME.md"):
            include(name, ROOT / name)
        for name in ("README.md", "comparison.csv", "domain.csv"):
            include(name, EXAMPLE / name)
        for name in ("paired.c", "subcells.h", "relax.h", "paired.wasm", "kernel.wasm", "roe.wasm"):
            include("solver/" + name, e.BASE / name)
        cases = [f"{k}-{n}" for k, n in CASES]
        extra = [f"{k}-32-x{s}" for k in ("box", "bwb") for s in (4, 16)]
        for case in cases + extra:
            p = work / case
            for name in (
                "mesh.json",
                "body.eg3",
                "loads.stl",
                "loads.tet",
                "fsi/coupling.csv",
                "fsi/coupling.json",
            ):
                include(case + "/" + name, p / name)
            for name in (*FILES, "xyz.npy", "solid.vtk"):
                include(case + "/fsi/final/" + name, p / "fsi/final" / name)
            if case in extra:
                continue
            for name in FILES:
                if name != "loads.tet":
                    include(case + "/projected/" + name, p / "projected" / name)
            for name in (
                "fluid.su2",
                "wing.cfg",
                "history.csv",
                "surface.csv",
                "loads.json",
                "integrals.json",
                "loads.stl",
            ):
                include(case + "/su2/" + name, p / "su2" / name)
        add(z, "SHA256SUMS.txt", "".join(manifest).encode())


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="action", required=True)
    run = sub.add_parser("solve")
    run.add_argument("work", type=Path)
    run.add_argument("--key", choices=KEYS_AIRFRAME)
    run.add_argument("--grid", type=int, choices=RESOLUTIONS)
    for action in ("collect", "package"):
        a = sub.add_parser(action)
        a.add_argument("work", type=Path)
        a.add_argument("output", type=Path, help="New comparison CSV or release ZIP")
    group = sub.add_parser("domain")
    group.add_argument("work", type=Path)
    group.add_argument("output", type=Path)
    group.add_argument("--generate", action="store_true")
    args = p.parse_args()
    if args.action == "domain":
        save_table(args.output, list(domains(args.work, generate=args.generate)))
        return
    rows = []
    for key, n in CASES:
        if args.action == "solve":
            if args.key in (key, None) and args.grid in (n, None):
                print(key, n, flush=True)
                solve(args.work / f"{key}-{n}", key, n)
            continue
        r = row(args.work, key, n, replay=args.action == "package")
        if any(isinstance(v, float) and not math.isfinite(v) for v in r.values()):
            raise ValueError("Non-finite metric")
        rows.append(r)
        print(key, n, r["cl"], r["maxDispMm"], r["cpRms"], flush=True)
    if args.action == "collect":
        save_table(args.output, rows)
    if args.action == "package":
        package(args.work, args.output, rows)


if __name__ == "__main__":
    main()
