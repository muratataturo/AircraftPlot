"""Compute engineering studies and export numeric histories for further work."""

import argparse
import csv
import json
from pathlib import Path

from .. import SOURCES, catalog, design, explore, validate
from ..__main__ import report, restore_identity
from . import run, study, validate_study
from .batch import batch_rows, write_batch
from .beam_grid import beam_grid, vtk_text
from .settings import CHOICES, MODULES


def records(out):
    """One typed series per table, same labels as in the browser export."""
    for name, path in (
        ("mission", "mission.legs"),
        ("thermal", "thermal.trace"),
        ("cooling", "thermal.cooling"),
        ("restraint", "restraint.trace"),
        ("structure", "structure.trace"),
        ("coupon", "plasticity.coupon.trace"),
        ("section", "plasticity.section.trace"),
        ("residual", "plasticity.section.residual"),
        ("candidates", "battery.candidates"),
        ("pack", "battery.best.trace"),
        ("resize", "resize.trace"),
    ):
        rows = out
        for key in path.split("."):
            rows = rows.get(key, {})
        if isinstance(rows, list):
            for i, row in enumerate(rows):
                yield {
                    "table": name,
                    "index": i,
                    **{k: v for k, v in row.items() if not isinstance(v, (list, dict))},
                }


def write_csv(stream, out):
    rows = list(records(out))
    header = dict.fromkeys(["table", "index", *(k for row in rows for k in row)])
    writer = csv.DictWriter(stream, fieldnames=header)
    writer.writeheader()
    writer.writerows(rows)


def load_input(path):
    raw = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(raw, dict) or raw.get("schema") != "aero-design/1":
        raise ValueError("Provide an aero-design/1 file")
    d = validate(raw["design"])
    key = raw.get("id")
    if not isinstance(key, str) or key not in catalog() or catalog()[key]["layout"] != d["layout"]:
        key = "new-" + d["layout"]
    if "engineering" in raw and raw["engineering"] is None:
        raise ValueError("Expected an aero-study/1 object")
    return key, d, validate_study(raw.get("engineering")), raw


def override(changes, mapping, choices):
    for value in changes:
        key, text = value.split("=", 1)
        if key not in mapping and key not in choices:
            raise ValueError(f"Unknown input {key}")
        mapping[key] = text if key in choices else float(text)


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Educational aircraft engineering models. No certification or flight use."
    )
    parser.add_argument(
        "key", nargs="?", help="Design ID (default evlift). Omit for all in --batch."
    )
    parser.add_argument("--read", type=Path, metavar="DESIGN.json")
    parser.add_argument(
        "--vtk",
        type=Path,
        metavar="BEAM.vtk",
        help="Save the wing beam visualization grid and displacement/stress fields",
    )
    parser.add_argument("--batch", type=Path, metavar="CSV", help="Compare designs in one table")
    parser.add_argument(
        "--source", choices=(*SOURCES, "new"), help="Limit --batch to one collection"
    )
    parser.add_argument(
        "--explore",
        choices=["ideas", "grid", "table6"],
        help="Analyze variants of one design with --batch",
    )
    parser.add_argument("--seed", type=int, default=1, help="Reproducible seed for ideas")
    parser.add_argument(
        "--module",
        choices=MODULES,
        action="append",
        dest="modules",
        help="Repeat to select modules. Default: run all.",
    )
    parser.add_argument(
        "--design",
        metavar="FIELD=VALUE",
        action="append",
        default=[],
        help="Change aircraft geometry or flight conditions",
    )
    parser.add_argument(
        "--set",
        metavar="SETTING=VALUE",
        action="append",
        default=[],
        help="Override an engineering setting",
    )
    parser.add_argument(
        "--segments", type=Path, help="Custom JSON array: minutes, powerKw and ambientC per leg"
    )
    parser.add_argument(
        "--fixed-kg", type=float, help="Iterate with this non-pack mass including payload"
    )
    parser.add_argument(
        "--adopt",
        action="store_true",
        help="Adopt a converged pack and recalculate with the revised gross mass",
    )
    parser.add_argument(
        "--save", type=Path, help="Save design, settings and numeric results as JSON"
    )
    parser.add_argument(
        "--csv", type=Path, help="Export time histories, beam, material and sizing tables"
    )
    parser.add_argument(
        "--list", action="store_true", help="List fields, limits, units and choices"
    )
    args = parser.parse_args(argv)
    from .settings import FIELDS

    if args.list:
        for k, field in FIELDS.items():
            print(field[0], k, field[2], field[3], field[4], field[5], sep="\t")
        for k, field in CHOICES.items():
            print(field[0], k, field[2], ", ".join(field[3]), sep="\t")
        return
    try:
        if (args.explore or args.source) and not args.batch:
            raise ValueError("Use --batch results.csv for design comparisons")
        if args.batch and args.adopt:
            raise ValueError("Adopt one design at a time")
        if args.batch and (args.save or args.csv or args.vtk):
            raise ValueError("Use --save and --csv for a single case, --batch for summaries")
        if args.key and args.read:
            raise ValueError("Choose a design ID or --read")
        if args.source and (args.explore or args.read or args.key):
            raise ValueError("Choose a source collection or a single design")
        all_cases = args.batch and not (args.key or args.read or args.explore)
        if all_cases and args.design:
            raise ValueError("For --design with --batch provide a design ID or --read")
        if args.fixed_kg is not None and args.modules and "battery" not in args.modules:
            raise ValueError("Gross mass iteration needs the battery module")
        paths = [x.resolve() for x in (args.save, args.csv, args.batch, args.vtk) if x]
        if len(set(paths)) != len(paths):
            raise ValueError("Use a different path for each output")
        if (
            args.vtk
            and args.modules
            and "structure" not in args.modules
            and "plasticity" not in args.modules
        ):
            args.modules.append("structure")
        if any(x and x.resolve() in paths for x in (args.read, args.segments)):
            raise ValueError("Use a separate output path")
        if args.read:
            key, d, cfg, raw = load_input(args.read)
        else:
            key = args.key or "evlift"
            d = design(key)
            cfg = study()
            raw = {}
        override(args.design, d, ["layout", "energy", "solver", "drive"])
        validate(d)
        if catalog()[key]["layout"] != d["layout"]:
            key = "new-" + d["layout"]
        settings = cfg["settings"]
        for value in args.set:
            k, v = value.split("=", 1)
            settings[k] = v if k in CHOICES else float(v)
        if args.segments:
            cfg["segments"] = json.loads(args.segments.read_text(encoding="utf-8-sig"))
            settings["profile"] = "manual"
        if args.fixed_kg is not None:
            settings.update(coupling="on", fixedKg=args.fixed_kg)
        if args.batch:
            cases = None if all_cases else [(key, d)]
            if args.explore:
                cases = ((key, p) for p in explore(d, args.explore, args.seed))
            rows = batch_rows(cfg, args.modules, source=args.source, cases=cases)
            from itertools import chain

            first = next(rows, None)
            if first is None:
                raise ValueError("No designs in range")
            with args.batch.open("w", encoding="utf-8-sig", newline="") as stream:
                write_batch(stream, chain([first], rows))
            return
        result = run(d, cfg, args.modules, fixed_kg=args.fixed_kg)
        if args.adopt:
            solved = result.get("resize", {})
            if solved.get("state") != "ok":
                raise ValueError(
                    "Adoption needs a converged battery run with --fixed-kg or coupling=on"
                )
            d = validate(solved["design"])
            cfg["settings"].update(solved["overrides"])
            result = run(d, cfg, args.modules)
        record = report(key, d)
        restore_identity(record, raw)
        record.update(engineering=cfg, analysis=result)
        if args.vtk:
            beam = result["structure"]
            if beam["state"] != "ok":
                raise ValueError("No beam grid available: " + beam["state"])
            args.vtk.write_text(vtk_text(beam_grid(d, beam, result["settings"])), encoding="ascii")
        if args.csv:
            with args.csv.open("w", encoding="utf-8-sig", newline="") as stream:
                write_csv(stream, result)
        encoded = json.dumps(record, allow_nan=False, ensure_ascii=False, indent=2)
        if args.save:
            args.save.write_text(encoded + "\n", encoding="utf8")
        elif not args.csv and not args.vtk:
            print(encoded)
    except (ValueError, TypeError, KeyError, OSError, OverflowError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
