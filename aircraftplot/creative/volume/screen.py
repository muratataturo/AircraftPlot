"""Bulk flow and solid experiments. Use a small --limit for a quick check.

Each record is solved on its own grid. The standalone vertical load and the
pressure load are two independent equilibrium problems, never summed.
"""

import argparse
import csv
import os
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .. import SOURCES, catalog, design, explore, grade, reference
from . import SolverError, settings, solve

# Both cases use the neo-Hookean law without heating or unloading.
BULK_INPUTS = ["resolution", "margin", "angle", "sideslip", "reynolds", "lengths", "pressurePa", "gLoad", "biasPct", "mountPct", "clampPct", "youngGpa", "poisson", "steps", "tolerance", "law", "load", "blades"]

GRID = ["h", "extent", "nx", "ny", "nz", "gridCells", "solidCells", "components", "largest", "skinFaces", "meshVolume", "frontArea", "blockage"]
FLOW = ["areaM2", "stepFlow", "flowTime", "latticeSpeed", "latticeNu", "tau", "flowResidual", "maxMach", "maxSpeedRatio", "maxDensityChange", "meanDensity", "samples", "meanLift", "meanDrag", "meanSide", "meanCpLift", "meanCpDrag", "meanCpSide", "cpMin", "cpMax"]
SOLID = ["nodes", "dofs", "fixedNodes", "step", "newton", "relative", "minJ", "maxJ", "maxDispMm", "maxMisesMPa", "strainEnergyJ", "fx", "fy", "fz", "rx", "ry", "rz"]


def _init():
    if hasattr(os, "nice"):
        try:
            os.nice(8)
        except OSError:
            pass


def _values(stats, names, prefix=""):
    return {prefix + k: stats.get(k) for k in names}


def _plain(x):
    if isinstance(x, str) and x.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + x
    return x


def _case(row):
    i, k, d, n, *period = row
    archived = len(period) > 1 and period[1]
    r = (catalog(archived=True) if archived else catalog())[k]
    base = {
        "index": i,
        "id": k,
        "origin": r["origin"],
        "name": r["name"],
        "coverage": grade(r),
        "source": reference(r),
    }
    params = settings(
        {"mode": "coupled", "resolution": n, **({"lengths": period[0]} if period else {})}
    )
    fstats = {}
    cstats = {}
    lstats = {}
    mesh = {}
    try:
        combined = solve(d, params, fields=False)
        fstats = cstats = mesh = combined.stats
        cstate = "converged"
        fstate = combined.stats["flowState"]
    except SolverError as exc:
        cstate = str(exc)
        mesh = exc.info
        try:
            only_flow = solve(d, {**params, "mode": "flow"}, fields=False)
            mesh = fstats = only_flow.stats
            fstate = only_flow.stats["flowState"]
        except SolverError as err:
            fstate = str(err)
    try:
        vertical = solve(d, {**params, "mode": "solid"}, fields=False)
        lstats = vertical.stats
        lstate = "converged"
    except SolverError as exc:
        lstate = str(exc)
    result = {
        **base,
        "flowState": fstate,
        "coupledState": cstate,
        "verticalState": lstate,
        **_values(mesh, GRID),
        **_values(fstats, FLOW),
        **_values(cstats, SOLID, "coupled_"),
        **_values(lstats, SOLID, "vertical_"),
        **{"design_" + k: v for k, v in d.items()},
        **{"input_" + k: params[k] for k in BULK_INPUTS},
    }
    return {k: _plain(v) for k, v in result.items()}


def cases(source, resolution, *, archived=False):
    if source == "table6":
        for i, d in enumerate(explore(design("box"), "table6")):
            yield i, "box", d, resolution
    else:
        for i, (k, r) in enumerate(catalog().items()):
            if source == "all" or source == r["origin"]:
                yield i, k, design(k, archived=archived), resolution


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--source", choices=["all", "table6", "new", *SOURCES], default="all")
    parser.add_argument("--grid", type=int, default=24)
    parser.add_argument("--archived", action="store_true", help="Replay the v1.8 survey inputs")
    parser.add_argument(
        "--lengths",
        type=float,
        default=2.5,
        help="Distance travelled by the free stream / longest body dimension",
    )
    parser.add_argument("--workers", type=int, default=1)
    parser.add_argument("--limit", type=int)
    parser.add_argument(
        "--start", type=int, default=0, help="Index within the requested collection"
    )
    args = parser.parse_args(argv)
    if not 1 <= args.workers <= 32 or args.start < 0 or (args.limit is not None and args.limit < 1):
        parser.error("Invalid range")
    if not 0.25 <= args.lengths <= 12:
        parser.error("Flow duration must be between 0.25 and 12")
    if not 16 <= args.grid <= 160:
        parser.error("Choose a resolution of 16..160")
    from itertools import islice

    end = args.start + args.limit if args.limit else None
    rows = cases(args.source, args.grid, archived=args.archived)
    items = [(*row, args.lengths, args.archived) for row in islice(rows, args.start, end)]
    if not items:
        parser.error("No cases in this range")
    pool = ProcessPoolExecutor(args.workers, initializer=_init) if args.workers > 1 else None
    try:
        iterator = pool.map(_case, items) if pool else map(_case, items)
        with args.output.open("w", encoding="utf-8-sig", newline="") as f:
            writer = None
            for i, row in enumerate(iterator, 1):
                if writer is None:
                    writer = csv.DictWriter(f, fieldnames=list(row))
                    writer.writeheader()
                writer.writerow(row)
                if i == 1 or i % 100 == 0 or i == len(items):
                    f.flush()
                    print(f"{i} / {len(items)}", flush=True)
    finally:
        if pool:
            pool.shutdown(cancel_futures=True)


if __name__ == "__main__":
    main()
