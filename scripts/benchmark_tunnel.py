"""Compare the DPW8 equivalent beam with independent measured twist from NTF 197.

Use the existing WBT SU2 results and NASA wind-tunnel runs. The workflow does
not fit the load, bending stiffness, offsets, or torsion to the measurements.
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

from .benchmark_crm import PACKAGE, ROOT, RUNS, interpolate, write
from .package_su2 import verify_loads
from .volume_web import add

tunnel = import_module(PACKAGE + ".creative.volume.tunnel")
SOURCE = ROOT / "examples/volume"
CASES = ("tail85", "tail-70", "tail-87", "tail-a30", "tail-a35")
DIMS = ("Fx_lbf", "Fy_lbf", "Fz_lbf", "Mx_lbf_in", "My_lbf_in", "Mz_lbf_in")


def read_table(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def observations(data, key, reference):
    angle = float(reference["alpha"])
    mach = round(float(reference["nominalMach"]) * 100)
    baseline = read_table(SOURCE / "crm/interpolation.csv")
    rows = []
    for run in RUNS["wbt"][mach]:
        path = data / f"t197R{run}.csv"
        p = interpolate(path, run, "wbt", mach, angle)
        (recorded,) = (r for r in baseline if r["case"] == key and int(r["run"]) == run)
        if recorded["sha256"] != p["sha256"] or recorded["source"] != p["source"]:
            raise ValueError("Expected the official NTF 197 data used in the WBT benchmark")
        vals = {int(float(r["POINT"])): r for r in read_table(path)}
        a, b = vals[p["left"]], vals[p["right"]]
        t = p["weight"]
        cols = ["QWALL", *[f"THETA{i}" for i in range(1, 7)]]
        sampled = {k: (1.0 - t) * float(a[k]) + t * float(b[k]) for k in cols}
        if (
            not all(math.isfinite(v) for v in sampled.values())
            or not 1000 < sampled["QWALL"] < 1500
        ):
            raise ValueError("Invalid measured pressure or twist")
        rows.append({"case": key, "angle": angle, "nominalMach": mach / 100, **p, **sampled})
    if abs(np.mean([r["CL"] for r in rows]) - float(reference["measuredCL"])) > 1e-9:
        raise ValueError("Reference CL does not match the published measured runs")
    return rows


def pressure(run, ref):
    verify_loads(run)
    recipe = json.loads((run / "loads.json").read_bytes())
    p = recipe["pressure"]
    raw = json.loads((run / "integrals.json").read_bytes())
    geometry = recipe["geometry"]
    surface = run / "loads.stl"
    if (
        sha256(surface.read_bytes()).hexdigest() != geometry["sha256"]
        or sha256((run / "fluid.su2").read_bytes()).hexdigest() != ref["meshSHA256"]
        or p["method"] != "roe-muscl"
        or p["schema"] != "aero-pressure/1"
        or p["angle"] != float(ref["alpha"])
        or p["mach"] != float(ref["nominalMach"])
        or p["logRho"] > -8
        or p["sideslip"] != 0
        or raw["CL"] != float(ref["CL"])
        or raw["CD"] != float(ref["CD"])
    ):
        raise ValueError("Use the five published, converged WBT cases")
    xyz = np.fromfile(surface, offset=84, dtype="3f4,(3,3)f4,i2")["f1"].astype(float)
    return xyz, np.asarray(p["cp"]).reshape(-1, 3)


def evaluate(bdf, data, cases):
    b = tunnel.read(bdf)
    refs = {r["case"]: r for r in read_table(SOURCE / "crm/wind-tunnel.csv")}
    readings, forces, twist, reports = [], [], [], []
    for key in CASES:
        ref = refs[key]
        rows = observations(data, key, ref)
        readings.extend(rows)
        q = float(np.mean([r["QWALL"] for r in rows]))
        observed = np.asarray([[r[f"THETA{i}"] for i in range(1, 7)] for r in rows])
        case = cases / key
        xyz, cp = pressure(case, ref)
        loads, df, dm = tunnel.project(b, xyz, cp, dynamic_psf=q)
        for i, f in enumerate(loads):
            forces.append(dict(case=key, grid=i + 1, **dict(zip(DIMS, f, strict=True))))
        a, ei, gj, checks = tunnel.compliance(b, loads)
        subset, _, _ = tunnel.project(b, xyz, cp, dynamic_psf=q, inside=4.0)
        cut = tunnel.sample(b, tunnel.solve(b, subset)[0])
        measured = observed.mean(axis=0)
        delta = a - measured
        for i, eta in enumerate(tunnel.STATIONS):
            twist.append(
                {
                    "case": key,
                    "mach": ref["nominalMach"],
                    "alpha": ref["alpha"],
                    "repeats": len(rows),
                    "qPsf": q,
                    "eta": eta,
                    "measuredDeg": measured[i],
                    "minimumDeg": observed[:, i].min(),
                    "maximumDeg": observed[:, i].max(),
                    "calculatedDeg": a[i],
                    "errorDeg": delta[i],
                    "bendingDeg": ei[i],
                    "torsionDeg": gj[i],
                    "cut4mDeg": cut[i],
                }
            )
        reports.append(
            dict(
                case=key,
                measuredCL=ref["measuredCL"],
                calculatedCL=ref["CL"],
                meanAbsErrorDeg=float(np.abs(delta[1:]).mean()),
                rmseDeg=float(np.sqrt(np.mean(delta[1:] ** 2))),
                maxAbsErrorDeg=float(max(abs(delta[1:]))),
                cutSensitivityDeg=float(max(abs(a - cut))),
                loadsSHA256=sha256((case / "loads.json").read_bytes()).hexdigest(),
                deckSHA256=tunnel.SOURCE,
                forceErrorLbf=df,
                momentErrorLbfIn=dm,
                **checks,
            )
        )
    return {
        "twist.csv": twist,
        "readings.csv": readings,
        "resultants.csv": forces,
        "verification.csv": reports,
    }


def archive(path, cases):
    folder = SOURCE / "tunnel"
    with ZipFile(path, "x") as z:
        hashes = []

        def include(name, p):
            content = p.read_bytes()
            add(z, name, content)
            hashes.append(f"{sha256(content).hexdigest()}  {name}\n")

        for name in ("LICENSE", "VOLUME.md"):
            include(name, ROOT / name)
        for name in (
            "README.md",
            "twist.csv",
            "readings.csv",
            "resultants.csv",
            "verification.csv",
        ):
            include(name, folder / name)
        for key in CASES:
            for name in (
                "wing.cfg",
                "fluid.su2",
                "surface.csv",
                "history.csv",
                "flow.vtu",
                "loads.stl",
                "loads.json",
                "integrals.json",
                "mesh.json",
            ):
                include(key + "/" + name, cases / key / name)
        add(z, "SHA256SUMS.txt", "".join(hashes).encode())


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("beam", type=Path)
    p.add_argument("measurements", type=Path)
    p.add_argument("calculations", type=Path)
    p.add_argument("--output", type=Path, help="A new folder for all four CSV tables")
    p.add_argument(
        "--archive", type=Path, help="Publish checked WBT flow fields and pressure results"
    )
    a = p.parse_args()
    result = evaluate(a.beam, a.measurements, a.calculations)
    if a.output:
        a.output.mkdir(exist_ok=False, parents=True)
        for name, rows in result.items():
            write(a.output / name, rows)
    for r in result["verification.csv"]:
        print(r["case"], "twist RMSE, deg", r["rmseDeg"])
    if a.archive:
        for name, rows in result.items():
            check = read_table(SOURCE / "tunnel" / name)
            if any(
                {k: str(v) for k, v in row.items()} != saved
                for row, saved in zip(rows, check, strict=True)
            ):
                raise ValueError("Recomputed study differs from the published " + name)
        archive(a.archive, a.calculations)


if __name__ == "__main__":
    main()
