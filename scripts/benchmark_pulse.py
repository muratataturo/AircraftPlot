"""Compare modal and direct dynamics at the three published battery locations."""

import argparse
import importlib
import json
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from .benchmark_modes import MOD, PACKAGE, ROOT
from .electric_cruise import ID
from .mode_studies import SITES

DYN = PACKAGE + ".creative.volume.dynamics."
loads = importlib.import_module(DYN + "loads")
pulse = importlib.import_module(DYN + "pulse")
direct = importlib.import_module(DYN + "direct")
files = importlib.import_module(DYN + "files")
BASE = ROOT / "examples/volume/prisms"
SITE = ("center", "aft", "pair")
REFINE = (240, 480, 960, 1920)


def inputs(site):
    mesh = (BASE / ID / "loads.tet").read_bytes()
    raw = (BASE / ID / "loads.json").read_bytes()
    power = json.loads((BASE / "electric/performance.json").read_text())
    digest = sha256(raw).hexdigest()
    kg = power["selection"]["selected"]["kg"]
    data = json.loads(raw)
    gross = data["volume"]["settings"]["inertiaKg"]
    if not (digest == power["wallSHA256"] and kg == 423.9375 and gross == 850 and site in SITE):
        raise ValueError("Expected the published electric wing and pack")
    force = loads.wall_force(mesh, data)
    x, y = SITES[site]
    result = MOD.solve(
        mesh,
        gross,
        count=8,
        payload_kg=kg,
        center=(x / 100, y / 100, 0.5),
        radius=0.12,
        symmetric=bool(y),
    )
    source = {"wallSHA256": digest, "component": "total"}
    return mesh, force, result, source


def case(path, items, steps, nonlinear):
    mesh, force, result, source = items
    drive = pulse.Pulse(steps=steps)
    analytic = pulse.modal(mesh, result, force, drive)
    weights = np.asarray(result.masses).repeat(3) / analytic.mass
    projection = analytic.basis * weights
    coordinates = np.empty_like(analytic.q)

    def record(frame):
        coordinates[frame.step] = projection @ frame.u

    answer = direct.integrate(mesh, result, force, drive, nonlinear=nonlinear, observe=record)
    report = files.write(path, mesh, result, force, analytic, source, answer)
    data = [
        {"step": i, **{f"q{k + 1}M": v for k, v in enumerate(row)}}
        for i, row in enumerate(coordinates)
    ]
    (path / "projected.csv").write_bytes(files.table(data))
    return report["direct"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    parser.add_argument("--site", nargs="+", choices=SITE, default=SITE)
    parser.add_argument("--steps", nargs="+", type=int, choices=REFINE, default=REFINE)
    parser.add_argument("--resume", action="store_true")
    args = parser.parse_args()
    args.out.mkdir(exist_ok=args.resume)
    for site in args.site:
        items = inputs(site)
        for n in args.steps:
            for law in ("neo", "linear") if n == REFINE[-1] else ("neo",):
                dest = args.out / f"{site}-{law}-{n}"
                if args.resume and dest.is_dir():
                    report = json.loads((dest / "response.json").read_bytes())
                    if report["input"] != items[-1] or report["modes"] != items[2].summary:
                        raise ValueError("Stale mode or load data")
                    continue
                print(dest.name, flush=True)
                with TemporaryDirectory(dir=args.out) as tmp:
                    work = Path(tmp) / "output"
                    work.mkdir()
                    detail = case(work, items, n, law == "neo")
                    print(
                        detail["peaks"]["maxM"]["maxM"] * 1e6,
                        detail["peaks"]["maxVonMisesPa"]["maxVonMisesPa"],
                        detail["relativeResidual"],
                        detail["relativeEnergyError"],
                        flush=True,
                    )
                    work.rename(dest)


if __name__ == "__main__":
    main()
