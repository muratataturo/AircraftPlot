"""Recompute the public Euler 3D matrix and verify conservative wall transfers."""

import argparse
import csv
import json
from importlib import import_module
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NAME = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
v = import_module(NAME + ".creative.volume")
e = import_module(v.__name__ + ".euler")
INPUT = ROOT / "examples/volume"
STUDIES = {
    "body35": ("body", "su2", 0.35, 6, 3),
    "crm85": ("crm", "crm", 0.85, 2.5, 0),
    "bwb35": ("bwb", "custom", 0.35, 5, 0),
    "fin85": ("fin", "vertical", 0.85, 2.5, 0),
    "crm35": ("crm", "crm", 0.35, 2.5, 0),
    "fin85p": ("fin", "vertical", 0.85, 2.5, 3),
    "fin85n": ("fin", "vertical", 0.85, 2.5, -3),
}


def run(case, method, output):
    key, folder, mach, alpha, beta = STUDIES[case]
    base = INPUT / folder
    grid = e.Grid.read(INPUT / "euler" / (key + ".eg3"))
    if grid.stl != (base / "loads.stl").read_bytes():
        raise ValueError("Published flow grid does not match the solid")
    solution = e.solve(grid, mach=mach, angle=alpha, sideslip=beta, method=method)
    s = solution.stats
    entry = {"case": case, "method": method, "mach": mach, "angle": alpha, "sideslip": beta, **s}
    entry["maxDispMm"] = None
    entry["maxMisesMPa"] = None
    if s["settled"]:
        p = solution.pressure()
        body = v.Surface.load(
            grid.stl,
            area_m2=grid.area,
            expected=e.sha256(grid.stl).hexdigest(),
            pressure=p,
            tetra=base / "loads.tet",
        )
        settings = {
            "mode": "coupled",
            "pressureGrid": "tet4",
            "pressurePa": p["dynamicPa"],
            "angle": alpha,
            "sideslip": beta,
            "steps": 1,
            "law": "neo",
        }
        r = v.solve(body, settings, budget=384)
        if (
            r.stats["solidState"] != "converged"
            or abs(r.stats["meanLift"] - s["cl"]) > 2e-5
            or abs(r.stats["meanDrag"] - s["cd"]) > 2e-5
        ):
            raise ValueError("Wall loads and FEM differ")
        entry.update(maxDispMm=r.stats["maxDispMm"], maxMisesMPa=r.stats["maxMisesMPa"])
    if output:
        solution.write(output / (case + "-" + method), tetra=base / "loads.tet")
    return entry


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("csv", type=Path)
    p.add_argument("--output", type=Path, help="New directory for full fields and input checks")
    p.add_argument("--cases", nargs="+", choices=STUDIES, default=list(STUDIES))
    p.add_argument("--methods", nargs="+", choices=e.METHODS, default=e.METHODS)
    a = p.parse_args()
    if a.output:
        a.output.mkdir(parents=True, exist_ok=False)
    with a.csv.open("x", newline="", encoding="utf-8") as f:
        w = None
        for method in a.methods:
            for case in a.cases:
                r = run(case, method, a.output)
                if w is None:
                    w = csv.DictWriter(f, fieldnames=list(r), lineterminator="\n")
                    w.writeheader()
                w.writerow(r)
                f.flush()
                print(
                    case,
                    method,
                    r["iteration"],
                    r["settled"],
                    round(r["cl"], 7),
                    round(r["cd"], 7),
                    r["maxDispMm"],
                    flush=True,
                )
    print(json.dumps({"kernelSHA256": e.sha256((e.BASE / "roe.wasm").read_bytes()).hexdigest()}))


if __name__ == "__main__":
    main()
