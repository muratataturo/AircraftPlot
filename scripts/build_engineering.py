"""Reproduce the downloadable engineering screen without network access or a web build."""

import argparse
import csv
import importlib
import io
import json
from collections import Counter
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
VERSION = "1.2.0"


def include(archive, name, source):
    entry = ZipInfo(name, (2026, 12, 18, 0, 0, 0))
    entry.compress_type = ZIP_DEFLATED
    entry.external_attr = 0o100644 << 16
    archive.writestr(entry, source, compresslevel=7)


def table(rows):
    """Record every terminal state, including failures and inapplicable modules."""
    counts = {}
    data = io.StringIO(newline="")
    writer = None
    for n, row in enumerate(rows):
        if not writer:
            writer = csv.DictWriter(data, fieldnames=tuple(row))
            writer.writeheader()
        if row["index"] != n:
            raise ValueError("Unexpected scenario order")
        json.dumps(row, allow_nan=False)
        writer.writerow({k: escape(v) for k, v in row.items()})
        for k, v in row.items():
            if k.endswith("_state") and v:
                counts.setdefault(k, Counter())[v] += 1
        if (n + 1) % 2000 == 0:
            print(n + 1, "designs", flush=True)
    return data.getvalue().encode("utf-8-sig"), counts


def escape(value):
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


def build(output):
    lib = importlib.import_module(PACKAGE + ".creative")
    batch = importlib.import_module(lib.__name__ + ".engineering.batch")
    output.mkdir(exist_ok=True, parents=True)
    path = output / f"aircraft-engineering-{VERSION}.zip"
    records, counts = table(batch.batch_rows())
    cases = (("box", d) for d in lib.explore(lib.design("box"), "table6"))
    trials, trial_counts = table(batch.batch_rows(cases=cases))
    if (
        sum(counts["mission_state"].values()) != len(lib.catalog())
        or sum(trial_counts["mission_state"].values()) != 600
    ):
        raise ValueError("Incomplete engineering screen")
    with ZipFile(path, "w") as z:
        include(z, "engineering.csv", records)
        include(z, "box-600-engineering.csv", trials)
        include(
            z,
            "states.json",
            json.dumps({"catalog": counts, "box": trial_counts}, sort_keys=True, indent=2) + "\n",
        )
        for name in ("LICENSE", "ENGINEERING.md", "CREATIVE.md"):
            include(z, name, (ROOT / name).read_bytes())
        for name in ("SOURCES.md", "FAST-LICENSE.txt", "GPL-3.0.txt"):
            include(z, name, (lib.DATA / name).read_bytes())
        for directory, patterns in (
            (lib.DATA, ["*.json", "*.md", "*.txt"]),
            (lib.DATA.parent, ["*.py"]),
            (lib.DATA.parent / "engineering", ["*.py"]),
            (ROOT / "scripts/sources", ["*.py", "*.zip", "*.xlsx", "*.md"]),
            (ROOT / "examples/engineering", ["*.md", "*.json"]),
            (ROOT / "scripts", ["build_engineering.py"]),
        ):
            for pattern in patterns:
                for f in sorted(directory.glob(pattern)):
                    include(z, str(f.relative_to(ROOT).as_posix()), f.read_bytes())
        include(
            z,
            "README.md",
            (
                "# Creative Mode · Engineering 1.2\n\n"
                "engineering.csv に全設計案、box-600-engineering.csv にボックス翼の試算結果を収録。"
                "いずれも初期仮定での試算です。Examplesの追加条件は適用していません。"
                "空欄を0とみなさず *_state と ENGINEERING.md を確認してください。"
                "製造、運航、認証や安全判断には使えません。\n\n"
                "Each CSV contains model estimates with assumptions, including incomplete and duplicate source records. "
                "The full catalog uses the individual defaults, independent of the five worked examples. "
                "Blank means missing or inapplicable. Check *_state, coverage, source and omitted before comparing. "
                "These are educational calculations only. See ENGINEERING.md for model limits and units. "
                "Keep all source credits, licenses and data with redistribution. See SOURCES.md.\n\n"
                f"Rebuild after extraction with Python 3.11+ from the archive root using `python -m {PACKAGE}.creative.engineering --batch results.csv`. "
                f"Use `python -m {PACKAGE}.creative.engineering box --explore table6 --batch trial.csv` for the second table.\n"
            ),
        )
    print(path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    build(parser.parse_args().output)
