"""Compare interactive Euler pressure to a separate SU2 Roe 1 solve on identical grids.

The prepare command only writes grids and configuration. Run SU2_CFD wing.cfg
in each directory, then collect the independent surface and force checks.
"""

import argparse
import csv
import json
from pathlib import Path
from shutil import copyfile

import numpy as np

from .benchmark_euler import INPUT, STUDIES, e

COEFFICIENTS = ("CL", "CD", "CSF", "CFx", "CFy", "CFz", "CMx", "CMy", "CMz")
KEYS = ("cl", "cd", "cs", "forceX", "forceY", "forceZ", "cmx", "cmy", "cmz")


def config(grid, mach, alpha, beta):
    # Keep the checked first-order lifting-body configuration, changing
    # only geometry, freestream and output volume.
    source = (INPUT / "su2" / "wing.cfg").read_text(encoding="ascii")
    values = {
        "MACH_NUMBER": mach,
        "AOA": alpha,
        "SIDESLIP_ANGLE": beta,
        "REF_LENGTH": grid.length,
        "REF_AREA": grid.area,
        "REF_ORIGIN_MOMENT_X": grid.origin[0],
        "REF_ORIGIN_MOMENT_Y": grid.origin[1],
        "REF_ORIGIN_MOMENT_Z": grid.origin[2],
        "OUTPUT_FILES": "( SURFACE_CSV )",
    }
    lines = []
    for line in source.splitlines():
        k = line.partition("=")[0].strip()
        lines.append(f"{k}= {values.pop(k)}" if k in values else line)
    if values or "MUSCL_FLOW= NO" not in lines:
        raise ValueError("Missing baseline configuration entry")
    return "\n".join(lines) + "\n"


def prepare(args):
    args.work.mkdir(parents=True, exist_ok=False)
    for case, (key, _, m, a, b) in STUDIES.items():
        dest = args.work / case
        dest.mkdir()
        src = getattr(args, key)
        grid = e.Grid.read(INPUT / "euler" / (key + ".eg3"))
        (dest / "wing.cfg").write_text(config(grid, m, a, b), encoding="ascii")
        copyfile(src / "fluid.su2", dest / "fluid.su2")
        if e.pack(dest) != grid.data:
            raise ValueError(f"Wrong mesh supplied for {key}")


def check(work, fields, case):
    key, _, m, a, b = STUDIES[case]
    folder = work / case
    grid = e.Grid.read(INPUT / "euler" / (key + ".eg3"))
    if (folder / "wing.cfg").read_text(encoding="ascii") != config(grid, m, a, b) or e.pack(
        folder
    ) != grid.data:
        raise ValueError(f"Grid or conditions changed for {case}")
    ref = e.su2.history_row(folder / "history.csv")
    if ref["rms[Rho]"] > -9:
        raise ValueError(f"Unsettled SU2 flow for {case}")
    cp = e.su2.surface_values(
        folder / "surface.csv", grid.xyz, grid.faces, 101325, e.su2.dynamic_pressure(101325, m)
    )
    tri = grid.xyz[grid.faces]
    cf = e.su2.coefficients(tri, cp, grid.area, grid.length, grid.origin)
    if not np.allclose(cf, [ref[k] for k in COEFFICIENTS[-6:]], rtol=0, atol=1e-8):
        raise ValueError("SU2 surface pressure disagrees with integrated loads")
    weights = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
    for method in e.METHODS:
        src = fields / (case + "-" + method)
        record = json.loads((src / "report.json").read_bytes())
        s = record["stats"]
        if (
            record["inputs"]
            != {
                "mach": m,
                "angle": a,
                "sideslip": b,
                "method": method,
                "staticPa": 101325,
                "gridSHA256": e.sha256(grid.data).hexdigest(),
                "kernelSHA256": e.sha256((e.BASE / "roe.wasm").read_bytes()).hexdigest(),
            }
            or not s["settled"]
        ):
            raise ValueError(f"Cases differ for {case} {method}")
        p = json.loads((src / "loads.json").read_bytes())["pressure"]
        values = np.asarray(p["cp"]).reshape(cp.shape)
        local = e.su2.coefficients(tri, values, grid.area, grid.length, grid.origin)
        if not np.allclose(local, [s[k] for k in KEYS[-6:]], atol=1e-9, rtol=0):
            raise ValueError("Local pressure disagrees with integrated loads")
        err = values - cp
        yield dict(
            case=case,
            method=method,
            su2Iterations=int(ref["Inner_Iter"]) + 1,
            su2LogRho=ref["rms[Rho]"],
            su2CL=ref["CL"],
            su2CD=ref["CD"],
            su2CMy=ref["CMy"],
            cpRms=float(np.sqrt(np.average(np.mean(err**2, axis=1), weights=weights))),
            cpMax=float(np.abs(err).max()),
            **{"d" + k: s[j] - ref[k] for k, j in zip(COEFFICIENTS, KEYS, strict=True)},
        )


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)
    prep = sub.add_parser("prepare")
    prep.add_argument("work", type=Path)
    for key in ("body", "bwb", "crm", "fin"):
        prep.add_argument(
            "--" + key, type=Path, required=True, help="Directory with original fluid.su2"
        )
    read = sub.add_parser("collect")
    read.add_argument("work", type=Path)
    read.add_argument("fields", type=Path, help="Output of scripts.benchmark_euler")
    read.add_argument("csv", type=Path)
    a = p.parse_args()
    if a.command == "prepare":
        prepare(a)
        return
    rows = [row for case in STUDIES for row in check(a.work, a.fields, case)]
    with a.csv.open("x", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


if __name__ == "__main__":
    main()
