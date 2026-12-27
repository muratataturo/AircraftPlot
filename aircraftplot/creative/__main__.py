"""Portable design files and reproducible bulk screening from the command line."""

import argparse
import csv
import json
import re
import sys
import unicodedata
from pathlib import Path

from . import (
    DATA,
    SOURCES,
    analyze,
    balance,
    catalog,
    design,
    explore,
    grade,
    raw,
    reference,
    validate,
)


def search_key(value):
    """Find hyphenated types and titles with or without spaces and accents."""
    return "".join(c for c in unicodedata.normalize("NFKD", value).casefold() if c.isalnum())


def spreadsheet(v):
    # Preserve actual numbers. Untrusted names should open as labels.
    if isinstance(v, str) and v.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + v
    if isinstance(v, float):
        return round(v, 7)
    return v


def state(r, d, out):
    if d["layout"] == "gyro":
        return "disk_only"
    if d["layout"] == "blimp":
        return "static_lift"
    if out["wing"] and not out["fly"]:
        return "cruise_out_of_scope"
    if out["hover"]:
        return "cruise_and_hover" if out["fly"] else "hover"
    if d["energy"] == "glide":
        return "ideal_glide"
    return "level"


def report(key, d=None, *, archived=False):
    r = (catalog(archived=True) if archived else catalog())[key]
    if d is None:
        d = design(key, archived=archived)
    o = analyze(d)
    return {
        "schema": "aero-design/1",
        "id": key,
        **({"snapshot": "v1.8"} if archived else {}),
        "name": r["name"],
        "paint": {
            "box": "teal",
            "lift": "teal",
            "quad": "slate",
            "x57": "orange",
            "solar": "orange",
        }.get(key, "blue"),
        "origin": r["origin"],
        "coverage": grade(r),
        "omitted": r.get("omitted", ""),
        "source": reference(r),
        "variant": r.get("variant", ""),
        "observations": {
            k: v
            for k, v in raw(r).items()
            if k not in ("id", "name", "ja", "layout", "origin", "variant", "omitted")
        },
        "reference": r.get("check", {}),
        "design": d,
        "regime": state(r, d, o),
        "metrics": o,
    }


def restore_identity(record, data):
    """Carry only validated editable metadata across CLI round trips."""
    if isinstance(data.get("name"), str):
        record["name"] = data["name"][:90]
    if data.get("paint") in ("blue", "teal", "slate", "rose", "orange"):
        record["paint"] = data["paint"]
    if isinstance(data.get("inspiration"), str) and re.fullmatch(
        r"10\.\d{4,9}/[-._;()/:a-z0-9]{1,160}", data["inspiration"], re.IGNORECASE
    ):
        record["inspiration"] = data["inspiration"]
    if "engineering" in data:
        from .engineering import validate_study

        if data["engineering"] is None:
            raise ValueError("Expected an aero-study/1 object")
        record["engineering"] = validate_study(data["engineering"])
    if "volume" in data:
        from .volume import validate_volume

        record["volume"] = validate_volume(data["volume"])


def batch_rows(source=None, cases=None, *, archived=False):
    if cases is None:
        cases = (
            (k, None)
            for k, r in catalog().items()
            if r["origin"] != "new" and (not source or source == r["origin"])
        )
    for k, d in cases:
        item = report(k, d, archived=archived)
        row = {k: v for k, v in item.items() if not isinstance(v, dict)}
        for group, prefix in (
            ("observations", "source_"),
            ("reference", "reported_"),
            ("design", "scenario_"),
            ("metrics", "estimate_"),
        ):
            row.update({prefix + field: value for field, value in item[group].items()})
        yield {k: spreadsheet(v) for k, v in row.items()}


def batch(file, source=None, cases=None, *, archived=False):
    rows = list(batch_rows(source, cases, archived=archived))
    keys = dict.fromkeys(k for r in rows for k in r)
    writer = csv.DictWriter(file, fieldnames=keys)
    writer.writeheader()
    writer.writerows(rows)


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Concept design studies. Educational estimates only."
    )
    parser.add_argument(
        "key", nargs="?", default="box", help="record ID, e.g. box, faa-a20n or new-sail"
    )
    parser.add_argument("--source", choices=SOURCES)
    parser.add_argument("--archived", action="store_true", help="Replay the v1.8 survey inputs")
    parser.add_argument(
        "--papers",
        metavar="TEXT",
        help="search bundled publications and linked analyses by title, DOI, year or topic",
    )
    parser.add_argument("--find", metavar="TEXT", help="list matching source IDs")
    parser.add_argument("--set", action="append", default=[], metavar="FIELD=VALUE")
    parser.add_argument(
        "--batch", type=Path, metavar="CSV", help="export all assignment and estimate columns"
    )
    parser.add_argument("--read", type=Path, metavar="JSON", help="evaluate a Creative Mode design")
    parser.add_argument("--save", type=Path, metavar="JSON")
    parser.add_argument(
        "--explore",
        choices=["ideas", "grid", "table6"],
        help="generate a trial design space in --batch CSV",
    )
    parser.add_argument("--seed", type=int, default=1, help="reproducible sequence for ideas")
    parser.add_argument("--glb", type=Path, metavar="FILE", help="export a standalone color GLB")
    parser.add_argument(
        "--balance",
        type=float,
        metavar="KG",
        help="iterate with a fixed non-energy mass including payload",
    )
    parser.add_argument(
        "--usable", type=float, default=1.0, help="fraction of storage usable, default 1"
    )
    plot = __package__.startswith("aircraftplot.")
    if plot:
        parser.add_argument("--mesh", type=Path, metavar="OBJ_OR_PNG")
    args = parser.parse_args(argv)
    archived = args.archived
    try:
        if args.explore and not args.batch:
            parser.error("--explore requires --batch output.csv")
        if args.batch and not args.explore:
            with args.batch.open("w", encoding="utf-8-sig", newline="") as f:
                batch(f, args.source, archived=archived)
            return
        if args.papers is not None:
            phrase = search_key(args.papers)
            host = "IAEA" if __package__.split(".")[0] == "iaea" else "AircraftPlot"
            examples = f"https://muratataturo.github.io/{host}/examples/?"
            words = [search_key(s) for s in args.papers.split()]
            for item in json.loads((DATA / "analyses.json").read_text(encoding="utf-8")):
                label = search_key(" ".join(map(str, item.values())))
                if all(w in label for w in words):
                    print(
                        item["year"],
                        item["title"],
                        item["author"],
                        item["venue"],
                        item["url"],
                        examples + item["query"],
                        sep="\t",
                    )
            for doi, name, year, theme, surname, venue in json.loads(
                (DATA / "papers.json").read_text(encoding="utf8")
            ):
                if phrase in search_key(" ".join([doi, name, str(year), theme, surname, venue])):
                    print(
                        year,
                        name,
                        surname,
                        venue,
                        "https://doi.org/" + doi,
                        "new-" + theme,
                        sep="\t",
                    )
            return
        if args.find is not None:
            query = search_key(args.find)
            for k, r in (catalog(archived=True) if archived else catalog()).items():
                if args.source and r["origin"] != args.source:
                    continue
                s = " ".join(
                    r.get(x, "") for x in ("id", "name", "ja", "variant", "code", "author")
                )
                if query in search_key(s):
                    print(k, r["name"], r.get("variant", ""), grade(r), sep="\t")
            return
        key = args.key
        data = {}
        if args.read:
            data = json.loads(args.read.read_text(encoding="utf-8-sig"))
            if not isinstance(data, dict) or data.get("schema") != "aero-design/1":
                raise ValueError("Unrecognized design schema")
            d = validate(data["design"])
            key = data.get("id")
            if data.get("snapshot") == "v1.8":
                archived = True
            if not isinstance(key, str) or key not in catalog():
                key = "new-" + d["layout"]
        else:
            d = design(key, archived=archived)
        for expr in args.set:
            field, value = expr.split("=", 1)
            if field not in d:
                raise ValueError("Unknown field " + field)
            d[field] = value if isinstance(d[field], str) else float(value)
        d = validate(d)
        record = (catalog(archived=True) if archived else catalog())[key]
        if record["layout"] != d["layout"]:
            key = "new-" + d["layout"]
        if args.explore:
            choices = list(explore(d, args.explore, args.seed))
            if not choices:
                parser.error("No points inside the input limits")
            with args.batch.open("w", encoding="utf-8-sig", newline="") as f:
                batch(f, cases=((key, p) for p in choices), archived=archived)
            return
        item = report(key, d, archived=archived)
        if args.balance is not None:
            item["balance"] = {
                "fixedKg": args.balance,
                "usable": args.usable,
                **balance(d, args.balance, args.usable),
            }
        restore_identity(item, data)
        if args.glb:
            from .glb import glb

            args.glb.write_bytes(glb(d, item["paint"], item["name"], item["source"]))
        if plot and args.mesh:
            from ..concept import concept

            concept(d).save(args.mesh)
        rendered = json.dumps(item, ensure_ascii=False, allow_nan=False, indent=2)
        if args.save:
            args.save.write_text(rendered + "\n", encoding="utf-8")
        else:
            print(rendered)
    except (ValueError, TypeError, KeyError, OSError, OverflowError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    sys.exit(main())
