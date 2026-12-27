"""Recompute a ground vibration test or a static S10 wind-tunnel point."""

import argparse
from pathlib import Path

import numpy as np

from .equilibrium import MAX_PRESSURE, System
from .files import FixedLoads, ground_files, wind_files
from .harmonic import analyze
from .modes import ground
from .structure import BASE_MM, deck
from .study import measurements, sweep


def selected(args):
    if args.pressure is not None:
        if args.angle is None or not (
            -12 <= args.angle <= 12 and 0 <= args.pressure <= MAX_PRESSURE
        ):
            raise ValueError("Use --angle (-12..12 degrees) and --pressure (0..5000 Pa) together")
        if args.pressure == 0:
            raise ValueError("Use positive dynamic pressure, or --ground")
        return [
            {
                "nominalDeg": args.angle,
                "alphaDeg": args.angle,
                "qPa": float(q),
                "id": "custom",
                "speedMps": float(np.sqrt(2 * q / 1.225)),
            }
            for q in np.linspace(0.0, args.pressure, 1 + max(1, int(np.ceil(args.pressure / 400))))[
                1:
            ]
        ]
    if args.angle is not None:
        raise ValueError("Set --pressure with --angle")
    if args.configuration != "TE" and not args.ground:
        raise ValueError("The recorded static conditions are TE. Use explicit loads for LE.")
    cases = measurements()["cases"]
    if args.all:
        return cases
    key = args.case or "a7-v50"
    requested = next((v for v in cases if v["id"] == key), None)
    if requested is None:
        raise ValueError("Unknown S10 case")
    return [
        v
        for v in cases
        if v["nominalDeg"] == requested["nominalDeg"] and v["qPa"] <= requested["qPa"]
    ]


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("destination", type=Path, help="New output directory")
    action = cli.add_mutually_exclusive_group()
    action.add_argument("--ground", action="store_true", help="Calculate ground vibration modes")
    action.add_argument("--case", metavar="ID", help="Static test ID such as a7-v50 (default)")
    action.add_argument("--all", action="store_true", help="Solve all 35 static conditions")
    action.add_argument("--pressure", type=float, help="Custom dynamic pressure in Pa")
    cli.add_argument("--angle", type=float, help="Custom angle of attack in degrees")
    cli.add_argument("--configuration", choices=("TE", "LE"), default="TE")
    cli.add_argument(
        "--spar-mm", type=float, default=BASE_MM, help="Web thickness in mm, 1.8 to 3.2"
    )
    cli.add_argument("--chord", type=int, default=10, choices=range(2, 13), help="n chord, 6n span")
    cli.add_argument(
        "--response", action="store_true", help="Also compute the first three p-k branches"
    )
    cli.add_argument("--modes", type=int, default=24, choices=range(3, 25))
    cli.add_argument("--quiet", action="store_true")
    args = cli.parse_args()
    target = args.destination
    if target.exists():
        cli.error("Choose a new output directory")
    if args.ground and (args.response or args.angle is not None):
        cli.error("Use --ground alone for dry modes")
    try:
        wing = deck(args.configuration, args.spar_mm)
        rows = [] if args.ground else selected(args)
        if args.response and any(v["speedMps"] < 15 for v in rows[-1:] if not args.all):
            raise ValueError("Use a speed of at least 15 m/s with --response")
    except ValueError as e:
        cli.error(str(e))
    system = System(wing)
    if args.ground:
        report, modes = ground(system, count=args.modes)
        ground_files(target, wing, report, modes)
        print(
            f"{wing.key}  {report['mass']['totalKg']:.6f} kg", np.round(report["hz"][:3], 4), "Hz"
        )
        return
    linear = FixedLoads(system)

    def progress(key, n, step):
        if step["step"] % 10 == 0:
            print(
                f"{key}  {n * 6}x{n}  iter {step['step']}  residual {step['residual']:.3g}",
                flush=True,
            )

    for row, coarse, fine, sub in sweep(
        system, rows, chord=args.chord, progress=None if args.quiet else progress
    ):
        if not args.all and row is not rows[-1]:
            continue
        response = (
            analyze(system, row, fine.q, chord=args.chord, count=args.modes)
            if args.response
            else None
        )
        out = target / row["id"] if args.all else target
        wind_files(out, wing, row, coarse, fine, sub, linear.solve(row, args.chord), response)
        info = fine.summary
        print(
            f"{row['id']}  {row['qPa']:.2f} Pa  tip/span {info['tipRatio']:.6f}  CL {info['cl']:.5f}",
            flush=True,
        )


if __name__ == "__main__":
    main()
