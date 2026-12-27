"""Run a hover wake calculation in SI units. Install the wake extra."""

from __future__ import annotations

import argparse
import json
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory

from ... import catalog, design
from ...engineering.__main__ import load_input
from . import airframe as af
from . import study
from .measure import CASES
from .solver import Mesh, Settings


def replay(item):
    """Restore browser discretization only. Always recompute loads, packs and fields."""
    if "wake" not in item:
        return {}
    live = item["wake"]
    if not isinstance(live, dict) or live.get("schema") != "aero-live-wake/1":
        raise ValueError("Expected an aero-live-wake/1 object")
    options = live.get("settings")
    if not isinstance(options, dict) or not options:
        raise ValueError("Missing browser wake settings")
    n = options.get("resolution")
    nu = options.get("viscosity")
    resistance = options.get("penalty")
    if not (
        type(n) is int
        and n in (4, 6, 8, 12)
        and type(nu) in (int, float)
        and nu in (0.0075, 0.015, 0.03)
        and type(resistance) in (int, float)
        and resistance in (30, 60, 120)
    ):
        raise ValueError("Invalid browser wake parameters")
    defaults = {"grid": n, "nu": nu, "penalty": resistance}
    if "solid" in live:
        m = live["solid"]
        if not isinstance(m, dict) or not m:
            raise ValueError("Missing solid settings")
        props = {
            "young": m["youngGpa"],
            "alpha_micro": m["alphaMicro"],
            "law": m["law"],
            "yield_mpa": m["yieldMpa"],
        }
        study.response.material(**props)
        defaults.update(props)
    return defaults


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("dest", type=Path, help="Write a new result directory")
    who = p.add_mutually_exclusive_group(required=True)
    who.add_argument(
        "--case",
        choices=[k for k, c in CASES.items() if c["cant"] == "flat"],
        help="Compare a planar four-disk solution with the paper",
    )
    who.add_argument("--id", help="Creative Mode electric four-axis multirotor")
    who.add_argument(
        "--input",
        type=Path,
        help="Use geometry and operating conditions in an aero-design/1 JSON and rebuild both pack studies",
    )
    p.add_argument(
        "--reuse",
        type=Path,
        help="Re-sample a verified field directory, with matching CFD settings",
    )
    p.add_argument("--grid", type=int, help="Pressure cells per motor diagonal")
    p.add_argument("--radius", type=float, help="Transverse half-width in diagonals")
    p.add_argument("--upstream", type=float, help="Inlet distance in diagonals")
    p.add_argument("--depth", type=float, help="Outlet distance in diagonals")
    p.add_argument(
        "--full", action="store_true", help="Remove disk symmetry, implicit with --id/--input"
    )
    p.add_argument("--time", type=float, help="End time in units of l/U_H")
    p.add_argument("--mean", type=float, help="Final averaging window in the same units")
    p.add_argument("--nu", type=float, help="Effective viscosity divided by U_H l")
    p.add_argument("--safety", type=float, help="Explicit step factor")
    p.add_argument("--upwind", type=float, help="Upwind fraction in the shared flux")
    p.add_argument("--penalty", type=float, help="Body resistance in units of U_H/l")
    p.add_argument("--resolution", type=int, help="Structural sampling level, default 24")
    p.add_argument(
        "--law", choices=("neo", "finiteJ2"), help="Elastic or elastoplastic finite-strain response"
    )
    p.add_argument("--young", type=float, help="Young's modulus in GPa, default 70")
    p.add_argument(
        "--alpha-micro", type=float, help="Thermal expansion in micrometers/(m K), default 23"
    )
    p.add_argument("--yield-mpa", type=float, help="J2 yield stress in MPa, default 280")
    a = p.parse_args(argv)
    if a.dest.exists():
        p.error("Destination already exists")
    grid = Mesh(12, 3, 2, 8, not a.full) if a.case else af.FRAME_GRID
    cfg = Settings(time=32, mean=4) if a.case else af.FRAME_TIME
    solid_fields = ("law", "young", "alpha_micro", "yield_mpa")
    if a.case and any(getattr(a, k) is not None for k in (*solid_fields, "resolution", "penalty")):
        p.error("The laboratory comparison has no structural body")
    if a.id and a.id not in catalog():
        p.error("Unknown design ID")

    def update(obj, kw):
        return replace(obj, **{k: v for k, v in kw.items() if v is not None})

    try:
        if a.input:
            key, d, _, saved = load_input(a.input)
            for keyname, value in replay(saved).items():
                if getattr(a, keyname) is None:
                    setattr(a, keyname, value)
        material = {k: getattr(a, k) for k in solid_fields if getattr(a, k) is not None}
        study.response.material(**material)
        grid = update(
            grid,
            {"per_length": a.grid, "radius": a.radius, "upstream": a.upstream, "depth": a.depth},
        )
        cfg = update(
            cfg,
            {
                "time": a.time,
                "mean": a.mean,
                "viscosity": a.nu,
                "safety": a.safety,
                "upwind": a.upwind,
            },
        )
        if not a.case:
            if a.id:
                key, d = a.id, design(a.id)
            if d["energy"] != "battery" or d["layout"] != "multi" or d["rotors"] != 4:
                p.error("Select an electric four-axis multirotor")
            if d["minutes"] < 0.02:
                p.error("Select a positive hover time of at least 0.02 min")

        def progress(sample, _velocity, _pressure):
            if sample["step"] % 500 == 0:
                print(
                    f"Step {sample['step']}  t={sample['t']:.3f}  max divergence={sample['divMax']:.2e}",
                    flush=True,
                )

        a.dest.parent.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=a.dest.parent) as tmp:
            out = Path(tmp) / "wake"
            if a.case:
                status, _ = study.experimental(
                    out, a.case, grid, cfg, callback=progress, source=a.reuse
                )
                message = status["models"]
            else:
                status, _, _ = study.aircraft(
                    out,
                    key,
                    d,
                    grid=grid,
                    material=material,
                    settings=cfg,
                    penalty=60 if a.penalty is None else a.penalty,
                    resolution=24 if a.resolution is None else a.resolution,
                    callback=progress,
                    source=a.reuse,
                )
                message = {
                    "power": status["power"],
                    "packs": {k: (r["selected"] or r["state"]) for k, r in status["packs"].items()},
                }
            if a.dest.exists():
                p.error("Destination was created during the solve")
            out.rename(a.dest)
        print(json.dumps(message, indent=2, allow_nan=False))
    except (ValueError, TypeError, KeyError, OSError) as exc:
        p.error(str(exc))


if __name__ == "__main__":
    main()
