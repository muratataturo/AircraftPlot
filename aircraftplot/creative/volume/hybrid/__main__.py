"""Full-span RANS (SA), wall loads, and static two-way nonlinear TET4 coupling."""

import argparse
import json
from pathlib import Path
from zipfile import BadZipFile

from ... import design
from ...engineering.__main__ import load_input, override
from .. import SolverError, euler
from ..rans.solution import status
from ..settings import CHOICES, DEFAULTS, ELASTIC_OPTIONS, THERMAL_OPTIONS
from . import case, coupled, mission, transient
from .job import LIMITS, Conditions, Job

OPTIONS = ELASTIC_OPTIONS + THERMAL_OPTIONS


def stage(text):
    try:
        a, b, c = text.split(",")
        values = int(a), float(b), int(c)
        if not (100 <= values[0] <= 20000 and 1 <= values[1] <= 500 and 1 <= values[2] <= 15):
            raise ValueError
        return values
    except ValueError as exc:
        raise argparse.ArgumentTypeError(
            "Expected iterations,CFL,linear_steps e.g. 1600,20,5"
        ) from exc


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    new = commands.add_parser("job", help="Bundle a matched .eg3 and .tet as a data-only input")
    new.add_argument("grid", type=Path)
    new.add_argument("tetra", type=Path)
    new.add_argument("output", type=Path)
    new.add_argument("--mach", type=float, default=Conditions.mach)
    new.add_argument("--angle", type=float, default=Conditions.angle, help="degrees, -3 to 6")
    new.add_argument(
        "--sideslip", type=float, default=Conditions.sideslip, help="degrees, -10 to 10"
    )
    new.add_argument(
        "--temperature", type=float, default=Conditions.temperature, help="freestream K"
    )
    new.add_argument("--reynolds", type=float, default=Conditions.reynolds, help="based on chord")
    new.add_argument("--chord", type=float, help="reference length in m, default area/span")
    new.add_argument("--layers", type=int, default=Conditions.layers)
    new.add_argument("--growth", type=float, default=Conditions.growth)
    new.add_argument("--first-m", type=float, dest="firstM", help="target first-layer height in m")
    cruise = commands.add_parser("cruise", help="Build matched grids at design speed and altitude")
    source = cruise.add_mutually_exclusive_group(required=True)
    source.add_argument("--id", help="Creative Mode catalog ID")
    source.add_argument("--read", type=Path, help="Saved aero-design/1 JSON")
    cruise.add_argument("output", type=Path, help="New data-only job ZIP")
    cruise.add_argument("--grid", type=int, default=24, dest="resolution")
    cruise.add_argument("--scale", type=int, default=8)
    cruise.add_argument("--angle", type=float, default=5.0)
    cruise.add_argument("--sideslip", type=float, default=0.0)
    cruise.add_argument("--layers", type=int, default=16)
    cruise.add_argument("--growth", type=float, default=1.48)
    heat = commands.add_parser(
        "transient", help="Run the complete mission on the fitted thermal grid without SU2"
    )
    heat.add_argument("job", type=Path)
    heat.add_argument("destination", type=Path)
    heat.add_argument("--power", type=Path, required=True)
    heat.add_argument(
        "--dt", type=float, default=5, help="Maximum step in s, split at every leg boundary"
    )
    heat.add_argument(
        "--startup", type=int, default=1, help="Split the first step of each leg into 1–128 parts"
    )
    heat.add_argument(
        "--contact-w",
        type=float,
        dest="contactW",
        help="Total cell-to-structure conductance in W/K",
    )
    heat.add_argument(
        "--film", type=float, default=25, help="Exterior film coefficient in W/(m² K)"
    )
    heat.add_argument(
        "--conductivity", type=float, default=150, help="Solid conductivity in W/(m K)"
    )
    heat.add_argument(
        "--layout", choices=("single", "pair"), dest="payloadLayout", default="single"
    )
    for axis in ("X", "Y", "Z", "Radius"):
        name = "payload" + axis + "Pct"
        heat.add_argument(
            "--" + axis.lower() + "-pct", type=float, dest=name, default=DEFAULTS[name]
        )
    heat.add_argument(
        "--wall", type=Path, help="Matching RANS loads.json for an optional static response"
    )
    heat.add_argument("--leg", type=int, help="Zero-based cruise leg for the response")
    heat.add_argument("--young-gpa", type=float, default=70)
    heat.add_argument(
        "--alpha-micro", type=float, default=23, help="Thermal expansion in microstrain per K"
    )
    heat.add_argument("--steps", type=int, default=3, help="Nonlinear load increments")
    view = commands.add_parser("status", help="Read a single SU2 stage's history")
    view.add_argument("folder", type=Path)
    for name, desc in (
        ("prepare", "Build a mesh and inspect the layer report without running SU2"),
        ("run", "Solve on the reference grid, then transfer once to the solid"),
        ("lift", "Search incidence for a lift coefficient or weight at fixed dynamic pressure"),
        ("couple", "Re-solve on each updated geometry until both fields settle"),
    ):
        cmd = commands.add_parser(name, help=desc)
        cmd.add_argument("job", type=Path)
        cmd.add_argument("destination", type=Path, help="New work directory")
        cmd.add_argument(
            "--stage",
            type=stage,
            action="append",
            help="Iterations,CFL,linear_steps, repeat to restart automatically",
        )
        if name == "prepare":
            continue
        cmd.add_argument("--solver", default="SU2_CFD", help="Trusted local SU2 8.6 executable")
        cmd.add_argument("--threads", type=int, default=1)
        cmd.add_argument(
            "--full-field",
            action="store_true",
            help="Include all SI fields, not just Mach, Cp and velocity",
        )
        cmd.add_argument(
            "--reuse",
            type=Path,
            action="append",
            default=[],
            metavar="STEP",
            help=(
                "One prior run directory per sampled incidence, in order"
                if name == "lift"
                else "Replay completed outer steps in order, after rechecking each field"
            ),
        )
        cmd.add_argument(
            "--resume",
            type=Path,
            metavar="STEP",
            help="Continue a step from its last completed stage, after any --reuse steps",
        )
        cmd.add_argument("--young-gpa", type=float, default=70)
        cmd.add_argument("--power", type=Path, help="JSON report saved from hybrid cruise")
        cmd.add_argument(
            "--leg", type=int, help="Zero-based powered leg for pack mass and steady heat"
        )
        cmd.add_argument(
            "--set",
            action="append",
            default=[],
            metavar="FIELD=VALUE",
            help="Optional structural inputs include " + ", ".join(OPTIONS),
        )
        if name == "lift":
            goal = cmd.add_mutually_exclusive_group(required=True)
            goal.add_argument("--target", type=float, help="Lift coefficient")
            goal.add_argument("--mass-kg", type=float, help="Weight divided by 9.80665 m/s²")
            cmd.add_argument("--lower", type=float, default=-1)
            cmd.add_argument("--upper", type=float, default=5)
            cmd.add_argument("--limit", type=int, default=8)
            cmd.add_argument("--tolerance", type=float, default=0.0005, help="Absolute error in CL")
            cmd.add_argument("--updates", type=int, choices=range(21), default=0)
            cmd.add_argument("--relaxation", type=float, default=1)
        if name == "couple":
            cmd.add_argument("--relaxation", type=float, default=1)
            cmd.add_argument("--updates", type=int, choices=range(1, 21), default=6)
    a = vars(parser.parse_args())
    mode = a.pop("command")
    try:
        if mode == "job":
            grid = euler.Grid.read(a.pop("grid"))
            with a.pop("tetra").open("rb") as f:
                tet = f.read(LIMITS["loads.tet"] + 1)
            out = a.pop("output")
            job = Job(grid, tet, Conditions.defaults(grid, **a))
            job.write(out)
            result = job.metadata
        elif mode == "cruise":
            key = a.pop("id")
            src = a.pop("read")
            dest = a.pop("output")
            if src:
                key, d, inputs, _ = load_input(src)
            else:
                d, inputs = design(key), None
            job = mission.cruise(d, **a)
            result = mission.report(key, d, inputs, job)
            job.write(dest)
        elif mode == "transient":
            job = Job.read(a.pop("job"))
            result = transient.run(job, **a)
        elif mode == "status":
            result = status(a["folder"] / "history.csv", full=True)
        else:
            job = Job.read(a.pop("job"))
            stages = a.pop("stage") or (
                case.DEFAULT_STAGES[:1] if mode == "prepare" else case.DEFAULT_STAGES
            )
            if mode == "prepare":
                if len(stages) != 1:
                    raise ValueError("prepare accepts one stage")
                result = case.Case.create(job).prepare(a["destination"], stages[0])
            else:
                edits = a.pop("set")
                patch = {k: DEFAULTS[k] for k in OPTIONS}
                override(edits, patch, {k: CHOICES[k] for k in OPTIONS if k in CHOICES})
                structure = {x.split("=", 1)[0]: patch[x.split("=", 1)[0]] for x in edits}
                power, leg = a.pop("power"), a.pop("leg")
                if (power is None) != (leg is None):
                    raise ValueError("Use --power and --leg together")
                if power is not None:
                    loads = mission.from_report(power, job, leg)
                    if set(structure) & set(loads):
                        raise ValueError("Keep battery-derived settings separate from --set")
                    structure.update(loads)
                    kind = mission.load_report(power, job)["battery"]["legs"][leg]["kind"]
                    if kind in ("hoverIn", "hoverOut"):
                        structure.setdefault("steps", 20)
                if mode == "lift":
                    from .lift import fixed_lift

                    result = fixed_lift(
                        job,
                        **a,
                        structure=structure,
                        stages=stages,
                        power_data=mission.load_report(power, job) if power is not None else None,
                    )
                else:
                    result = coupled.run(job, **a, structure=structure, stages=stages)
        print(json.dumps(result, indent=2, allow_nan=False))
    except (
        ImportError,
        AttributeError,
        IndexError,
        ValueError,
        KeyError,
        OSError,
        BadZipFile,
        SolverError,
        TypeError,
        OverflowError,
        AssertionError,
        StopIteration,
        RecursionError,
    ) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
