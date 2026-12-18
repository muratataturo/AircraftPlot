"""Compare the DPW4 WB interpolation to independent fixed-angle SU2 results."""

import argparse
import csv
import json
import math
from importlib import import_module
from pathlib import Path

from .benchmark_crm import DPW, PACKAGE, write

grid = import_module(PACKAGE + ".creative.volume.rans.grid")
solution = import_module(PACKAGE + ".creative.volume.rans.solution")
restart = import_module(PACKAGE + ".creative.volume.rans.restart")
DPW4 = "https://www.aiaa-dpw.org/Workshop4/wind_tunnel_data_4.html"


def sample(ugrid, run):
    cfg = solution.options(run)
    if (cfg["mach"], cfg["angle"], cfg["temperature"], cfg["reynolds"]) != (
        grid.REFERENCE_MACH,
        grid.ANGLE,
        grid.TEMP,
        grid.REYNOLDS,
    ):
        raise ValueError("Use the reference Mach, incidence, temperature and Re")
    chain, _ = restart.earlier(run, cfg)
    a = solution.status(run / "history.csv")
    if not a["settled"]:
        raise ValueError("Unsettled RANS history")
    g = grid.read(ugrid, level=cfg["level"])
    solution.wall(g, run, cfg["mach"], cfg["angle"], a)
    return {
        "level": cfg["level"],
        "nodes": len(g.xyz),
        "cells": len(g.hexes),
        "wallQuads": len(g.body),
        "iterations": a["iterations"] + sum(s["result"]["iterations"] for s in chain),
        "logRho": a["logRho"],
        "logNu": a["logNu"],
        "CL": a["half"]["CL"],
        "CD": a["half"]["CD"],
        "CMy": a["half"]["CMy"],
        "pressureCD": a["pressureHalf"]["CD"],
        "viscousCD": a["viscousHalf"]["CD"],
        "medianYPlus": a["yPlus"]["median"],
        "maxYPlus": a["yPlus"]["max"],
        "range100CL": a["range100"]["CL"],
        "range100CD": a["range100"]["CD"],
        "range100CMy": a["range100"]["CMy"],
        "meshSHA256": grid.MESHES[cfg["level"]],
    }


def comparison(euler, primary):
    """Normalize both pitching moments to the same reference chord."""
    lines = (euler / "wing.cfg").read_text(encoding="ascii").splitlines()
    p = dict([v.strip() for v in line.split("=", 1)] for line in lines if "=" in line)
    if (
        p["SOLVER"] != "EULER"
        or p["MUSCL_FLOW"] != "YES"
        or tuple(float(p["REF_ORIGIN_MOMENT_" + axis]) for axis in "XYZ") != grid.ORIGIN
        or float(p["REF_AREA"]) != grid.AREA
        or float(p["AOA"]) != grid.ANGLE
        or float(p["MACH_NUMBER"]) != grid.REFERENCE_MACH
    ):
        raise ValueError("Use the WB Euler case from scripts.benchmark_crm")
    with (euler / "history.csv").open(encoding="utf-8-sig", newline="") as f:
        rows = csv.reader(f, skipinitialspace=True)
        keys = [s.strip().strip('"') for s in next(rows)]
        last = dict(zip(keys, map(float, list(rows)[-1]), strict=True))
    if last["rms[Rho]"] > -8 or not all(map(math.isfinite, last.values())):
        raise ValueError("Unsettled Euler case")
    mesh = json.loads((euler / "mesh.json").read_bytes())
    with (Path(__file__).resolve().parents[1] / "examples/volume/crm/wind-tunnel.csv").open(
        encoding="utf-8-sig", newline=""
    ) as f:
        record = next(r for r in csv.DictReader(f) if r["case"] == "wb-dpw")
    if any(abs(float(record[k]) - last[k]) > 1e-6 for k in ("CL", "CD")) or (
        mesh["meshSha256"] != record["meshSHA256"]
    ):
        raise ValueError("Euler result does not match the documented WB benchmark")
    _, lift, drag = DPW["wb"]
    return [
        {
            "method": "DPW4 · NTF",
            "CL": lift,
            "CD": drag,
            "CMy": -0.06313,
            "grid": "WB",
            "source": DPW4,
        },
        {
            "method": "Euler · MUSCL",
            "CL": last["CL"],
            "CD": last["CD"],
            "CMy": last["CMy"] * float(p["REF_LENGTH"]) / grid.CHORD,
            "grid": "DPW6 WB",
            "source": "crm/wind-tunnel.csv#wb-dpw",
        },
        {
            "method": "RANS · SA",
            "CL": primary["CL"],
            "CD": primary["CD"],
            "CMy": primary["CMy"],
            "grid": "DPW5 WB " + primary["level"],
            "source": "rans/audit.json",
        },
    ]


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("ugrid", type=Path)
    p.add_argument("euler", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("runs", type=Path, nargs="+", help="Use the primary RANS run first")
    a = p.parse_args()
    samples = [sample(a.ugrid, run) for run in a.runs]
    if len({s["level"] for s in samples}) != len(samples):
        p.error("Use one run per grid level")
    rows = comparison(a.euler, samples[0])
    a.output.mkdir(parents=True, exist_ok=True)
    write(a.output / "comparison.csv", rows)
    write(a.output / "levels.csv", sorted(samples, key=lambda s: s["cells"]))


if __name__ == "__main__":
    main()
