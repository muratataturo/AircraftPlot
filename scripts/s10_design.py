"""Independent S10 pressure scans at 7° for each TE spar and two damping ratios.

Share only equilibria and aerodynamic kernels at identical pressures. Each
damping setting has its own schedule of refinement points and branch checks.
"""

import argparse
import csv
import gzip
import json
from dataclasses import asdict, replace
from hashlib import sha256
from io import StringIO
from pathlib import Path
from zipfile import ZipFile

import numpy as np

from .benchmark_s10 import GAUGES, ROOT, folder, structure
from .package_s10 import encode, write
from .s10_crossings import PATH, brief, check_poles, confirm, solver

DAMPING = {"roots": 0.0, "damped": 0.01}
TOLERANCE = 5.0


def nominal(mm):
    return solver.Setup("TE", 7.0, spar_mm=float(mm))


def scan(evaluate, key):
    """Return just the stations used by this search, no estimates in gaps."""

    def point(q):
        r = evaluate(q)
        return {"qPa": r["qPa"], "roots": r[key]}

    data = solver.bracket(point, PATH, TOLERANCE)
    data["pressures"] = [r["qPa"] for r in data.pop("samples")]
    return {**data, "damping": DAMPING[key]}


def compute(path, mm):
    trace = solver.Trace(nominal(mm), path)
    rows = {}

    def sample(q):
        if q not in rows:
            dest = path / ("q-" + float(q).hex() + ".json")
            if dest.exists():
                result = json.loads(dest.read_bytes())
                confirm(result, trace)
            else:
                result = trace(q, paired=True)
                tmp = dest.with_suffix(".tmp")
                tmp.write_bytes(encode(result))
                tmp.replace(dest)
            if result["qPa"] != q:
                raise ValueError("Wrong station")
            for kind in DAMPING:
                check_poles(result[kind])
            rows[q] = result
            print(
                mm,
                round(q, 4),
                "Pa",
                [solver.maximum({"roots": result[k]}) for k in DAMPING],
                flush=True,
            )
        return rows[q]

    scans = {k: scan(sample, k) for k in DAMPING}
    report = {
        "schema": "s10-double-scan/1",
        "settings": asdict(trace.setup),
        "schedulePa": PATH,
        "search": scans,
        "samples": [rows[q] for q in sorted(rows)],
    }
    dest = path / "scans.json"
    if dest.exists() and json.loads(dest.read_bytes()) != report:
        raise ValueError("Choose a new folder for a different calculation")
    if not dest.exists():
        tmp = dest.with_suffix(".tmp")
        tmp.write_bytes(encode(report))
        tmp.replace(dest)
    for k, s in scans.items():
        print("scan", mm, k, s["status"], s.get("loPa"), s.get("hiPa"), flush=True)


def read(path, mm):
    summary = json.loads((path / "scans.json").read_bytes())
    if not (
        summary["schema"] == "s10-double-scan/1"
        and summary["settings"] == asdict(nominal(mm))
        and summary["schedulePa"] == PATH
    ):
        raise ValueError("Mismatched 7 degree case")
    scans = summary["search"]
    rows = {r["qPa"]: r for r in summary["samples"]}
    if {k: scan(rows.__getitem__, k) for k in DAMPING} != scans:
        raise ValueError("Different 7 degree bracket")
    union = sorted({q for v in scans.values() for q in v["pressures"]})
    if union != [r["qPa"] for r in summary["samples"]]:
        raise ValueError("Missing or repeated pressure")
    return summary


def verify(path, mm):
    data = read(path, mm)
    trace = solver.Trace(nominal(mm), path)
    for row in data["samples"]:
        confirm(row, trace)
        q = row["qPa"]
        for key, search in data["search"].items():
            check_poles(row[key])
            ends = (
                (search["loPa"], search["hiPa"])
                if search["status"] == "bracketed"
                else (search["pressures"][-1],)
            )
            if q not in ends:
                continue
            # A separate analysis at the chosen damping, with no kernel sharing.
            cfg = replace(trace.setup, damping=search["damping"])
            fresh = solver.analyze(trace.system, cfg, q, trace.state(q)[1], mass=trace.mass)
            check_poles(fresh["roots"])
            np.testing.assert_allclose(row["structuralHz"], fresh["structuralHz"], rtol=2e-5)
            for a, b in zip(row[key], fresh["roots"], strict=True):
                if a is None or b is None:
                    if a != b:
                        raise ValueError("Missing pole in independent calculation")
                    continue
                np.testing.assert_allclose(
                    [a["growthPerS"], a["hz"]], [b["growthPerS"], b["hz"]], rtol=2e-5, atol=2e-5
                )
                if solver.shape_factor(a["shape"], b["shape"]) < 0.9999:
                    raise ValueError("Inconsistent mode identity")
    print("verified", mm, len(data["samples"]), flush=True)


def compact(data):
    """Keep both sets of poles on the union of refinement stations for comparison."""
    return {
        "sparMm": data["settings"]["spar_mm"],
        "search": data["search"],
        "samples": [
            {
                "qPa": s["qPa"],
                "speedMps": s["speedMps"],
                "tipRatio": s["final"]["tipRatio"],
                "cl": s["final"]["cl"],
                **{key: brief(s[key]) for key in DAMPING},
            }
            for s in data["samples"]
        ],
    }


def scan_table(gauges):
    out = StringIO()
    csvout = csv.writer(out, lineterminator="\n")
    csvout.writerow(
        [
            "spar_mm",
            "damping_ratio",
            "status",
            "bracket_lower_Pa",
            "bracket_upper_Pa",
            "q_Pa",
            "in_own_search",
            "speed_mps",
            "tip_ratio",
            "CL",
            "branch",
            "frequency_Hz",
            "growth_per_s",
            "residual",
        ]
    )
    for g in gauges:
        for key, scan_data in g["search"].items():
            for r in g["samples"]:
                for i, p in enumerate(r[key]):
                    csvout.writerow(
                        [
                            g["sparMm"],
                            scan_data["damping"],
                            scan_data["status"],
                            scan_data.get("loPa"),
                            scan_data.get("hiPa"),
                            r["qPa"],
                            int(r["qPa"] in scan_data["pressures"]),
                            r["speedMps"],
                            r["tipRatio"],
                            r["cl"],
                            i + 1,
                            *([p["hz"], p["growth"], p["residual"]] if p else [None] * 3),
                        ]
                    )
    return out.getvalue().encode("ascii")


def package(work, out):
    out.mkdir(parents=True, exist_ok=True)
    states = [read(folder(work, mm), mm) for mm in sorted(GAUGES)]
    gauges = [compact(data) for data in states]
    table = scan_table(gauges)
    content = {
        "schema": "s10-pressure-design/1",
        "configuration": "TE",
        "angle": 7.0,
        "density": 1.225,
        "gauges": gauges,
        "tableSHA256": sha256(table).hexdigest(),
    }
    (out / "pressure.csv").write_bytes(table)
    (out / "pressure.json.gz").write_bytes(gzip.compress(encode(content), compresslevel=9, mtime=0))
    with ZipFile(work / "s10-pressure.zip", "x") as bundle:
        write(bundle, "DATA.txt", (structure.DATA / "DATA.txt").read_bytes())
        write(bundle, "pressure.csv", table)
        write(bundle, "pressure.json", encode(content))
        for item in states:
            path = folder(work, item["settings"]["spar_mm"])
            names = ["setup.json", "scans.json"] + [
                "q-" + float(s["qPa"]).hex() + ".npz" for s in item["samples"]
            ]
            for name in names:
                write(bundle, path.name + "/" + name, (path / name).read_bytes())
    print("packaged", len(gauges), sum(len(g["samples"]) for g in gauges), flush=True)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("work", type=Path)
    p.add_argument("--gauges", nargs="+", choices=GAUGES, type=float, default=GAUGES)
    p.add_argument("--phase", choices=["solve", "check", "package"], default="solve")
    p.add_argument("--out", type=Path, default=ROOT / "examples/s10")
    a = p.parse_args()
    if a.phase == "package":
        package(a.work, a.out)
        return
    for mm in a.gauges:
        path = folder(a.work, mm)
        if a.phase == "check":
            verify(path, mm)
        elif not (path / "scans.json").exists():
            compute(path, mm)
        else:
            read(path, mm)
            print("complete", mm, flush=True)


if __name__ == "__main__":
    main()
