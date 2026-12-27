"""Size a battery under both pack constraints and a transient TET4 temperature limit.

Hold gross mass and mission powers fixed. Lengths, prices and coolant hardware are
not optimized. This model is for comparing assumptions, not battery qualification.
"""

import argparse
import csv
import heapq
import json
import math
from dataclasses import dataclass, replace
from pathlib import Path
from tempfile import TemporaryDirectory

from ... import design, engineering
from ...engineering.__main__ import load_input
from .. import paired
from . import mission, transient
from .thermal_samples import ORDER


def totals(candidates):
    """Yield one feasible arrangement for each distinct count, in mass order.

    Each series count has a contiguous range of feasible parallel counts in
    the electrical model. After its voltage checks, cell power and cell-group
    heat depend on total count alone. Resolve ties by lower series count.
    """
    heap = [
        (r["series"] * r["minParallel"], r["series"], r["minParallel"], r["maxParallel"])
        for r in candidates
    ]
    heapq.heapify(heap)
    previous = 0
    while heap:
        count, series, parallel, last = heapq.heappop(heap)
        if previous != count:
            yield count, series, parallel
            previous = count
        if parallel < last:
            heapq.heappush(heap, (count + series, series, parallel + 1, last))


@dataclass
class Selection:
    state: str
    target: float
    rows: list
    battery: dict | None = None
    history: transient.Solution | None = None
    samples: list | None = None

    @property
    def summary(self):
        return {
            "schema": "aero-pack-selection/1",
            "state": self.state,
            "objective": "mass",
            "limitC": self.target,
            "evaluations": len(self.rows),
            **(
                {"requiredSamples": len(ORDER), "cases": len(self.samples)}
                if self.samples is not None
                else {}
            ),
            "initial": self.rows[0] if self.rows else None,
            "selected": self.rows[-1] if self.state == "ok" else None,
        }


def select(
    pair, key, d, inputs=None, *, bc=None, limit=None, progress=None, contact_scale=1, margin=0
):
    """Return the lightest feasible count on this discrete model, without a monotonicity assumption."""
    return _select(pair, key, d, inputs, bc, limit, progress, contact_scale, margin, False)


def select_samples(key, d, inputs=None, *, placement=None, limit=None, progress=None, margin=1):
    """Check all 12 reference samples, retaining the warmest passing history."""
    if placement and (placement.contactW is not None or placement.dt != 5 or placement.film != 25):
        raise ValueError("Use the reference contact, time and film settings for a sweep")
    return _select(None, key, d, inputs, placement, limit, progress, 1, margin, True)


def _select(pair, key, d, inputs, bc, limit, progress, contact_scale, margin, sweep):
    if limit is not None and (type(limit) is not int or limit < 1):
        raise ValueError("Use a positive candidate limit")
    if bc is None:
        bc = transient.Boundary()
    if type(margin) not in (int, float) or not math.isfinite(margin) or margin < 0:
        raise ValueError("Use a non-negative temperature margin in K")
    if (
        type(contact_scale) not in (int, float)
        or not math.isfinite(contact_scale)
        or contact_scale < 0
        or (bc.contactW is not None and contact_scale != 1)
    ):
        raise ValueError("Choose a non-negative cell UA factor or an absolute contact UA")
    cfg = engineering.validate_study(inputs)
    cfg["settings"].update(objective="mass", coupling="off")
    analysis = engineering.run(d, cfg, modules=["mission", "battery"])
    search = analysis["battery"]
    target = analysis["settings"]["maxCellC"] - margin
    rows = []
    samples = [] if sweep else None

    def finish(state, battery=None, outcome=None):
        return Selection(state, target, rows, battery, outcome, samples)

    if search["state"] != "ok":
        return finish(search["state"])
    scenarios = ORDER if sweep else [(pair.report["resolution"], bc.film, bc.dt, contact_scale)]
    meshes = {} if sweep else {pair.report["resolution"]: pair}
    for count, series, parallel in totals(search["candidates"]):
        if limit is not None and len(rows) >= limit:
            return finish("incomplete")
        battery = mission.battery(d, cfg, arrangement=(series, parallel))
        if battery["state"] != "ok" or battery["pack"]["cells"] != count:
            raise ValueError("Integer search and pack check disagree")
        pack = battery["pack"]
        if pack["kg"] >= d["mass"]:
            break
        # A numerical failure must interrupt the search. It does not establish
        # that a lower count failed the engineering constraints.
        worst = None
        for n, h, dt, ratio in scenarios:
            if n not in meshes:
                meshes[n] = paired.generate(d, n, scale=8)
            contact = (
                bc.contactW
                if bc.contactW is not None
                else battery["thermal"]["cellUA"] * count * ratio
            )
            trial = transient.on_pair(
                meshes[n], key, battery, replace(bc, film=h, dt=dt, contactW=contact)
            )
            s = trial.summary
            row = {
                "cells": count,
                "series": series,
                "parallel": parallel,
                "kg": pack["kg"],
                "liters": pack["liters"],
                "lossKwh": pack["lossKwh"],
                "endSoc": pack["endSoc"],
                "sizingPeakC": pack["peakC"],
                "peakCellC": s["peakCellC"],
                "peakTimeS": s["peakTimeS"],
                "endCellC": trial.trace[-1]["cellC"],
                "peakSolidC": s["peakSolidC"],
                "imbalanceJ": s["maxImbalanceJ"],
                "marginK": target - s["peakCellC"],
            }
            if (
                not math.isfinite(s["peakCellC"])
                or not 0 <= row["imbalanceJ"] <= 0.001 + 1e-7 * pack["lossKwh"] * 3.6e6
            ):
                raise ValueError("Check thermal balance")
            if bc.startup > 1:
                row["startupSubsteps"] = bc.startup
            if samples is not None:
                row.update(
                    resolution=n,
                    film=h,
                    maxStepS=dt,
                    contactScale=ratio,
                    contactW=contact,
                    tetraSHA256=meshes[n].report["tetraSHA256"],
                )
                samples.append(row.copy())
            if worst is None or row["peakCellC"] > worst[0]["peakCellC"]:
                worst = row, trial
            if row["marginK"] < 0:
                break
        row, history = worst
        rows.append(row)
        if progress:
            progress(row.copy())
        if row["marginK"] >= 0:
            return finish("ok", battery, history)
    return finish("infeasible")


def save(destination, pair, selection):
    dest = Path(destination)
    if dest.exists():
        raise FileExistsError(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=dest.parent) as tmp:
        out = Path(tmp) / "selection"
        out.mkdir()

        def write(name, item):
            (out / name).write_text(
                json.dumps(item, indent=2, allow_nan=False) + "\n", encoding="utf-8"
            )

        write("selection.json", selection.summary)
        if selection.rows:
            with (out / "evaluations.csv").open("w", encoding="utf-8", newline="") as f:
                writer = csv.DictWriter(f, fieldnames=list(selection.rows[0]), lineterminator="\n")
                writer.writeheader()
                writer.writerows(selection.rows)
        if selection.samples:
            with (out / "samples.csv").open("w", encoding="utf-8", newline="") as f:
                writer = csv.DictWriter(
                    f, fieldnames=list(selection.samples[0]), lineterminator="\n"
                )
                writer.writeheader()
                writer.writerows(selection.samples)
        if selection.history is not None:
            if selection.history.summary["job"] != pair.report:
                raise ValueError("Provide the grid for the warmest accepted sample")
            write("battery.json", selection.battery)
            (out / "loads.tet").write_bytes(pair.tetra)
            (out / "loads.stl").write_bytes(pair.grid.stl)
            transient.save(out / "mission", pair, selection.history)
        out.rename(dest)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("dest", type=Path)
    a = p.add_mutually_exclusive_group(required=True)
    a.add_argument("--id")
    p.add_argument("--archived", action="store_true", help="Replay v1.8 catalog inputs")
    a.add_argument("--input", type=Path)
    p.add_argument("--limit", type=int, help="Maximum distinct counts to evaluate")
    p.add_argument(
        "--sweep", action="store_true", help="Require all 12 thermal samples (default margin 1 K)"
    )
    p.add_argument("--grid", type=int, default=24, choices=paired.LEVELS)
    p.add_argument("--dt", type=float, default=5)
    p.add_argument("--startup", type=int, default=1, help="First step subdivisions per leg")
    p.add_argument("--film", type=float, default=25)
    p.add_argument("--margin", type=float, help="Additional transient margin in K")
    p.add_argument("--contact-scale", type=float, default=1, help="Multiply contact UA per cell")
    p.add_argument("--pair", action="store_true", help="Use two symmetric stations")
    p.add_argument("--x", type=float, default=42, help="Station x as percentage of extent")
    p.add_argument("--y", type=float, default=0, help="Offset as percentage of half-span")
    args = p.parse_args()
    try:
        if args.dest.exists():
            raise FileExistsError(args.dest)
        if args.input:
            key, d, cfg, _ = load_input(args.input)
        else:
            key, d, cfg = args.id, design(args.id, archived=args.archived), None
        bc = transient.Boundary(
            dt=args.dt,
            startup=args.startup,
            film=args.film,
            payloadLayout="pair" if args.pair else "single",
            payloadXPct=args.x,
            payloadYPct=args.y,
        )
        if args.sweep:
            if args.grid != 24 or args.contact_scale != 1:
                p.error("The sweep sets grid resolution and contact scaling")
            solution = select_samples(
                key,
                d,
                cfg,
                placement=bc,
                limit=args.limit,
                margin=1 if args.margin is None else args.margin,
            )
            pair = (
                paired.generate(d, solution.rows[-1]["resolution"], scale=8)
                if solution.state == "ok"
                else None
            )
        else:
            pair = paired.generate(d, args.grid, scale=8)
            solution = select(
                pair,
                key,
                d,
                cfg,
                bc=bc,
                limit=args.limit,
                contact_scale=args.contact_scale,
                margin=0 if args.margin is None else args.margin,
            )
        save(args.dest, pair, solution)
    except (KeyError, ValueError, OSError) as exc:
        p.error(str(exc))
    print(json.dumps(solution.summary, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
