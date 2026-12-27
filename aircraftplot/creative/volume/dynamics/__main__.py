"""Apply a finite load pulse to a free aircraft. Outputs use SI units."""

import argparse
import json
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from ... import design
from ...engineering.__main__ import load_input
from .. import modes, paired
from . import files, loads
from .pulse import Pulse, modal


def run(opts, folder):
    if opts.tet:
        if opts.mass_kg is None:
            raise ValueError("Supply --mass-kg with --tet")
        mesh = opts.tet.read_bytes()
        mass = opts.mass_kg
    else:
        d = design(opts.id) if opts.id else load_input(opts.read)[1]
        mesh = paired.generate(d, opts.grid).tetra
        mass = d["mass"] if opts.mass_kg is None else opts.mass_kg
    result = modes.solve(
        mesh,
        mass,
        young_gpa=opts.young_gpa,
        nu=opts.nu,
        count=opts.count,
        payload_kg=opts.payload_kg,
        center=opts.center,
        radius=opts.radius,
        symmetric=opts.symmetric,
    )
    if opts.wall:
        if opts.patch or opts.axis or opts.patch_radius is not None:
            raise ValueError("Patch settings apply only to --newtons")
        raw = opts.wall.read_bytes()
        data = json.loads(raw)
        component = "pressure" if opts.pressure_only else "total"
        force = loads.wall_force(mesh, data, component=component)
        source = {"wallSHA256": sha256(raw).hexdigest(), "component": component}
    else:
        if opts.pressure_only:
            raise ValueError("--pressure-only requires --wall")
        source = {
            "newtons": opts.newtons,
            "center": opts.patch or (0.45, 0.7, 0.5),
            "radius": 0.18 if opts.patch_radius is None else opts.patch_radius,
            "axis": "xyz".index(opts.axis or "z"),
        }
        force = loads.patch_force(mesh, **source)
    low, high = [result.summary["modes"][i]["hz"] for i in (0, -1)]
    width = 1 / low if opts.width_ms is None else opts.width_ms / 1000
    end = width + 3 / low if opts.end_ms is None else opts.end_ms / 1000
    if not 1e-7 <= width <= end <= 1000:
        raise ValueError("Check pulse width and end time in milliseconds")
    steps = int(np.ceil(32 * max(high, 1 / width) * end)) if opts.steps is None else opts.steps
    drive = Pulse(width, end, opts.height, opts.damping, steps)
    answer = modal(mesh, result, force, drive)
    direct = None
    if opts.direct:
        from .direct import integrate

        direct = integrate(
            mesh,
            result,
            force,
            drive,
            nonlinear=opts.direct == "neo",
            tolerance=opts.tolerance,
            max_iterations=opts.limit,
        )
    return files.write(folder, mesh, result, force, answer, source, direct)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    src = p.add_mutually_exclusive_group(required=True)
    src.add_argument("--id", help="Creative Mode aircraft or study ID")
    src.add_argument("--read", type=Path, help="Creative Mode JSON")
    src.add_argument("--tet", type=Path, help="TET4 solid file, requires --mass-kg")
    p.add_argument("output", type=Path)
    p.add_argument("--grid", type=int, choices=(24, 32, 48, 64, 96), default=24)
    p.add_argument("--mass-kg", type=float)
    p.add_argument("--young-gpa", type=float, default=70)
    p.add_argument("--nu", type=float, default=0.3)
    p.add_argument("--count", type=int, default=8, help="Retained elastic modes (1–8)")
    p.add_argument("--payload-kg", type=float, default=0)
    p.add_argument("--center", type=float, nargs=3, default=(0.5, 0, 0.5))
    p.add_argument("--radius", type=float, default=0.18)
    p.add_argument("--symmetric", action="store_true")
    src = p.add_mutually_exclusive_group(required=True)
    src.add_argument("--wall", type=Path, help="Matching fixed-wall SU2 loads.json")
    src.add_argument("--newtons", type=float, help="Signed reference force on a patch")
    p.add_argument("--patch", type=float, nargs=3, help="Fractional x, signed y, fractional z")
    p.add_argument("--patch-radius", type=float, help="Fraction of largest bounding-box dimension")
    p.add_argument("--axis", choices=("x", "y", "z"))
    p.add_argument("--pressure-only", action="store_true")
    p.add_argument("--width-ms", type=float, help="Pulse duration, default one first-mode period")
    p.add_argument("--end-ms", type=float, help="End time, default three more first-mode periods")
    p.add_argument("--height", type=float, default=0.25, help="Peak multiplier on reference loads")
    p.add_argument("--damping", type=float, default=0.02, help="First-mode damping ratio")
    p.add_argument("--steps", type=int, help="Default ≥32 samples per fastest retained period")
    p.add_argument("--direct", choices=("neo", "linear"), help="Also integrate every elastic DOF")
    p.add_argument("--tolerance", type=float, default=1e-8)
    p.add_argument("--limit", type=int, default=12)
    opts = p.parse_args(argv)
    if opts.output.exists():
        p.error("Choose a new output folder")
    try:
        with TemporaryDirectory(dir=opts.output.parent) as tmp:
            folder = Path(tmp) / "response"
            folder.mkdir()
            report = run(opts, folder)
            folder.rename(opts.output)
        print(json.dumps(report, indent=2, allow_nan=False))
    except (ValueError, OSError, KeyError, np.linalg.LinAlgError, RuntimeError) as exc:
        p.error(str(exc))


if __name__ == "__main__":
    main()
