"""Create a new static aeroelastic study from a design or a closed STL.

No executable or filename is taken from an input JSON. Supply --solver explicitly
to run a local SU2_CFD on the freshly generated case. Use --browser for the
three Euler 3D input files, or omit both to create the first fluid grid only.
"""

import argparse
import csv
import json
import os
import shutil
import subprocess
from pathlib import Path

from .. import design
from ..engineering.__main__ import load_input, override
from . import SolverError, Surface, settings, su2, validate_volume
from .settings import CHOICES, ELASTIC_OPTIONS, elastic_options
from .surface import MODEL_SCHEMA, UNITS

# Only these settings affect the TET4 structural model. Never inherit flow
# conditions from a saved pressure field or the low-Re lattice simulation.
MECHANICS = ("youngGpa", *ELASTIC_OPTIONS)
COLUMNS = (
    "iteration",
    "CL",
    "CD",
    "CMy",
    "logRho",
    "innerIterations",
    "maxDispMm",
    "maxMisesMPa",
    "misesP99MPa",
    "minJ",
    "minFluidJ",
    "fixedNodes",
    "inertialMassKg",
    "coreMassKg",
    "payloadKg",
    "skinMassKg",
    "skinMisesMPa",
    "balanceN",
    "balanceNm",
    "cgX",
    "cgY",
    "cgZ",
    "accelX",
    "accelY",
    "accelZ",
    "alphaX",
    "alphaY",
    "alphaZ",
    "frameShiftM",
    "frameTwistRad",
    "interfaceMm",
    "relativeL2",
    "deltaCL",
    "deltaCD",
    "deltaCMy",
    "settled",
)


def parser():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("output", type=Path, help="New study directory")
    group = p.add_mutually_exclusive_group(required=True)
    group.add_argument("--key", help="Creative Mode catalog ID")
    group.add_argument("--read", type=Path, help="Creative Mode input JSON")
    group.add_argument("--stl", type=Path, help="Closed STL. Supply its area or --surface-json.")
    p.add_argument("--surface-json", type=Path, help="Matching aero-surface/1 settings for --stl")
    p.add_argument("--unit", choices=tuple(UNITS), help="Length unit of --stl, default m")
    p.add_argument("--area-m2", type=float, help="Reference area of --stl in square metres")
    p.add_argument("--grid", type=int, help="Creative mask resolution, 16..160 (default 64)")
    p.add_argument("--size", type=float, default=0.015, help="Relative volume mesh size")
    p.add_argument("--remesh", action="store_true", help="Allow Gmsh to remesh the wall")
    p.add_argument("--angle", type=float, help="Angle of attack, degrees (default 5)")
    p.add_argument("--sideslip", type=float, help="Sideslip, degrees (default 0)")
    p.add_argument("--mach", type=float, default=0.35)
    p.add_argument("--static-pa", type=float, default=101325.0)
    p.add_argument("--temperature-k", type=float, default=288.15)
    p.add_argument(
        "--set",
        action="append",
        default=[],
        metavar="FIELD=VALUE",
        help="Structural inputs: " + ", ".join(MECHANICS),
    )
    p.add_argument("--relaxation", type=float, default=1.0)
    p.add_argument("--iterations", type=int, default=1100, help="Maximum inner SU2 iterations")
    p.add_argument("--updates", type=int, default=10, help="Maximum wall updates after baseline")
    mode = p.add_mutually_exclusive_group()
    mode.add_argument(
        "--browser",
        action="store_true",
        help="Write matching EG3, STL and TET4 inputs without running SU2",
    )
    mode.add_argument(
        "--solver", metavar="SU2_CFD", help="Path or name of your trusted local executable"
    )
    return p


def inputs(args):
    """Normalize geometry and only the relevant settings. Ignore saved results."""
    if not 0 < args.relaxation <= 1 or not 1 <= args.updates <= 100:
        raise ValueError("Choose 0 < relaxation <= 1 and 1..100 updates")
    if not 100 <= args.iterations <= 20000:
        raise ValueError("Choose 100..20000 SU2 iterations")
    raw = {}
    engineering = None
    if args.stl:
        if args.grid is not None:
            raise ValueError("Use --grid with a Creative design only")
        meta = {}
        if args.surface_json:
            raw = json.loads(args.surface_json.read_text(encoding="utf-8-sig"))
            if not isinstance(raw, dict) or raw.get("schema") != MODEL_SCHEMA:
                raise ValueError("Provide the matching aero-surface/1 JSON")
            meta = raw["geometry"]
            if not meta.get("sha256") or "pressure" in raw:
                raise ValueError("Use the original closed STL and its unpressurized settings")
        area = args.area_m2 if args.area_m2 is not None else meta.get("areaM2", 0)
        body = Surface.load(
            args.stl,
            unit=args.unit or meta.get("unit", "m"),
            area_m2=area,
            mass_kg=meta.get("massKg", 0),
            expected=meta.get("sha256"),
        )
        if body.area_m2 <= 0:
            raise ValueError("Provide a positive STL reference area with --area-m2")
        source = {"surface": body.metadata()}
    else:
        if args.surface_json or args.unit or args.area_m2 is not None:
            raise ValueError("Use --surface-json, --unit and --area-m2 with --stl")
        if args.read:
            key, d, engineering, raw = load_input(args.read)
        else:
            key, d = args.key, design(args.key)
        grid = args.grid if args.grid is not None else 64
        data = su2.grid_skin(d, grid)
        body = Surface.load(data, area_m2=d["area"], mass_kg=d["mass"])
        source = {"schema": "aero-design/1", "id": key, "design": d, "grid": grid}
    saved = validate_volume(raw["volume"])["settings"] if "volume" in raw else {}
    values = settings(saved, engineering)
    structure = {k: values[k] for k in MECHANICS}
    override(args.set, structure, {k: CHOICES[k] for k in MECHANICS if k in CHOICES})
    if structure["support"] == "inertia" and structure["inertiaKg"] == 0 and body.mass_kg:
        structure["inertiaKg"] = body.mass_kg
    for k in ("angle", "sideslip"):
        entered = getattr(args, k)
        structure[k] = values[k] if entered is None else entered
    # Flow and constitutive choices are prescribed by the coupling algorithm.
    structure.update(
        law="neo",
        mode="coupled",
        pressureGrid="tet4",
        pressurePa=su2.dynamic_pressure(args.static_pa, args.mach),
    )
    checked = settings(structure)
    elastic_options({k: checked[k] for k in ELASTIC_OPTIONS})
    return body, source, {k: checked[k] for k in structure}


def solve_flow(program, directory):
    """Run only a newly generated config. Capture the log beside the mesh."""
    with (directory / "solver.log").open("xb") as handle:
        result = subprocess.run(
            [program, "wing.cfg"],
            cwd=directory,
            stdout=handle,
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
            env={**os.environ, "OMP_NUM_THREADS": "1"},
            check=False,
        )
    if result.returncode:
        raise ValueError(f"SU2_CFD exit {result.returncode}. Inspect {directory / 'solver.log'}")


def summarize(rows, folder, entry):
    all_values = {**entry, **entry["fluid"], **entry["solid"]}
    rows.append({k: all_values[k] for k in COLUMNS})
    with (folder / "coupling.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
    n = entry["iteration"]
    print(
        f"stage{n}  CL={all_values['CL']:.7f}  CD={all_values['CD']:.7f}  "
        f"max |u|={all_values['maxDispMm']:.6g} mm  "
        f"interface={entry['interfaceMm']:.6g} mm",
        flush=True,
    )


def study(args):
    from . import aeroelastic

    root = args.output
    if root.exists():
        raise ValueError("Use a new output directory")
    program = None
    if args.solver is not None:
        found = shutil.which(args.solver)
        if not found:
            raise ValueError("Pass the executable path of a trusted local SU2_CFD")
        program = str(Path(found).resolve())
    body, source, opts = inputs(args)
    base = root / "base"
    root.mkdir(parents=True, exist_ok=False)
    su2.dump(
        root / "study.json",
        {
            "source": source,
            "settings": opts,
            "mach": args.mach,
            "staticPa": args.static_pa,
            "temperatureK": args.temperature_k,
            "size": args.size,
            "remesh": args.remesh,
            "iterations": args.iterations,
            "updates": args.updates,
            "relaxation": args.relaxation,
        },
    )
    mesh = su2.prepare(
        base,
        body,
        angle=opts["angle"],
        sideslip=opts["sideslip"],
        mach=args.mach,
        static_pa=args.static_pa,
        temperature_k=args.temperature_k,
        size=args.size,
        keep_surface=not args.remesh,
        muscl=True,
    )
    aeroelastic.match_wall(base, mesh)
    (base / "wing.cfg").write_text(
        aeroelastic.configuration(base, args.iterations), encoding="ascii", newline="\n"
    )
    print(f"Euler · {mesh['cells']} cells, min SICN {mesh['minSICN']:.5g}", flush=True)
    for warning in mesh["warnings"]:
        print(warning, flush=True)
    if args.browser:
        from . import euler

        raw = euler.pack(base)
        grid = euler.Grid.read(raw)
        skin = Surface.load(grid.stl, area_m2=grid.area)
        solid = su2.fit_surface(base, skin, size=args.size, optimize=True)
        for warning in solid["warnings"]:
            print(warning, flush=True)
        (base / "loads.stl").write_bytes(grid.stl)
        (base / "body.eg3").write_bytes(raw)
        print(f"Euler 3D · {base} · open body.eg3, loads.stl and loads.tet together")
        print(f"{solid['elements']} TET4 · min SICN {solid['minSICN']:.5g}")
        return None
    if not program:
        print(f"Prepared {base}. No solver requested. Inspect the mesh before running.")
        return None
    rows = []
    previous = None
    current = base
    for n in range(args.updates + 1):
        solve_flow(program, current)
        if n == 0:
            su2.collect(base, mass_kg=body.mass_kg)
            solid = su2.fit(base, size=args.size, optimize=True)
            print(
                f"TET4 · {solid['elements']} elements, min SICN {solid['minSICN']:.5g}", flush=True
            )
            for warning in solid["warnings"]:
                print(warning, flush=True)
            record = json.loads((base / "loads.json").read_bytes())
            record["volume"]["settings"].update(opts)
            su2.dump(base / "loads.json", record)
        out = root / f"stage{n}"
        audit = aeroelastic.advance(
            base,
            current,
            out,
            previous=previous,
            relaxation=args.relaxation,
            iterations=args.iterations,
        )
        summarize(rows, root, audit)
        if audit["settled"]:
            print(f"Converged. Open loads.stl, loads.json and loads.tet together from {out}.")
            return out
        previous = out
        current = previous / "next"
    raise ValueError(f"Outer limit reached without convergence. Inspect {root / 'coupling.csv'}")


def main(argv=None):
    p = parser()
    try:
        study(p.parse_args(argv))
    except ImportError as exc:
        p.error(f"Install the optional su2 dependencies. {exc}")
    except (KeyError, TypeError, OSError, IndexError, ValueError, SolverError) as exc:
        p.error(str(exc))


if __name__ == "__main__":
    main()
