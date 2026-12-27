"""Reproduce the S10 trial matrix in a local directory, one FE model at a time.

Use an empty folder for a fresh run. An interrupted run can resume from its
own checkpoints. The package stage must independently replay equilibria.
"""

import argparse
import json
from importlib import import_module
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
S = ("iaea" if (ROOT / "iaea").is_dir() else "aircraftplot") + ".creative.volume.s10."
study = import_module(S + "study")
structure = import_module(S + "structure")
equilibrium = import_module(S + "equilibrium")
harmonic = import_module(S + "harmonic")
modes = import_module(S + "modes")
files = import_module(S + "files")

GAUGES = [2.25, 2.4, 2.1, 2.7, 1.95, 2.55, 3.0]
ANGLES = [7, 10, 5, 3, 1, 0]
MODES = 24


def folder(root, mm):
    return root / f"t{round(mm * 100):03}"


def save(path, **values):
    path.parent.mkdir(exist_ok=True, parents=True)
    with path.open("xb") as f:
        np.savez_compressed(f, **values)


def read(path, row, mm):
    with np.load(path, allow_pickle=False) as f:
        meta = json.loads(str(f["data"]))
        q = f["q"]
        coarse = f["coarse"]
    if meta["mm"] != mm or meta["row"] != row:
        raise ValueError(f"Trial configuration changed at {path}")
    for key, state, n in (("fine", q, 10), ("coarse", coarse, 4)):
        item = meta[key]
        if not (
            state.shape == (39798,)
            and np.isfinite(state).all()
            and item["negatives"] == 0
            and item["pivot"] > 0
            and item["chord"] == n
            and item["qPa"] == row["qPa"]
            and item["angleDeg"] == row["alphaDeg"]
            and item["residual"]
            <= max(equilibrium.ABSOLUTE, equilibrium.RELATIVE * item["loadNorm"])
        ):
            raise ValueError(f"Check {key} checkpoint at {path}")
    return meta, coarse, q


def run_wind(system, root, rows):
    mm = system.wing.spar_mm

    def trace(name, grid, step):
        if step["step"] % 10 == 0:
            print(
                f"{mm:g} {name} grid {grid} step {step['step']} residual {step['residual']:.4g} negatives {step['negatives']}",
                flush=True,
            )

    def path(row):
        return folder(root, mm) / (row["id"] + ".npz")

    def resume(row, chord):
        if path(row).exists():
            return read(path(row), row, mm)[1]
        return None

    for row, c, b, sub in study.sweep(system, rows, progress=trace, restart=resume):
        data = {
            "row": row,
            "mm": mm,
            "coarse": c.summary,
            "fine": b.summary,
            "intermediate": sub,
            "history": [c.history, b.history],
        }
        save(path(row), data=json.dumps(data, allow_nan=False), coarse=c.q, q=b.q)
        print(
            f"done {mm:g} {row['id']}  tip/span {b.flow.tip:.6f}  CL {b.flow.cl:.5f}  it {len(c.history)}+{len(b.history)}",
            flush=True,
        )


def run_ground(root, mm):
    for key in ("TE", "LE"):
        out = root / "ground" / f"{key}-{mm:g}.npz"
        if out.exists():
            continue
        info, p = modes.ground(equilibrium.System(structure.deck(key, mm)))
        save(out, data=json.dumps(info, allow_nan=False), modes=p)
        print(f"done {mm:g} {key}  GVT {np.round(info['hz'][:3], 4)} Hz", flush=True)


def run_response(system, root, rows):
    mm = system.wing.spar_mm
    mass = structure.masses(system.wing)[0]
    for row in rows:
        directory = folder(root, mm)
        dst = directory / (row["id"] + ".json")
        if dst.exists():
            continue
        _, _, q = read(directory / (row["id"] + ".npz"), row, mm)
        result = harmonic.analyze(
            system, row, q, m0=mass, checks=mm == structure.BASE_MM, count=MODES
        )
        result.update(id=row["id"], sparMm=mm)
        with dst.open("x") as f:
            json.dump(result, f, allow_nan=False, indent=2)
        hz = [round(p["hz"], 4) if p else None for p in result["roots"]]
        print(f"done {mm:g} {row['id']}  response {hz}", flush=True)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("root", type=Path)
    cli.add_argument("--phase", choices=("all", "wind", "ground", "response"), default="all")
    cli.add_argument("--gauges", nargs="+", type=float, choices=GAUGES, default=GAUGES)
    cli.add_argument("--angles", nargs="+", type=int, choices=ANGLES, default=ANGLES)
    a = cli.parse_args()
    tests = study.measurements()["cases"]
    rows = [r for angle in a.angles for r in tests if r["nominalDeg"] == angle]
    for mm in a.gauges:
        if a.phase in ("all", "ground"):
            run_ground(a.root, mm)
        if a.phase == "ground":
            continue
        system = equilibrium.System(structure.deck("TE", mm))
        if a.phase in ("all", "wind"):
            run_wind(system, a.root, rows)
        if a.phase in ("all", "response"):
            run_response(system, a.root, rows)
        del system


if __name__ == "__main__":
    main()
