"""Reproduce and verify the S10 flutter comparisons and reference motion.

Run after scripts.s10_recordings. The nominal-angle searches use no observed
pressures or frequencies. The separate LE calculation uses the mean flow in
the oscillation record, purely for a local linear mode-shape comparison.
"""

import argparse
import csv
import gzip
import json
import shutil
from hashlib import sha256
from importlib import import_module
from io import StringIO
from pathlib import Path
from zipfile import ZipFile

import numpy as np

from .benchmark_s10 import ROOT, S, structure
from .package_s10 import encode, write
from .s10_recordings import mac

solver = import_module(S + "boundary")
files = import_module(S + "files")
PATH = [400, 800, 1200, 1700, 2200, 2700, 3200, 3700, 4200, 4700, 5000]
CONFIGS = ["TE0", "LE0", "LE10", "TE7", "LE7", "TE5", "LE5", "TE3", "LE3", "TE1", "LE1"]


def solve(folder, config):
    path = folder / config
    if (path / "trace.json").exists():
        raise FileExistsError("Complete trace present. Use a separate folder to rerun.")
    setup = solver.Setup(config[:2], float(config[2:]))
    trace = solver.Trace(setup, path, True)
    result = solver.run(trace, PATH, 5.0)
    solver.save(result, path)
    print(config, result["status"], result.get("loPa"), result.get("hiPa"), flush=True)


def correlate(reference, result):
    """Complex vertical amplitudes, with and without repeated samples."""
    perm = np.array(reference["markerIndex"], int)
    wave = np.array(reference["zRealMm"]) + 1j * np.array(reference["zImagMm"])
    repeats = np.array(reference["repeatedEdges"])
    valid = repeats < reference["frameCount"] - 1
    clean = repeats == 0

    def scores(p):
        if p is None:
            return None
        marker = p["shape"]
        xyz = (np.asarray(marker["real"]) + 1j * np.asarray(marker["imag"]))[perm]
        motion = xyz[:, 2]
        return {
            "mac": float(mac(motion[valid], wave[valid])),
            "cleanMac": float(mac(motion[clean], wave[clean])),
            "hz": p["hz"],
            "growthPerS": p["growthPerS"],
        }

    return [scores(x) for x in result["roots"]]


def projected(reference, result):
    """One complex least-squares scale per mode for a shape-only plot."""
    select = np.asarray(reference["markerIndex"])
    keep = np.asarray(reference["repeatedEdges"]) < reference["frameCount"] - 1
    signal = np.array(reference["zRealMm"]) + 1j * np.array(reference["zImagMm"])
    signal /= np.max(abs(signal[keep]))

    def values(w):
        return [
            [float(x.real), float(x.imag)] if ok else None for x, ok in zip(w, keep, strict=True)
        ]

    def align(r):
        if r is None:
            return None
        shape = r["shape"]
        mode = (np.asarray(shape["real"]) + 1j * np.asarray(shape["imag"]))[select, 2]
        scale = np.vdot(mode[keep], signal[keep]) / np.vdot(mode[keep], mode[keep])
        return values(scale * mode)

    return {"measured": values(signal), "modes": [align(r) for r in result["roots"]]}


def comparison(folder, recording):
    clip = recording["clip"]
    matched = clip["synchronized"]
    alpha = matched["alphaDeg"]
    velocity = clip["meanSpeedMps"]
    q = matched["qPa"]
    setup = solver.Setup("LE", float(alpha), density=float(2.0 * q / velocity**2))
    trace = solver.Trace(setup, folder / "clip", True)
    result = trace(q, extended=True)
    result["scores"] = correlate(clip, result)
    metadata = {"assumedDensity": not bool(matched), "model": result}
    (folder / "clip/compare.json").write_bytes(encode(metadata))
    return metadata


def check_poles(roots):
    if len(roots) != 3:
        raise ValueError("Missing poles")
    for r in roots:
        if r is None:
            continue
        x = np.asarray(r["shape"]["real"]) + 1j * np.asarray(r["shape"]["imag"])
        if not (
            r["directResidual"] < 1e-5
            and r["pkResidual"] < 1e-7
            and r["hz"] > 0.0
            and x.shape == (32, 3)
            and np.isfinite(x).all()
            and abs(np.linalg.norm(x, axis=1).max() - 1) < 1e-10
            and abs(sum(r["modalParticipation"]) - 1) < 1e-7
        ):
            raise ValueError("Invalid p-k solution")


def confirm(sample, trace, extended=False):
    """Check both nonlinear equilibria and repeat the eigenproblem at key stations."""
    q = sample["qPa"]
    record, solution = trace.state(q)
    if any(sample[k] != v for k, v in record.items()):
        raise ValueError("Different static solution")
    if np.asarray(sample["centersM"]).shape != (32, 3) or not (
        sample["massError"] < 0.001
        and sample["orthogonality"] < 1e-7
        and sample["eigenError"] < 1e-4
    ):
        raise ValueError("Invalid modal data")
    check_poles(sample["roots"])
    if extended:
        fresh = solver.analyze(trace.system, trace.setup, q, solution, mass=trace.mass)
        check_poles(fresh["roots"])
        np.testing.assert_allclose(sample["structuralHz"], fresh["structuralHz"], rtol=2e-5)
        for a, b in zip(sample["roots"], fresh["roots"], strict=True):
            if (a is None) != (b is None):
                raise ValueError("Tracking status changed")
            if a is None:
                continue
            np.testing.assert_allclose(
                [a["growthPerS"], a["hz"]], [b["growthPerS"], b["hz"]], rtol=2e-5, atol=2e-5
            )
            if solver.shape_factor(a["shape"], b["shape"]) < 0.9999:
                raise ValueError("Mode correlation changed")


def verify(path):
    summary = json.loads((path / "trace.json").read_bytes())
    setup = solver.Setup(path.name[:2], float(path.name[2:]))
    if (
        summary["schedulePa"] != PATH
        or summary["tolerancePa"] != 5.0
        or setup != solver.Setup(**summary["setup"])
    ):
        raise ValueError("Mismatch in nominal settings")
    trace = solver.Trace(setup, path)
    rows = {v["qPa"]: v for v in summary["samples"]}
    check = solver.bracket(rows.__getitem__, PATH, 5.0)
    if any(summary[k] != v for k, v in check.items()):
        raise ValueError("Invalid bracket")
    for q, sample in rows.items():
        confirm(sample, trace, q in [summary.get("loPa"), summary.get("hiPa")])
    if summary["status"] == "bracketed":
        h = summary["sensitivity"]
        confirm(h, trace)
        if h["qPa"] != summary["hiPa"]:
            raise ValueError("Wrong perturbation pressure")
        for key in ["long", "fewer", "lowerGrid", "damped"]:
            check_poles(h[key])
    print("verified", path.name, len(rows), flush=True)


def file_spec(path):
    raw = path.read_bytes()
    return {"file": path.name, "bytes": len(raw), "sha256": sha256(raw).hexdigest()}


def brief(roots, keep=False):
    return [
        None
        if p is None
        else {
            "hz": p["hz"],
            "growth": p["growthPerS"],
            "residual": p["directResidual"],
            **({"shape": p["shape"]} if keep else {}),
        }
        for p in roots
    ]


def condense(d):
    keys = ["status", "loPa", "hiPa", "modeLo", "modeHi", "agreement", "tolerancePa"]
    out = {k: d[k] for k in keys if k in d}
    out["samples"] = [
        {
            "qPa": r["qPa"],
            "speedMps": r["speedMps"],
            "tipRatio": r["final"]["tipRatio"],
            "cl": r["final"]["cl"],
            "roots": brief(r["roots"]),
        }
        for r in d["samples"]
    ]
    if d["status"] == "bracketed":
        s = d["sensitivity"]
        out["centersM"] = s["centersM"]
        out["checks"] = {
            key: brief(s[key], key == "roots")
            for key in ("roots", "long", "fewer", "lowerGrid", "damped")
        }
    return out


def paired(records, folder):
    paired = []
    for r in records["flutter"]:
        name = r["side"] + str(r["angle"])
        trace = json.loads((folder / name / "trace.json").read_bytes())
        item = condense(trace)
        row = {"test": r, "simulation": item}
        if trace["status"] == "bracketed":
            mid = 0.5 * (item["loPa"] + item["hiPa"])
            row["deltaPa"] = mid - r["qPa"]
            row["differencePct"] = 100.0 * (mid / r["qPa"] - 1)
        paired.append(row)
    return paired


def summary(rows):
    output = StringIO()
    writer = csv.writer(output, lineterminator="\n")
    writer.writerow(
        [
            "run",
            "mass",
            "angle_deg",
            "camera_s",
            "gyro_s",
            "strain_s",
            "reference_s",
            "camera_q_Pa",
            "gyro_q_Pa",
            "strain_q_Pa",
            "median_time_q_Pa",
            "published_relative_q",
            "annotated_relative_q",
            "camera_peak_hz",
            "strain_peak_hz",
            "status",
            "lower_Pa",
            "upper_Pa",
            "difference_pct",
            "upper_mode",
            "upper_hz",
            "sigma_per_s",
            "sigma_long_wake",
            "sigma_12_modes",
            "sigma_96_panels",
            "sigma_one_pct_damping",
        ]
    )
    for entry in rows:
        r, d = entry["test"], entry["simulation"]

        def sigma(key, simulation=d):
            poles = simulation.get("checks", {}).get(key)
            return max(v["growth"] for v in poles) if poles and all(poles) else None

        freq = d["checks"]["roots"][d["modeHi"] - 1]["hz"] if "checks" in d else None
        writer.writerow(
            [
                r["run"],
                r["side"],
                r["angle"],
                *[t[0] for t in r["timesS"]],
                r["referenceS"],
                *[x["qPa"] for x in r["bySensor"]],
                r["qPa"],
                r["publishedRelativeQ"],
                r["annotatedRelativeQ"],
                (r["camera"] or {}).get("peakHz"),
                (r["strain"] or {}).get("peakHz"),
                d["status"],
                d.get("loPa"),
                d.get("hiPa"),
                entry.get("differencePct"),
                d.get("modeHi"),
                freq,
                *[sigma(k) for k in ("roots", "long", "fewer", "lowerGrid", "damped")],
            ]
        )
    return output.getvalue().encode("ascii")


def package(folder, inputs, target):
    records = json.loads((inputs / "records.json").read_bytes())
    matches = paired(records, folder)
    if len(matches) != 11:
        raise ValueError("Expected eleven comparisons")
    target.mkdir(parents=True, exist_ok=True)
    clip = records["clip"]
    comparison = json.loads((folder / "clip/compare.json").read_bytes())
    example = comparison["model"]
    check_poles(example["roots"])
    trace = solver.Trace(solver.Setup(**example["setup"]), folder / "clip")
    confirm(example, trace, True)
    if example["scores"] != correlate(clip, example):
        raise ValueError("Different marker comparison")
    clip.update(
        scores=example["scores"],
        shapes=projected(clip, example),
        baseState=example["final"],
        assumedDensity=comparison["assumedDensity"],
    )
    table = summary(matches)
    spec = file_spec(inputs / "motion.bin")
    csv = (inputs / "motion.csv").read_bytes()
    if spec != clip["field"] or sha256(csv).hexdigest() != clip["csvSHA256"]:
        raise ValueError("Motion digest mismatch")
    data = {
        "schema": "s10-motion/1",
        "clip": clip,
        "flutter": matches,
        "csvSHA256": sha256(table).hexdigest(),
        "credit": files.ATTRIBUTION,
    }
    (target / "motion.json.gz").write_bytes(gzip.compress(encode(data), compresslevel=9, mtime=0))
    (target / "crossings.csv").write_bytes(table)
    shutil.copyfile(inputs / "motion.bin", target / "motion.bin")
    (target / "motion.csv.gz").write_bytes(gzip.compress(csv, compresslevel=9, mtime=0))
    with ZipFile(folder / "s10-dynamics.zip", "x") as z:
        write(z, "DATA.txt", (structure.DATA / "DATA.txt").read_bytes())
        write(z, "MOTION.txt", (target / "MOTION.txt").read_bytes())
        write(z, "crossings.csv", table)
        write(z, "motion.csv", csv)
        write(z, "records.json", (inputs / "records.json").read_bytes())
        for key in ["clip", *CONFIGS]:
            path = folder / key
            if key == "clip":
                names = ["setup.json", "compare.json"]
                pressures = [example["qPa"]]
            else:
                names = ["setup.json", "trace.json", "trace.csv"]
                pressures = [
                    r["qPa"] for r in json.loads((path / "trace.json").read_bytes())["samples"]
                ]
            for name in names + [("q-" + float(v).hex() + ".npz") for v in pressures]:
                write(z, key + "/" + name, (path / name).read_bytes())


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path)
    p.add_argument("--phase", choices=["solve", "check", "compare", "package"], default="solve")
    p.add_argument("--cases", nargs="+", default=CONFIGS, choices=CONFIGS)
    p.add_argument("--inputs", type=Path, help="Output of scripts.s10_recordings")
    p.add_argument("--out", type=Path, default=ROOT / "examples/s10")
    a = p.parse_args()
    if a.phase in ("package", "compare") and not a.inputs:
        p.error("--inputs is required")
    if a.phase == "package":
        package(a.folder, a.inputs, a.out)
    elif a.phase == "compare":
        comparison(a.folder, json.loads((a.inputs / "records.json").read_bytes()))
    else:
        for key in a.cases:
            if a.phase == "solve":
                solve(a.folder, key)
            else:
                verify(a.folder / key)


if __name__ == "__main__":
    main()
