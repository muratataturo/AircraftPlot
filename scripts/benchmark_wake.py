"""Rebuild the uncanted wake comparisons and multirotor structural cases.

Store the intermediate CFD fields in separate case directories. If a local
cache is supplied, check its dimensions and recompute the load and energy
transfer before using it. Output directories are never overwritten.
"""

from __future__ import annotations

import argparse
import importlib
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic

from .benchmark_sizing import V, lib, read, save
from .verify_transient import verify_history
from .verify_wake import field_check, structure

W = V.__name__ + ".wake."
study = importlib.import_module(W + "study")
af = study.airframe
Mesh = af.Mesh
Settings = af.Settings
rotor = importlib.import_module(lib.__name__ + ".rotor")
BASE = Settings(time=32, mean=4)
EXPERIMENTS = {
    "n8": (Mesh(8, 3, 2, 8), BASE),
    "n12": (Mesh(12, 3, 2, 8), BASE),
    "n16": (Mesh(16, 3, 2, 8), BASE),
    "n20": (Mesh(20, 3, 2, 8), BASE),
    "small_dt": (Mesh(12, 3, 2, 8), replace(BASE, safety=0.31)),
    "central": (Mesh(12, 3, 2, 8), replace(BASE, upwind=0)),
    "low_mix": (Mesh(12, 3, 2, 8), replace(BASE, viscosity=0.0075)),
    "high_mix": (Mesh(12, 3, 2, 8), replace(BASE, viscosity=0.030)),
    "wide": (Mesh(12, 4, 3, 10), replace(BASE, time=42)),
    "full": (Mesh(8, 3, 2, 8, False), BASE),
    "long8": (Mesh(8, 4, 2, 18), Settings(time=76, mean=6)),
    "long12": (Mesh(12, 4, 2, 18), Settings(time=76, mean=6)),
}
AIRFRAME = {
    "n12": (af.FRAME_GRID, af.FRAME_TIME, 60),
    "n8": (replace(af.FRAME_GRID, per_length=8), af.FRAME_TIME, 60),
    "n16": (replace(af.FRAME_GRID, per_length=16), af.FRAME_TIME, 60),
    "n20": (replace(af.FRAME_GRID, per_length=20), af.FRAME_TIME, 60),
    "p30": (af.FRAME_GRID, af.FRAME_TIME, 30),
    "p120": (af.FRAME_GRID, af.FRAME_TIME, 120),
    "wide": (Mesh(12, 2.5, 2, 6, False), replace(af.FRAME_TIME, time=24), 60),
}
GEOMETRIES = ("kolibri", "offboard1", "matrice300")
TEST = "matrice300"
AIR_TEST = "w79963777"
RUNS = (
    [key + "-" + v for key in GEOMETRIES for v in ("n8", "n12", "n16", "long8")]
    + [
        TEST + "-" + v
        for v in ("small_dt", "central", "low_mix", "high_mix", "wide", "full", "n20")
    ]
    + [key + "-n12" for key in rotor.REFERENCES]
    + [AIR_TEST + "-" + v for v in AIRFRAME if v != "n12"]
)


def progress(r, u, p):
    if r["step"] % 500 == 0:
        print(
            r["step"],
            round(r["t"], 3),
            round(r["diskSpeed"], 5),
            round(r["outletFraction"], 5),
            flush=True,
        )


def build(name, out, cache=None):
    key, variant = name.split("-")
    is_frame = key in rotor.REFERENCES
    source = None
    if cache:
        path = Path(cache) / ("air" if is_frame else "sim") / name
        if path.is_dir():
            source = path
    if out.exists():
        raise FileExistsError(out)
    start = monotonic()
    print(name, "replay" if source else "solve", flush=True)
    with TemporaryDirectory(dir=out.parent) as tmp:
        folder = Path(tmp) / "out"
        if is_frame:
            grid, config, penalty = AIRFRAME[variant]
            result, f, body = study.aircraft(
                folder,
                key,
                lib.design(key),
                grid=grid,
                settings=config,
                penalty=penalty,
                source=source,
                callback=progress,
                audit=structure,
                verify_heat=verify_history,
                detailed=variant == "n12",
            )
            check = field_check(f, body.plan.ratio, body)
            if source is not None:
                stats = read(source / "info.json")
                for item in ("balance", "power", "tetraSHA256"):
                    if stats[item] != result[item]:
                        raise ValueError("Different cached multirotor loads")
            print(
                name,
                [(k, (p["selected"] or {}).get("cells")) for k, p in result["packs"].items()],
                flush=True,
            )
        else:
            grid, config = EXPERIMENTS[variant]
            result, f = study.experimental(
                folder, key, grid, config, source=source, callback=progress, export=variant == "n16"
            )
            check = field_check(f, result["diameterRatio"])
            if variant != "n16":
                # Preserve the high-precision terminal state for numerical checks.
                study.storage.write(folder / "field", f, config, result["diameterRatio"])
        save(folder / "checks.json", check)
        folder.rename(out)
    print(name, round(monotonic() - start, 1), "s", flush=True)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("dest", type=Path)
    p.add_argument("--cases", nargs="+", default=RUNS)
    p.add_argument("--cache", type=Path)
    args = p.parse_args()
    args.dest.mkdir(parents=True, exist_ok=True)
    for case in args.cases:
        if case not in RUNS:
            p.error("Unknown case " + case)
        build(case, args.dest / case, args.cache)


if __name__ == "__main__":
    main()
