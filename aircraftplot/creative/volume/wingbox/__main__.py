"""Solve the published NASA V15 semi-span wingbox under a prescribed static load."""

import argparse
from pathlib import Path


def run(args):
    from .deck import load
    from .loading import viscous
    from .report import write
    from .shell import Model
    from .solve import linear, nonlinear

    if args.output.exists():
        raise ValueError("Choose a new output directory")
    deck = load(args.source)
    if args.rans:
        force, inputs = viscous(
            deck, args.rans, neighbors=args.neighbors, total=not args.pressure_only
        )
    else:
        if args.pressure_only or args.neighbors != 48:
            raise ValueError("Use --rans for CFD load transfer")
        force = deck.force.copy()
        inputs = {"source": "GVW", "subcase": 2, "SPC": 2, "LOAD": 3}
    if not 0 < args.factor <= 1:
        raise ValueError("Load factor must be positive and at most one")
    force *= args.factor
    scales = {k: getattr(args, k) for k in ("shell_a", "shell_b", "beam", "shear")}
    model = Model(deck, **scales)

    def show(row):
        print(
            "load {factor:.5g} / Newton {iteration} / relative {relative:.4g} / max {maxDispM:.8g} m".format(
                **row
            ),
            flush=True,
        )

    states = {"linear": linear(model, force)}
    if not args.linear_only:
        states["nonlinear"] = nonlinear(model, force, steps=args.steps, progress=show)
    report = write(
        args.output, model, states, dict(scales, steps=args.steps, factor=args.factor), inputs
    )
    for k, v in report["results"].items():
        print(f"{k} · peak displacement {v['maxDispM']:.7g} m · energy {v['strainEnergyJ']:.7g} J")
    return report


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path, help="Original NASA V15 ZIP or BDF")
    p.add_argument("output", type=Path)
    p.add_argument(
        "--rans", type=Path, help="Use the right WB outer wing from the RANS example instead of GVW"
    )
    p.add_argument("--pressure-only", action="store_true")
    p.add_argument("--neighbors", type=int, choices=range(12, 129), metavar="12..128", default=48)
    p.add_argument("--factor", type=float, default=1.0)
    p.add_argument("--steps", type=int, default=4)
    p.add_argument("--linear-only", action="store_true")
    p.add_argument(
        "--shell-a", type=float, default=1.0, help="Thickness scale of properties 16 to 21"
    )
    p.add_argument(
        "--shell-b", type=float, default=1.0, help="Thickness scale of properties 22 to 27"
    )
    p.add_argument("--beam", type=float, default=1.0, help="Beam modulus scale")
    p.add_argument(
        "--shear", type=float, default=1.0e6, help="Beam transverse shear stiffness multiplier"
    )
    try:
        run(p.parse_args())
    except (KeyError, ValueError, OSError, RuntimeError, ImportError) as exc:
        p.error(str(exc))


if __name__ == "__main__":
    main()
