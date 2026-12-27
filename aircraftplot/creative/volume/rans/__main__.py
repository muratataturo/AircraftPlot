"""Prepare, inspect or transfer one NASA DPW5 L1 wing–body case with SU2."""

import argparse
import json
from pathlib import Path

from . import grid


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True, dest="command")
    p = commands.add_parser("prepare", help="Write SU2 mesh, config and grid audit")
    p.add_argument("ugrid", type=Path)
    p.add_argument("directory", type=Path)
    p.add_argument("--level", choices=tuple(grid.MESHES), default="L1")
    p.add_argument("--mach", type=float, default=grid.REFERENCE_MACH)
    p.add_argument("--angle", type=float, default=grid.ANGLE)
    p.add_argument(
        "--sideslip", type=float, default=0.0, help="deg, use a full-* grid for crossflow"
    )
    p.add_argument("--temperature", type=float, default=grid.TEMP)
    p.add_argument("--reynolds", type=float, default=grid.REYNOLDS)
    p.add_argument("--iterations", type=int, default=grid.DEFAULT_ITERS)
    p.add_argument("--cfl", type=float, default=50)
    p.add_argument("--linear-steps", type=int, default=5)
    more = commands.add_parser("resume", help="Prepare a separate run using a finished stage")
    more.add_argument("source", type=Path)
    more.add_argument("destination", type=Path)
    more.add_argument("--iterations", type=int, default=grid.DEFAULT_ITERS)
    more.add_argument("--cfl", type=float)
    more.add_argument("--linear-steps", type=int)
    view = commands.add_parser("status", help="Report convergence, without exporting loads")
    view.add_argument("directory", type=Path)
    run = commands.add_parser("collect", help="Audit wall loads and transfer onto the WB structure")
    run.add_argument("ugrid", type=Path)
    run.add_argument("directory", type=Path)
    run.add_argument("structure", type=Path, help="Directory containing loads.stl and loads.tet")
    run.add_argument("destination", type=Path)
    run.add_argument(
        "--normal-stress",
        action="store_true",
        help="Recover the full viscous force from a full-span restart.dat",
    )
    args = parser.parse_args()
    try:
        if args.command == "prepare":
            result = grid.prepare(
                args.ugrid,
                args.directory,
                level=args.level,
                mach=args.mach,
                angle=args.angle,
                sideslip=args.sideslip,
                temperature=args.temperature,
                reynolds=args.reynolds,
                iterations=args.iterations,
                cfl=args.cfl,
                linear_steps=args.linear_steps,
            )
        elif args.command == "resume":
            from .restart import resume

            result = resume(
                args.source,
                args.destination,
                iterations=args.iterations,
                cfl=args.cfl,
                linear_steps=args.linear_steps,
            )
        elif args.command == "status":
            from .solution import status

            result = status(args.directory / "history.csv")
        else:
            from .coupling import collect

            result = collect(
                args.ugrid,
                args.directory,
                args.structure,
                args.destination,
                normal_stress=args.normal_stress,
            )
        print(json.dumps(result, indent=2, allow_nan=False))
    except (ValueError, KeyError, ImportError, OSError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
