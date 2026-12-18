"""Prepare and audit paired WBNPT / WBNPTV cases on the NASA CRM.

The SU2 runs are separate. A paired incidence or angle of sideslip uses the
same mesh within one configuration. The grids differ between configurations.
"""

import argparse
import json
import math
import shutil
from importlib import import_module
from pathlib import Path

from .benchmark_crm import PACKAGE, crm, su2, write

vertical = import_module(PACKAGE + ".creative.volume.vertical")
volume = import_module(PACKAGE + ".creative.volume")

CASES = {
    "ref85": ("WBNPT", 0.85, 0.0),
    "ref35": ("WBNPT", 0.35, 0.0),
    "ref85p": ("WBNPT", 0.85, 3.0),
    "ref85n": ("WBNPT", 0.85, -3.0),
    "fin85": ("WBNPTV", 0.85, 0.0),
    "fin35": ("WBNPTV", 0.35, 0.0),
    "fin85p": ("WBNPTV", 0.85, 3.0),
    "fin85n": ("WBNPTV", 0.85, -3.0),
}


def prepare(step, fin, destination):
    """Generate one external mesh per configuration and one config per case."""
    destination.mkdir(parents=True, exist_ok=False)
    first = {}
    for key, (shape, mach, beta) in CASES.items():
        case = destination / key
        if shape not in first:
            if shape == "WBNPTV":
                data, geometry = vertical.build(step, fin)
            else:
                data, geometry = crm.build(step, configuration="wbnpt", mesh="fine")
            (destination / (shape + ".stl")).write_bytes(data)
            su2.dump(destination / (shape + ".json"), geometry)
            body = su2.Surface.load(data, area_m2=crm.REFERENCE_AREA)
            su2.prepare(
                case,
                body,
                mach=mach,
                angle=2.5,
                sideslip=beta,
                size=0.018,
                keep_surface=True,
                muscl=True,
                origin=crm.ORIGIN,
            )
            first[shape] = case
        else:
            base = first[shape]
            case.mkdir()
            for name in ("fluid.su2", "mesh.json"):
                shutil.copyfile(base / name, case / name)
            cfg = (base / "wing.cfg").read_text(encoding="ascii")
            cfg = cfg.replace("MACH_NUMBER= 0.85\n", f"MACH_NUMBER= {mach}\n")
            cfg = cfg.replace("SIDESLIP_ANGLE= 0.0\n", f"SIDESLIP_ANGLE= {beta}\n")
            (case / "wing.cfg").write_text(cfg, encoding="ascii")
        print(key, shape, mach, beta, flush=True)


def summary(case, key):
    shape, mach, beta = CASES[key]
    cfg = su2.parameters(case)
    result = json.loads((case / "integrals.json").read_bytes())
    inputs = json.loads((case / "loads.json").read_bytes())
    mesh = json.loads((case / "mesh.json").read_bytes())
    structural = json.loads((case / "solid.json").read_bytes())
    if (
        cfg.get("MUSCL_FLOW") != "YES"
        or cfg.get("SLOPE_LIMITER_FLOW") != "BARTH_JESPERSEN"
        or result["angle"] != 2.5
        or result["mach"] != mach
        or result["sideslip"] != beta
        or result["logRho"] > -8
        or result["integrationError"] > 1e-7
        or inputs["geometry"]["areaM2"] != crm.REFERENCE_AREA
        or any(
            float(cfg["REF_ORIGIN_MOMENT_" + axis]) != x
            for axis, x in zip("XYZ", crm.ORIGIN, strict=True)
        )
    ):
        raise ValueError("Check the solver, reference axes, residual, loads and case labels")
    body = volume.Surface.load(
        case / "loads.stl",
        area_m2=crm.REFERENCE_AREA,
        expected=inputs["geometry"]["sha256"],
        pressure=inputs["pressure"],
        tetra=case / "loads.tet",
        expected_tetra=inputs["tetraSha256"],
    )
    stats = volume.solve(body, inputs["volume"]["settings"], fields=False, budget=384).stats
    if (
        stats["solidState"] != "converged"
        or stats["minJ"] <= 0
        or max(
            abs(result[k] - stats[field]) for k, field in (("CL", "meanLift"), ("CD", "meanDrag"))
        )
        > 2e-6
    ):
        raise ValueError("Unbalanced structural field")
    return {
        "case": key,
        "configuration": shape,
        **{
            k: result[k]
            for k in (
                "mach",
                "angle",
                "sideslip",
                "qPa",
                "cells",
                "iterations",
                "logRho",
                "CL",
                "CD",
                "CSF",
                "CFx",
                "CFy",
                "CFz",
                "CMx",
                "CMy",
                "CMz",
                "integrationError",
            )
        },
        "referenceLengthM": float(cfg["REF_LENGTH"]),
        "tet4": int(stats["solidCells"]),
        "maxDispMm": stats["maxDispMm"],
        "maxMisesMPa": stats["maxMisesMPa"],
        "misesP99MPa": stats["misesP99MPa"],
        "misesP999MPa": stats["misesP999MPa"],
        "maxFreeMisesMPa": stats["maxFreeMisesMPa"],
        "peakAtSupport": stats["peakAtSupport"],
        "minJ": stats["minJ"],
        "relative": stats["relative"],
        "minSICN": structural["minSICN"],
        "solidWarning": " | ".join(structural["warnings"]),
        "flowSHA256": mesh["meshSha256"],
        "surfaceSHA256": body.digest,
        "solidSHA256": inputs["tetraSha256"],
    }


def slopes(rows):
    """Odd slope over ±3 degrees in body axes and even residual relative to zero."""
    result = []
    for name in ("ref85", "fin85"):
        values = {x["case"]: x for x in rows}
        a, z, b = (values[name + x] for x in ("n", "", "p"))
        for key in ("surfaceSHA256", "flowSHA256", "solidSHA256", "referenceLengthM"):
            if len({x[key] for x in (a, z, b, values[name.replace("85", "35")])}) != 1:
                raise ValueError("Use one mesh and moment scale per configuration")
        if [x["sideslip"] for x in (a, z, b)] != [-3, 0, 3]:
            raise ValueError("Need a symmetric sideslip sweep")
        out = {"configuration": z["configuration"], "referenceLengthM": z["referenceLengthM"]}
        for field in ("CFy", "CMz", "CMx"):
            out[field + "PerRad"] = (b[field] - a[field]) / math.radians(6)
            out[field + "AtZero"] = z[field]
            out[field + "EvenResidual"] = (a[field] + b[field]) / 2 - z[field]
        result.append(out)
    return result


def collect(directory, regenerate):
    rows = []
    for key in CASES:
        case = directory / key
        if regenerate:
            su2.collect(case)
            su2.fit(case, size=0.014, optimize=True)
        r = summary(case, key)
        rows.append(r)
        print(key, r["CFy"], r["CMz"], r["maxDispMm"], flush=True)
    derivatives = slopes(rows)
    write(directory / "sideslip.csv", rows)
    write(directory / "slopes.csv", derivatives)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    p = parser.add_subparsers(dest="command", required=True)
    make = p.add_parser("prepare")
    make.add_argument("step", type=Path)
    make.add_argument("fin", type=Path)
    make.add_argument("directory", type=Path)
    run = p.add_parser("collect")
    run.add_argument("directory", type=Path)
    run.add_argument(
        "--reuse", action="store_true", help="Reuse previously collected and fitted loads"
    )
    args = parser.parse_args()
    if args.command == "prepare":
        prepare(args.step, args.fin, args.directory)
    else:
        collect(args.directory, not args.reuse)


if __name__ == "__main__":
    main()
