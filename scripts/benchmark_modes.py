"""Rebuild the surveyed grids, solve for four elastic modes, check every degree of freedom."""

import argparse
import csv
import gzip
import importlib
import io
import json
import time
from collections import Counter
from hashlib import sha256
from pathlib import Path

from . import verify_modes

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
MOD = importlib.import_module(PACKAGE + ".creative.volume.modes")
PAIRED = importlib.import_module(PACKAGE + ".creative.volume.paired")
SRC = ROOT / "examples/volume/prisms/survey"
SETTINGS = {"young_gpa": 70, "nu": 0.3, "count": 4, "tolerance": 1.0e-6, "limit": 96}
COLUMNS = (
    "index",
    "id",
    "tetraSHA256",
    "grossKg",
    "nodes",
    "solidCells",
    "state",
    "basis",
    *[f"{k}{i}" for i in range(1, 5) for k in ("hz", "x", "y", "z")],
    "residual",
    "rigidError",
    "orthogonality",
    "stop",
)


def solve(row):
    key = row["id"]
    d = row["design"] if "design" in row else MOD.design(key, archived=True)
    mesh = PAIRED.generate(d, 24).tetra
    if "design" in row:
        n, e, _ = MOD.dimensions(mesh)
        row = {
            **row,
            "solidNodes": str(n),
            "solidCells": str(e),
            "tetraSHA256": sha256(mesh).hexdigest(),
        }
    if sha256(mesh).hexdigest() != row["tetraSHA256"] or float(row["grossKg"]) != d["mass"]:
        raise ValueError(f"The surveyed reference mesh or mass changed for {key}")
    rec = {k: row[k] for k in ("index", "id", "grossKg", "tetraSHA256", "solidCells")}
    rec.update(nodes=row["solidNodes"])
    try:
        result = MOD.solve(mesh, d["mass"], **SETTINGS)
    except MOD.SolverError as exc:
        return dict(rec, state="stopped", stop=exc.code, basis=int(exc.info.get("iteration", 0)))
    r = result.summary
    rec.update(state="ok", basis=r["basis"], **verify_modes.check(mesh, result))
    for i, mode in enumerate(r["modes"], 1):
        for k in ("hz", "x", "y", "z"):
            rec[f"{k}{i}"] = mode[k]
    return rec


def run(out, keys=None, publish=False, boxes=False):
    if publish and keys:
        raise ValueError("Publication requires every surveyed mesh")
    if boxes:
        from .mode_web import box_inputs

        lib = importlib.import_module(PACKAGE + ".creative")
        payload, rows = box_inputs(lib)
    else:
        payload = gzip.decompress((SRC / "survey.csv.gz").read_bytes())
        rows = list(csv.DictReader(io.StringIO(payload.decode("utf-8"))))
    if keys:
        lookup = {r["id"]: r for r in rows}
        rows = [lookup[k] for k in dict.fromkeys(keys)]
    kernel = sha256((ROOT / PACKAGE / "creative/volume/modes.wasm").read_bytes()).hexdigest()
    identity = {
        "schema": "aero-free-survey/1",
        "settings": SETTINGS,
        "modesSHA256": kernel,
        "sourceSHA256": sha256(payload).hexdigest(),
    }
    out.mkdir(exist_ok=True, parents=True)
    steps = out / "progress"
    steps.mkdir(exist_ok=True)
    settings = out / "settings.json"
    if settings.exists() and json.loads(settings.read_bytes()) != identity:
        raise ValueError("Changed kernel, settings or survey. Choose a new output directory")
    settings.write_text(json.dumps(identity, indent=2) + "\n")
    start = time.monotonic()
    states = Counter()
    with (out / "modes.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS, lineterminator="\n")
        w.writeheader()
        for i, item in enumerate(rows, 1):
            marker = steps / (item["index"] + ".json")
            if marker.exists():
                r = json.loads(marker.read_bytes())
                if any(item[k] != r[k] for k in ("tetraSHA256", "id", "grossKg") if k in item):
                    raise ValueError("Stale modal results")
            else:
                r = solve(item)
                tmp = marker.with_suffix(".tmp")
                tmp.write_text(json.dumps(r, allow_nan=False), encoding="utf-8")
                tmp.replace(marker)
            w.writerow(r)
            states[r["state"]] += 1
            if i % 100 == 0 or i == len(rows) or r["state"] != "ok":
                f.flush()
                print(i, item["id"], dict(states), round(time.monotonic() - start, 1), flush=True)
    table = (out / "modes.csv").read_bytes()
    report = dict(identity, states=states, count=len(rows), tableSHA256=sha256(table).hexdigest())
    (out / "modes.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    if publish:
        import shutil

        from .survey_web import compressed

        if len(rows) != (600 if boxes else 12288):
            raise ValueError("Incomplete modal table")
        stem = "box-modes" if boxes else "modes"
        (SRC / (stem + ".csv.gz")).write_bytes(compressed(table))
        shutil.copyfile(out / "modes.json", SRC / (stem + ".json"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--ids", nargs="+")
    parser.add_argument("--publish", action="store_true")
    parser.add_argument("--table6", action="store_true")
    args = parser.parse_args()
    run(args.output, args.ids, args.publish, args.table6)
