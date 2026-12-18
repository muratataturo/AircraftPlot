"""Generate and export an aircraft without opening a GUI unless requested."""

import argparse
import json
from pathlib import Path

from .geometry import build
from .parameters import PRESETS, defaults, load
from .plot import VIEWS


def parser(default="a320"):
    cmd = argparse.ArgumentParser(description=__doc__)
    cmd.add_argument("--cname", help=f"preset ({', '.join(PRESETS)}) or CSV filename")
    cmd.set_defaults(preset=default)
    cmd.add_argument("--aircraft_type", choices=("normal", "drone"), help=argparse.SUPPRESS)
    cmd.add_argument(
        "--engine_type",
        choices=("turbofan", "propeller", "distributed fan"),
        help=argparse.SUPPRESS,
    )
    for key in ("length", "span", "root", "sweep", "dihedral", "reach", "rotor", "stagger"):
        cmd.add_argument(
            "--" + key, type=float, help="degrees" if key in ("sweep", "dihedral") else "metres"
        )
    cmd.add_argument("--component", action="append", help="limit output to this group (repeatable)")
    cmd.add_argument("--view", choices=VIEWS, default="iso")
    cmd.add_argument("--output", "-o", type=Path, help="OBJ, CSV, PNG, SVG or PDF")
    cmd.add_argument("--show", action="store_true", help="open the interactive Matplotlib viewer")
    return cmd


def main(argv=None, *, default="a320", interactive=False):
    cmd = parser(default)
    args = cmd.parse_args(argv)
    preset = args.preset
    if args.aircraft_type == "drone" or args.engine_type == "propeller":
        preset = "drone"
    elif args.engine_type == "distributed fan":
        preset = "a320_dist"
    try:
        p = load(args.cname or preset)
        edits = {k: v for k, v in vars(args).items() if isinstance(v, float)}
        model = build(p, **edits)
        if args.component:
            model = model.select(*args.component)
        if args.output:
            model.save(args.output, view=args.view)
        if args.show or (interactive and not args.output):
            from matplotlib import pyplot as plt

            from .plot import draw

            draw(model, args.view)
            plt.show()
        elif not args.output:
            print(
                json.dumps(
                    {
                        "name": p.name,
                        "parameters": defaults(p) | edits,
                        "components": model.groups,
                        "vertices": len(model.points()),
                        "triangles": sum(len(s.faces) for s in model.surfaces),
                    },
                    indent=2,
                )
            )
    except ImportError as exc:
        cmd.error(f"{exc}. Install aircraftplot[plot] for images and --show")
    except (ValueError, OSError) as exc:
        cmd.error(str(exc))
    return 0
