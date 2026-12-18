"""Reproducible full-airframe studies and resolution comparisons."""

import argparse
import csv
import json
from hashlib import sha256
from pathlib import Path

from .. import design
from ..__main__ import report, restore_identity
from ..engineering.__main__ import load_input, override
from . import SCHEMA, SolverError, settings, simulate, validate_volume
from .export import histories, span_csv
from .settings import CHOICES, FIELDS
from .surface import MODEL_SCHEMA, UNITS, Surface


def local_model(args):
    """STL bytes are always explicitly supplied. No filename or URL from a JSON is opened."""
    default = design(args.key) if args.key else {"mass": 0, "area": 0}
    info = {}
    model = {"schema": MODEL_SCHEMA}
    if args.read:
        raw = json.loads(args.read.read_text(encoding="utf-8-sig"))
        if not isinstance(raw, dict) or raw.get("schema") != MODEL_SCHEMA:
            raise ValueError("Provide an aero-surface/1 analysis together with its STL")
        model["volume"] = validate_volume(raw["volume"])
        if "pressure" in raw:
            model["pressure"] = raw["pressure"]
            if "tetraSha256" in raw:
                model["tetraSha256"] = raw["tetraSha256"]
        info = raw["geometry"]
        if (
            not isinstance(info, dict)
            or set(info) != {"sha256", "unit", "massKg", "areaM2"}
            or not isinstance(info["sha256"], str)
        ):
            raise ValueError("Invalid STL metadata")
    unit = args.unit or info.get("unit", "m")
    mass = info.get("massKg", default["mass"]) if args.mass_kg is None else args.mass_kg
    area = info.get("areaM2", default["area"]) if args.area_m2 is None else args.area_m2
    surface = Surface.load(
        args.stl,
        unit=unit,
        mass_kg=mass,
        area_m2=area,
        expected=info.get("sha256"),
        pressure=model.get("pressure"),
        tetra=args.tetra,
        expected_tetra=model.get("tetraSha256"),
    )
    if args.tetra:
        model["tetraSha256"] = sha256(surface.tetra).hexdigest()
    model["geometry"] = surface.metadata()
    print(
        f"Local STL · {len(surface.triangles) // 10} triangles · {unit} · {mass} kg · {area or 'frontal projection'} m²"
    )
    return "stl-" + surface.digest[:12], surface, model


def main(argv=None):
    p = argparse.ArgumentParser(
        description="Whole-airframe 3D studies. Educational approximations only."
    )
    p.add_argument("key", nargs="?", help="Aircraft catalog ID (default bwb)")
    p.add_argument(
        "--read", type=Path, help="Creative Mode JSON (recompute, ignore stored results)"
    )
    p.add_argument(
        "--tetra", type=Path, help="Boundary-conforming TET4 file for an imported pressure study"
    )
    p.add_argument(
        "--stl", type=Path, help="Local closed STL in aircraft axes (+x aft, +y starboard, +z up)"
    )
    p.add_argument("--unit", choices=tuple(UNITS), help="STL length unit, default m")
    p.add_argument(
        "--area-m2", type=float, help="STL force reference area (0 uses the frontal projection)"
    )
    p.add_argument("--mass-kg", type=float, help="STL mass for a distributed g load")
    p.add_argument("--mode", choices=CHOICES["mode"])
    p.add_argument("--grid", type=int, help="Resolution along the longest dimension")
    p.add_argument("--set", action="append", default=[], metavar="FIELD=VALUE")
    p.add_argument("--list", action="store_true", help="Show all names, defaults and bounds")
    p.add_argument("--save", type=Path, metavar="JSON", help="Inputs, scalar results and histories")
    p.add_argument("--csv", type=Path, help="Convergence histories")
    p.add_argument(
        "--span",
        type=Path,
        metavar="CSV",
        help="Per-strip forces, displacements and temperatures along y",
    )
    p.add_argument(
        "--series",
        type=Path,
        metavar="DIR",
        help="New folder for a VTK series of converged quasi-static solid steps",
    )
    p.add_argument(
        "--cut",
        metavar="AXIS=METRES",
        help="Intersect the reference solid, e.g. --cut y=14.5. Use with --vtk (requires NumPy).",
    )
    p.add_argument(
        "--sections",
        type=Path,
        metavar="CSV",
        help="Area-weighted motion and twist on 82 fitted TET4 sections (requires NumPy)",
    )
    p.add_argument(
        "--vtk",
        type=Path,
        metavar="PREFIX",
        help="Export solid, flow, pressure skin or temperature VTK files",
    )
    p.add_argument(
        "--compare", type=int, nargs="+", metavar="N", help="Also solve these grid sizes"
    )
    p.add_argument(
        "--table", type=Path, metavar="CSV", help="One summary per grid, including stop reasons"
    )
    p.add_argument(
        "--memory",
        type=int,
        default=512,
        metavar="MiB",
        help="Solver memory budget (16 to 768 MiB)",
    )
    args = p.parse_args(argv)
    if args.list:
        for k, (default, lo, hi, _) in FIELDS.items():
            print(f"{k} = {default} ({lo}..{hi})")
        for k, values in CHOICES.items():
            print(f"{k} = {', '.join(values)}")
        return
    if args.read and args.key:
        p.error("Use an aircraft ID or --read")
    if args.compare and not args.table:
        p.error("Choose --table for grid comparisons")
    try:
        if not args.stl and any(
            x is not None for x in (args.unit, args.area_m2, args.mass_kg, args.tetra)
        ):
            p.error("Supply --stl for STL units, mass and reference area")
        if args.stl:
            key, d, file = local_model(args)
        elif args.read:
            document = json.loads(args.read.read_text(encoding="utf-8-sig"))
            if not isinstance(document, dict):
                raise ValueError("Expected a JSON object for the analysis")
            if document.get("schema") == MODEL_SCHEMA:
                p.error("Supply the matching local file with --stl")
            key, d, _, data = load_input(args.read)
            file = report(key, d)
            restore_identity(file, data)
        else:
            key = args.key or "bwb"
            d = design(key)
            file = report(key, d)
        values = settings(file.get("volume", {}).get("settings"), file.get("engineering"))
        if args.tetra:
            values["pressureGrid"] = "tet4"
        override(args.set, values, CHOICES)
        if args.grid is not None:
            values["resolution"] = args.grid
        if args.mode is not None:
            values["mode"] = args.mode
        cfg = settings(values)
        if cfg["mode"] == "coupled" and cfg["pressureGrid"] == "tet4" and args.compare:
            p.error(
                "--compare refines the regular grid only. Use different fitted meshes to refine TET4."
            )
        if args.cut is not None:
            from . import plane

            if (
                not args.vtk
                or cfg["mode"] == "flow"
                or cfg["mode"] == "heat"
                and cfg["heatApply"] != "stress"
            ):
                p.error("--cut requires --vtk and a structural solution")
            axis, metre = plane.parse(args.cut)
        if args.sections and not (
            args.tetra and cfg["mode"] == "coupled" and cfg["pressureGrid"] == "tet4"
        ):
            p.error("--sections requires a coupled case with --tetra")
        grids = list(dict.fromkeys([cfg["resolution"], *(args.compare or [])]))
        rows = []
        root_error = None
        for i, n in enumerate(grids):
            params = settings({**cfg, "resolution": n})
            try:
                keep_fields = i == 0 and bool(args.vtk or args.sections)
                if args.series and i == 0:
                    from .series import solve_series

                    if params["mode"] == "flow" or (
                        params["mode"] == "heat" and params["heatApply"] != "stress"
                    ):
                        p.error("--series requires a structural solution")
                    result = solve_series(
                        d, params, args.series, budget=args.memory, fields=keep_fields
                    )
                else:
                    result = simulate(d, params, budget=args.memory, fields=keep_fields)
            except SolverError as e:
                if not args.table:
                    raise
                rows.append({"id": key, **params, "status": str(e)})
                if i == 0:
                    root_error = e
                continue
            params = result.inputs
            row = {"id": key, **params, "status": "ok", **result.stats}
            rows.append(row)
            print(f"{key} · {n} · {row['solidCells']:.0f} solid cells")
            if row["chordCells"]:
                print(f"Mean chord · {row['chordCells']:.3g} cells")
                if row["chordCells"] < 4:
                    print(
                        "Very coarse chord. Compare finer grids before interpreting the wing loads."
                    )
            if row["heatState"] != "off":
                print(
                    f"Conduction · peak {row['maxC']:.6g} °C · rejected {row['rejectedW']:.6g} W · imbalance {row['heatBalance']:.3g}"
                )
            if row["flowState"] == "external":
                print(
                    f"{'Euler 3D' if row.get('solverLocal') else 'SU2'} pressure · CL {row['meanCpLift']:.6g} · CD {row['meanCpDrag']:.6g} · transfer error {row['transferN']:.3g} N / {row['transferNm']:.3g} N m"
                )
                if "solverRe" in row:
                    print(
                        f"RANS transferred ({params['wallLoad']}) · CL {row['meanLift']:.7g} · CD {row['meanDrag']:.7g}"
                    )
            elif row["flowState"] != "off":
                print(
                    f"CFD {row['flowState']} · CL {row['meanLift']:.6g} · CD {row['meanDrag']:.6g} · RMS {row['flowResidual']:.3g}"
                )
                print(
                    f"Mean body moments / (q S L) · {row['meanMx']:.6g} / {row['meanMy']:.6g} / {row['meanMz']:.6g}"
                )
            if row["solidState"] != "off":
                print(
                    f"FEM {row['solidState']} · {row['maxDispMm']:.6g} mm · {row['maxMisesMPa']:.6g} MPa · residual {row['relative']:.3g}"
                )
                if params["law"] in ("j2", "finiteJ2"):
                    print(
                        f"J2 {row['atLoadMm']:.6g} mm at peak load · {row['maxPlasticPct']:.6g}% plastic strain · {row['plasticVolumePct']:.4g}% yielded · {row['dissipatedJ']:.6g} J dissipated"
                    )
                if params["law"] not in ("neo", "finiteJ2") and row["peakGradient"] > 0.05:
                    print(
                        "Check the small-strain assumption. Peak displacement gradient exceeds 0.05."
                    )
            if i:
                continue
            if args.save:
                file["volume"] = {"schema": SCHEMA, "settings": params}
                file["volumeResult"] = result.summary()
                args.save.write_text(
                    json.dumps(file, allow_nan=False, ensure_ascii=False, indent=2) + "\n",
                    encoding="utf-8",
                )
            if args.csv:
                args.csv.write_bytes(histories(result).encode("utf-8-sig"))
            if args.span:
                args.span.write_bytes(span_csv(result).encode("utf-8-sig"))
            if args.sections:
                from .sections import stations

                cuts = stations(result)
                with args.sections.open("w", encoding="utf-8-sig", newline="") as f:
                    writer = csv.DictWriter(f, fieldnames=list(cuts[0]), lineterminator="\n")
                    writer.writeheader()
                    writer.writerows(cuts)
            if args.cut is not None:
                internal = plane.intersect(result, axis, metre)
                Path(f"{args.vtk}-cut.csv").write_bytes(plane.csv_data(internal))
                Path(f"{args.vtk}-cut.vtk").write_bytes(plane.vtk(internal))
            if args.vtk:
                for part in ("solid", "flow", "heat", "skin"):
                    if part == "flow" and row["flowState"] == "external":
                        continue
                    if row[("flow" if part == "skin" else part) + "State"] != "off":
                        Path(f"{args.vtk}-{part}.vtk").write_bytes(result.vtk(part))
        if args.table:
            with args.table.open("w", encoding="utf-8-sig", newline="") as f:
                writer = csv.DictWriter(
                    f, fieldnames=list(dict.fromkeys(k for r in rows for k in r))
                )
                writer.writeheader()
                writer.writerows(rows)
        if root_error:
            raise root_error
    except (ValueError, KeyError, TypeError, OSError, ImportError) as e:
        p.error(str(e))


if __name__ == "__main__":
    main()
