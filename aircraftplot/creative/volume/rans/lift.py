"""Find the incidence at a target lift coefficient using converged RANS runs.

This solves a scalar operating-point constraint. The pitching moment, drag
and side forces are independent outputs. No control surface, tail incidence
or thrust is adjusted to trim moments or balance drag.
"""

import argparse
import csv
import json
import math
import shutil
import subprocess
from pathlib import Path

from . import grid

SCHEMA = "aero-fixed-lift/1"


def seek(evaluate, lower, upper, target, *, tolerance=0.0005, limit=8):
    """Return only computed points. Interpolation proposes, never certifies, an angle."""
    if (
        not all(
            type(v) in (int, float) and math.isfinite(v) for v in (lower, upper, target, tolerance)
        )
        or not -3 <= lower < upper <= 6
        or not -5 <= target <= 5
        or not 1e-7 <= tolerance <= 0.1
        or type(limit) is not int
        or not 2 <= limit <= 30
    ):
        raise ValueError("Check angles, target lift, tolerance and sample limit")
    rows = []
    options = {
        "lower": lower,
        "upper": upper,
        "targetCL": target,
        "tolerance": tolerance,
        "limit": limit,
    }

    def result(state):
        return {
            "schema": SCHEMA,
            "state": state,
            "search": options,
            "points": rows,
            "selected": len(rows) - 1 if state == "met" else None,
        }

    def sample(angle):
        angle = float(f"{angle:.12g}")
        if any(r["angle"] == angle for r in rows):
            raise ValueError("Distinct angles cannot be resolved at this precision")
        r = evaluate(len(rows), angle)
        if (
            r["angle"] != angle
            or not all(math.isfinite(r[k]) for k in ("CL", "CD", "CMy"))
            or r["CD"] <= 0
            or not r["settled"]
            or not (r["logRho"] <= -9 and r["logNu"] <= -7)
        ):
            raise ValueError("Expected a converged solution at the requested incidence")
        item = {**r, "index": len(rows), "errorCL": r["CL"] - target}
        rows.append(item)
        return item

    a = sample(lower)
    if abs(a["errorCL"]) <= tolerance:
        return result("met")
    b = sample(upper)
    if abs(b["errorCL"]) <= tolerance:
        return result("met")
    if a["errorCL"] * b["errorCL"] >= 0:
        return result("unbracketed")
    while len(rows) < limit:
        # Bracketed secant with periodic bisection to avoid stagnation near a kink.
        ratio = -a["errorCL"] / (b["errorCL"] - a["errorCL"])
        if not 1e-6 < ratio < 1 - 1e-6 or len(rows) % 5 == 1:
            ratio = 0.5
        p = sample(a["angle"] + (b["angle"] - a["angle"]) * ratio)
        if abs(p["errorCL"]) <= tolerance:
            return result("met")
        if a["errorCL"] * p["errorCL"] < 0:
            b = p
        else:
            a = p
    return result("incomplete")


def report(directory, data):
    directory = Path(directory)
    for filename in ("points.csv", "lift.json"):
        if (directory / filename).exists():
            raise FileExistsError(directory / filename)
    with (directory / "points.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(data["points"][0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(data["points"])
    (directory / "lift.json").write_text(
        json.dumps(data, indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )


def summarize(audit, cells):
    a = audit
    if a["halfDomain"]:
        raise ValueError("A full-span grid is required")
    wall = a["pressureFull"]["CD"] + a["shearFull"]["CD"] + a["normalViscousFull"]["CD"]
    if (
        abs(wall - a["full"]["CD"]) > 2e-8
        or max(abs(v) for v in a["transmittedMinusSolverFull"].values()) > 2e-8
    ):
        raise ValueError("Wall integral and flow coefficients differ")
    return {
        "angle": a["configuration"]["angle"],
        "cells": cells,
        "iterations": a["iterations"],
        "settled": a["settled"],
        "logRho": a["logRho"],
        "logNu": a["logNu"],
        **{k: a["full"][k] for k in ("CL", "CD", "CMy", "CSF", "CMx", "CMz")},
        "pressureCD": a["pressureFull"]["CD"],
        "shearCD": a["shearFull"]["CD"],
        "normalViscousCD": a["normalViscousFull"]["CD"],
        "medianYPlus": a["yPlus"]["median"],
        "maxYPlus": a["yPlus"]["max"],
        "liftDrag": a["full"]["CL"] / a["full"]["CD"],
        "historySHA256": a["sourceSHA256"]["history.csv"],
        "restartSHA256": a["sourceSHA256"]["restart.dat"],
    }


def run(
    source,
    dest,
    *,
    level="full-131",
    lower=2.0,
    upper=grid.ANGLE,
    target=0.5,
    tolerance=0.0005,
    limit=8,
    solver="SU2_CFD",
    threads=1,
    iterations=6000,
    mach=grid.REFERENCE_MACH,
    reynolds=grid.REYNOLDS,
    sideslip=0,
    cfl=50,
    linear_steps=5,
    reuse=(),
):
    from .coupling import inspect_wall

    if level not in grid.MESHES or not level.startswith("full-"):
        raise ValueError("Use a full-span DPW5 grid")
    if type(threads) is not int or not 1 <= threads <= 64 or len(reuse) > limit:
        raise ValueError("Check thread count and number of archived solutions")
    source = Path(source)
    dest = Path(dest)
    options = {"mach": mach, "reynolds": reynolds, "temperature": grid.TEMP, "sideslip": sideslip}
    plan = {"iterations": iterations, "cfl": cfl, "linear_steps": linear_steps}
    grid.configuration(full=True, angle=lower, **options, **plan)
    grid.configuration(full=True, angle=upper, **options, **plan)
    if dest.exists():
        raise FileExistsError(dest)
    dest.mkdir(parents=True)

    def solve(index, angle):
        if index < len(reuse):
            path = Path(reuse[index])
        else:
            exe = shutil.which(str(solver))
            if not exe:
                raise ValueError("Install SU2_CFD or specify an executable with --solver")
            path = dest / f"run-{index:02d}"
            grid.prepare(source, path, level=level, angle=angle, **options, **plan)
            print(f"{path.name} · {level} · incidence {angle:.8f} deg", flush=True)
            with (path / "run.log").open("wb") as log:
                completed = subprocess.run(
                    [str(Path(exe).resolve(strict=True)), "-t", str(threads), "wing.cfg"],
                    cwd=path,
                    stdin=subprocess.DEVNULL,
                    stdout=log,
                    stderr=subprocess.STDOUT,
                    check=False,
                )
            if completed.returncode:
                raise ValueError(
                    f"SU2 exited with code {completed.returncode}. See {path / 'run.log'}"
                )
        audit, _, cells = inspect_wall(source, path, normal_stress=True)
        cfg = audit["configuration"]
        if (
            cfg["level"] != level
            or cfg["angle"] != angle
            or any(
                not math.isclose(cfg[k], v, rel_tol=1e-12, abs_tol=1e-12)
                for k, v in options.items()
            )
        ):
            raise ValueError("Reused solution does not have the requested operating point")
        row = summarize(audit, cells)
        print(f"  CL {row['CL']:.8f} · CD {row['CD']:.8f} · CMy {row['CMy']:.8f}", flush=True)
        (dest / f"audit-{index:02d}.json").write_text(
            json.dumps(audit, allow_nan=False, indent=2) + "\n", encoding="utf-8"
        )
        return row

    result = seek(solve, lower, upper, target, tolerance=tolerance, limit=limit)
    if len(reuse) > len(result["points"]):
        raise ValueError("Surplus archived solutions")
    result.update(level=level, meshSHA256=grid.MESHES[level], flow=options)
    report(dest, result)
    return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path, help="NASA DPW5 L1 HEX REV01 UGRID")
    p.add_argument("dest", type=Path)
    p.add_argument(
        "--level", choices=[k for k in grid.MESHES if k.startswith("full-")], default="full-131"
    )
    p.add_argument("--lower", type=float, default=2.0)
    p.add_argument("--upper", type=float, default=grid.ANGLE)
    p.add_argument("--target", type=float, default=0.5, help="Lift coefficient")
    p.add_argument("--tolerance", type=float, default=0.0005)
    p.add_argument("--limit", type=int, default=8)
    p.add_argument("--solver", default="SU2_CFD")
    p.add_argument("--threads", type=int, default=1)
    p.add_argument("--iterations", type=int, default=6000)
    p.add_argument("--mach", type=float, default=grid.REFERENCE_MACH)
    p.add_argument("--reynolds", type=float, default=grid.REYNOLDS)
    p.add_argument("--sideslip", type=float, default=0)
    p.add_argument("--cfl", type=float, default=50)
    p.add_argument("--linear-steps", type=int, default=5)
    p.add_argument(
        "--reuse",
        type=Path,
        action="append",
        default=[],
        help="Repeat per completed volume, in search order",
    )
    try:
        out = run(**vars(p.parse_args()))
    except (OSError, ValueError, KeyError) as exc:
        p.error(str(exc))
    print(json.dumps(out, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
