"""Quantize only the display fields. Keep fluxes, scores and loads at solver precision."""

from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import importlib
import json
from pathlib import Path

import numpy as np

from .benchmark_wake import AIR_TEST, GEOMETRIES, RUNS, TEST, W, read, rotor, study
from .verify_wake import field_check

measure = importlib.import_module(W + "measure")
SOURCE = Path(__file__).resolve().parents[1] / "examples/rotor/packs.json"


def binary(folder, name, b):
    path = folder / (name + ".gz")
    path.write_bytes(gzip.compress(b, compresslevel=6, mtime=0))
    return {"file": name, "bytes": len(b), "sha256": hashlib.sha256(b).hexdigest()}


def volume(folder, case, src, field):
    n = field.mesh.shape
    arrays = (*field.velocity, field.pressure)
    factors = []
    raw = bytearray()
    err = 0.0
    for a in arrays:
        scale = max(1.0, float(np.max(abs(a)))) / 32760
        b = np.rint(a / scale).astype("<i2")
        err = max(err, float(abs(a - b * scale).max()))
        factors.append(scale)
        raw.extend(b.tobytes())
    if err > 1.0e-4:
        raise ValueError("Velocity/pressure quantization error exceeds 0.0001")
    phases = field.history
    skip = max(1, len(phases) // 60)
    v = {
        **binary(folder, case + ".bin", bytes(raw)),
        "shape": list(n),
        "origin": list(field.mesh.origin),
        "h": field.mesh.h,
        "quarter": field.mesh.quarter,
        "factors": factors,
        "maxError": err,
        "samples": [
            [r[k] for k in ("t", "diskSpeed", "downMax", "outletFraction", "dragFraction")]
            for r in phases[:-1:skip] + phases[-1:]
        ],
    }
    if (src / "loads.bin").exists():
        v["forces"] = binary(folder, case + "-loads.bin", (src / "loads.bin").read_bytes())
    return v


def points(file):
    with file.open(encoding="utf-8") as f:
        return [
            {
                "case": row["case"],
                "kind": row["kind"],
                **{
                    k: (float(row[k]) if row[k] else None)
                    for k in ("s", "r", "observed", "cfd", "jet")
                },
            }
            for row in csv.DictReader(f)
        ]


def simple(b):
    return {key: b[key] for key in ("state", "selected", "initial", "limitC", "trials")}


def airframes(root, out):
    frames = {}
    previous = {item["id"]: item for item in read(SOURCE)["cases"]}
    for key in rotor.REFERENCES:
        src = root / (key + "-n12")
        c = read(src / "airframe.json")
        f, settings, d = study.storage.read(src / "field")
        if settings.mean != 3 or f.mesh.quarter or d != c["plan"]["diameter"] / c["plan"]["length"]:
            raise ValueError("Use the complete 3D airframe run")
        for name, p in c["packs"].items():
            record = read(src / (name + ".json"))
            design = {
                k: record[k]
                for k in ("schema", "id", "name", "paint", "source", "design", "engineering")
            }
            path = out / "inputs" / key
            path.mkdir(exist_ok=True, parents=True)
            study.fields.save(path / (name + ".json"), design)
            base = previous[key]["packs"][name]
            p["previous"] = base["trials"][-1] if base["state"] == "ok" else None
        frames[key] = {
            **c,
            "checks": read(src / "checks.json"),
            "display": volume(out, key, src, f),
        }
    return frames


def lab(root, out, names):
    cases = {}
    for key in GEOMETRIES:
        versions = {}
        for name in names:
            if name.startswith(key + "-"):
                variant = name.split("-")[1]
                src = root / name
                case = read(src / "experiment.json")
                versions[variant] = {
                    **case,
                    "points": points(src / "probes.csv"),
                    "checks": read(src / "checks.json"),
                }
        if not versions:
            continue
        src = root / (key + "-n16")
        f, _, d = study.storage.read(src / "field")
        field_check(f, d)
        cases[key] = {"versions": versions, "display": volume(out, key, src, f)}
    return cases


def sensitivity(root, names):
    variants = {}
    for tag in names:
        if not tag.startswith(AIR_TEST + "-"):
            continue
        c = read(root / tag / "airframe.json")
        variants[tag.split("-")[1]] = {
            **{k: c[k] for k in ("mesh", "settings", "balance", "power", "flow")},
            "checks": read(root / tag / "checks.json"),
            "packs": {k: simple(p) for k, p in c["packs"].items()},
        }
    return variants


def write(root, out, names=RUNS):
    out.mkdir(exist_ok=True, parents=True)
    content = {
        "schema": "aero-hover-wake/1",
        "reference": measure.OBSERVATIONS,
        "primary": TEST,
        "sensitivityCase": AIR_TEST,
        "order": names,
        "timeColumns": ["t", "diskSpeed", "downMax", "outletFraction", "dragFraction"],
        "laboratory": lab(root, out, names),
        "frames": airframes(root, out),
        "sensitivity": sensitivity(root, names),
    }
    data = json.dumps(content, allow_nan=False, ensure_ascii=False, separators=(",", ":")) + "\n"
    (out / "wake.json").write_text(data, encoding="utf-8")
    print("Observations, parameters and summaries:", len(data))
    for item in [*content["laboratory"].values(), *content["frames"].values()]:
        a = item["display"]
        print(a["file"], a["bytes"], f"{a['maxError']:.6g}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("results", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    write(args.results, args.output)
