"""Vary pack location at fixed gross mass, stiffness, external loads and power."""

import argparse
import csv
import io
import json
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from . import verify_modes, verify_transient
from .benchmark_modes import MOD, PAIRED, ROOT
from .benchmark_prisms import J
from .benchmark_sensitivity import SAMPLES, T, run_one
from .electric_cruise import ID, read, rows
from .package_prisms import archive

SRC = ROOT / "examples/volume/prisms"
SITES = {"uniform": (42, 0), "center": (42, 0), "aft": (65, 0), "pair": (42, 38)}


def encode(obj):
    return (json.dumps(obj, indent=2, allow_nan=False) + "\n").encode("utf-8")


def csv_data(records):
    f = io.StringIO()
    w = csv.DictWriter(f, fieldnames=list(records[0]), lineterminator="\n")
    w.writeheader()
    w.writerows(records)
    return f.getvalue().encode("utf-8")


def overlap(first, second):
    """Mass-weighted MAC, same mesh only. Both vectors use one common metric."""
    a, b = [np.asarray(out.vectors).reshape(4, -1) for out in (first, second)]
    w = np.repeat(first.masses, 3)
    corr = (a * w) @ b.T
    squares = np.outer((a * a) @ w, (b * b) @ w)
    return (corr**2 / squares).tolist()


def sweep(folder, output):
    job_path = folder / "job.zip"
    job = J.Job.read(job_path)
    performance = read(folder / "performance.json")
    selected = performance["selection"]["selected"]
    raw = read(folder / "design.json")
    d = raw["design"]
    source = folder / "power.json"
    power = read(source)
    pack = power["battery"]["pack"]
    wall = SRC / ID / "loads.json"
    if not (
        performance == read(SRC / "electric/performance.json")
        and raw == read(SRC / "electric/measured.json")
        and sha256(wall.read_bytes()).hexdigest() == performance["wallSHA256"]
        and selected["cells"] == pack["cells"]
        and selected["kg"] == pack["kg"]
    ):
        raise ValueError("Expected the published electric wing and pack")
    recs = []
    samples = []
    trials = []
    meshes = {r: PAIRED.generate(d, r) for r in (24, 32, 48)}
    if meshes[32].tetra != job.tetra:
        raise ValueError("Expected the N 32 job")
    with archive(output) as add, TemporaryDirectory() as tmp:
        add("design.json", folder / "design.json")
        add("power.json", source)
        add("job.zip", job_path)
        add("loads.json", wall)
        for n, pair in meshes.items():
            add(f"N{n}/loads.tet", pair.tetra)
            reference = None
            for k, (x, y) in SITES.items():
                print(n, k, flush=True)
                case = MOD.solve(
                    pair.tetra,
                    d["mass"],
                    payload_kg=0 if k == "uniform" else pack["kg"],
                    center=(x / 100, y / 100, 0.5),
                    radius=0.12,
                    symmetric=bool(y),
                )
                detail = case.summary
                check = verify_modes.check(pair.tetra, case)
                check.update(verify_modes.spectrum(pair.tetra, detail))
                if k == "uniform":
                    reference = case
                recs.append(
                    {
                        "site": k,
                        "resolution": n,
                        "summary": detail,
                        "checks": check,
                        "mac": overlap(reference, case),
                    }
                )
                add(f"N{n}/{k}/modes.json", encode(detail))
                add(f"N{n}/{k}/modes.vtk", case.vtk(pair.tetra))
                add(f"N{n}/{k}/checks.json", encode(check))
        for k, (x, y) in SITES.items():
            if k == "uniform":
                continue
            print(k, "thermal", flush=True)
            opts = {"payloadXPct": x, "payloadYPct": y, "payloadLayout": "pair" if y else "single"}
            site = Path(tmp) / k
            report = T.run(job, source, site, wall=wall, leg=performance["leg"], **opts)
            checks = verify_transient.verify(job_path, source, site, recipe=wall)
            for f in site.iterdir():
                add(f"{k}/" + f.name, f)
            add(f"{k}/checks.json", encode(checks))
            cases = [
                dict(site=k, **run_one(meshes[s[0]], raw["id"], power["battery"], s, **opts))
                for s in SAMPLES
            ]
            samples.extend(cases)
            if k == "center":
                baseline = rows(SRC / "electric/samples.csv")[-12:]
                for r in cases:
                    if not any(
                        all(
                            float(b[f]) == r[f]
                            for f in ("resolution", "film", "maxStepS", "contactScale", "peakCellC")
                        )
                        for b in baseline
                    ):
                        raise ValueError("Different sizing sample")
                if report["response"] != performance["response"]:
                    raise ValueError("Different response on the nominal grid")
            trials.append(
                {
                    "site": k,
                    "settings": opts,
                    "cellC": report["peakCellC"],
                    "solidC": report["peakSolidC"],
                    "response": report["response"],
                    "checks": checks,
                    "highC": max(r["peakCellC"] for r in cases),
                }
            )
        report = {
            "schema": "aero-placement/1",
            "kernel": sha256((Path(MOD.__file__).parent / "modes.wasm").read_bytes()).hexdigest(),
            "samples": samples,
            "modal": recs,
            "placement": trials,
        }
        results = encode(report)
        table = csv_data(
            [
                {
                    "site": r["site"],
                    "resolution": r["resolution"],
                    "nodes": r["summary"]["nodes"],
                    "elements": r["summary"]["solidCells"],
                    "grossKg": d["mass"],
                    "payloadKg": r["summary"]["payloadKg"],
                    **{f"hz{i}": v["hz"] for i, v in enumerate(r["summary"]["modes"], 1)},
                    "residual": r["checks"]["residual"],
                    "frequencyError": r["checks"]["frequencyError"],
                    "tetraSHA256": r["summary"]["tetraSHA256"],
                }
                for r in recs
            ]
        )
        thermal = csv_data(samples)
        for name, data in (
            ("placement.json", results),
            ("modes.csv", table),
            ("placement.csv", thermal),
        ):
            add(name, data)
            (SRC / "electric" / name).write_bytes(data)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mission", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    sweep(args.mission, args.output)
