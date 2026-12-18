"""Solve and independently check moving-wall, bonded-skin airframe cases.

Use a new writable work folder outside the checkout. The released tables and
ZIP are derived from completed solutions only. No external solver is invoked.
"""

import argparse
from hashlib import sha256
from importlib import import_module
from pathlib import Path
from zipfile import ZipFile

from .benchmark_euler import INPUT, NAME, ROOT, STUDIES, e, v
from .benchmark_relief import STUDIES as POSITIONS
from .benchmark_relief import read, save, table
from .volume_web import add

GRIDS = {
    "box": (1.2, 0.35, 101325),
    "bwb": (2, 0.35, 101325),
    "evlift": (0.5, 0.25, 101325),
    "solar": (0.02, 0.2, 10000),
    "freya": (0.5, 0.25, 101325),
    "oa-a320": (1.5, 0.35, 101325),
}
# All fitted wall grids are copied from the corresponding public examples.
FITTED = {
    "body-one": ("body35", 6000, 0.4, 100, 25, 20),
    "bwb-pair": ("bwb35", 379783.484, 2, 12000, 30, 25),
    "crm-pair": ("crm85", 233000, 2, 10000, 38, 24),
}
FIN = {
    "pair": "both",
    "uniform": "uniform",
    "held": "held",
    "body": "fuselage",
    "left": "left",
    "right": "right",
}
CASES = [
    "body-one",
    "fin85p-pair",
    *("auto-" + x for x in GRIDS),
    "bwb-pair",
    "crm-pair",
    *("fin85p-" + k for k in FIN if k != "pair"),
]


def inputs(key):
    if key not in CASES:
        raise ValueError("Unknown study")
    if key.startswith("auto-"):
        code = key[5:]
        d = import_module(NAME + ".creative").design(code)
        skin, mach, static = GRIDS[code]
        return {
            "body": "design",
            "creative": code,
            "grid": 32,
            "flow": {"mach": mach, "static_pa": static, "angle": 5, "sideslip": 0},
            "structure": {
                "support": "inertia",
                "skinThicknessMm": skin,
                "inertiaKg": d["mass"],
                "payloadKg": round(d["mass"] * 0.05, 6),
                "payloadLayout": "pair",
                "payloadXPct": 50,
                "payloadYPct": 27,
                "payloadRadiusPct": 25,
            },
        }
    if key.startswith("fin85p-"):
        name = "fin85p"
        placement = POSITIONS[FIN[key[7:]]]
        structure = {
            "steps": 2,
            "support": "inertia",
            "skinThicknessMm": 2,
            "inertiaKg": 233000,
            "payloadRadiusPct": 8,
            **placement,
        }
    else:
        name, nominal, h, payload, y, r = FITTED[key]
        structure = {
            "support": "inertia",
            "skinThicknessMm": h,
            "inertiaKg": nominal,
            "payloadKg": payload,
            "payloadYPct": y,
            "payloadRadiusPct": r,
            "payloadLayout": "pair",
        }
    body, _, mach, alpha, beta = STUDIES[name]
    return {
        "body": body,
        "creative": "bwb",
        "flow": {"mach": mach, "angle": alpha, "sideslip": beta, "static_pa": 101325},
        "structure": structure,
    }


def geometry(work, key, generate=False):
    setup = inputs(key)
    if setup["body"] == "design":
        folder = work / ("mesh-" + key)
        if generate:
            paired = import_module(v.__name__ + ".paired")
            model = import_module(NAME + ".creative").design(setup["creative"])
            paired.generate(model, setup["grid"]).write(folder)
        return folder / "body.eg3", folder / "loads.tet"
    folder = STUDIES[FITTED[key][0] if key in FITTED else "fin85p"][1]
    return INPUT / "euler" / (setup["body"] + ".eg3"), INPUT / folder / "loads.tet"


def solve(work, key):
    eq = import_module(v.__name__ + ".equilibrium")
    work.mkdir(parents=True, exist_ok=True)
    if (work / key).exists():
        raise ValueError("Choose an unused study directory")
    grid, tet = geometry(work, key, True)
    spec = inputs(key)
    result = eq.run(
        grid,
        tet,
        output=work / key,
        structure=spec["structure"],
        **spec["flow"],
        progress=lambda r: print(
            key, r["iteration"], r["cl"], r["maxDispMm"], r["gapMm"], flush=True
        ),
    )
    if not result["settled"]:
        raise ValueError("Outer updates did not converge: " + key)
    return result


def collect(work, key):
    import meshio
    import numpy as np

    from .verify_equilibrium import check

    src = work / key
    out = src / "final"
    grid, tet = geometry(work, key)
    spec = inputs(key)
    audit = read(src / "coupling.json")
    settings = read(out / "settings.json")
    stats = read(out / "stats.json")
    load = read(out / "loads.json")
    steps = audit["steps"]
    first, end = steps[0], steps[-1]
    s = spec["structure"]
    flow = spec["flow"]
    if (
        read(out / "report.json")["inputs"]["method"] != "mirror"
        or audit["inputs"]["staticPa"] != flow["static_pa"]
        or any(audit["inputs"][k] != flow[k] for k in ("mach", "angle", "sideslip"))
        or audit["inputs"]["kernelSHA256"] != sha256((e.BASE / "roe.wasm").read_bytes()).hexdigest()
        or not (s.items() <= audit["structure"].items() <= settings.items())
        or not (s.items() <= load["volume"]["settings"].items() <= settings.items())
        or audit["youngGpa"] != 70
        or settings["youngGpa"] != 70
        or (out / "loads.tet").read_bytes() != tet.read_bytes()
        or stats["solidState"] != "converged"
        or stats["relative"] > 1e-6
        or stats["minJ"] <= 0
        or any(
            r["iteration"] != i
            or r["minFluidJ"] < 0.2
            or r["forceError"] > 1e-9
            or r["settled"] != (i == len(steps) - 1)
            for i, r in enumerate(steps)
        )
    ):
        raise ValueError("Unexpected setup or incomplete run: " + key)
    if s["support"] == "inertia" and (
        stats["fixedNodes"] != 0
        or abs(stats["inertialMassKg"] - s["inertiaKg"]) > 1e-5
        or any(max(r["balanceN"], r["balanceNm"]) > 1e-4 for r in steps)
    ):
        raise ValueError("Unexpected free-body balance: " + key)
    checked = check(src, grid)
    fields = meshio.read(out / "solid.vtk")
    u = fields.point_data["displacement_m"]
    y = fields.points[:, 1]
    peak = float(np.max(np.linalg.norm(u, axis=1))) * 1000
    np.testing.assert_allclose(peak, end["maxDispMm"], rtol=1e-9)
    tips = {
        k: float(np.mean(u[sign * y >= 0.99 * (sign * y).max(), 2])) * 1000
        for k, sign in (("leftZmm", -1), ("rightZmm", 1))
    }
    info = read(out / "report.json")["stats"]
    result = {
        "case": key,
        "body": spec["body"],
        "creative": spec["creative"],
        "resolution": spec.get("grid", 0),
        "cells": info["cells"],
        "solidCells": int(stats["solidCells"]),
        "mach": flow["mach"],
        "angle": flow["angle"],
        "sideslip": flow["sideslip"],
        "staticPa": flow["static_pa"],
        "updates": end["iteration"],
        "clInitial": first["cl"],
        "cl": end["cl"],
        "cd": end["cd"],
        "initialDispMm": first["maxDispMm"],
        "maxDispMm": peak,
        "initialMisesMPa": first["maxMisesMPa"],
        "maxMisesMPa": end["maxMisesMPa"],
        **tips,
        "skinMisesMPa": end["skinMisesMPa"],
        "skinMassKg": end["skinMassKg"],
        "gapMm": end["gapMm"],
        "relativeL2": end["relativeL2"],
        "minJ": end["minJ"],
        "minFluidJ": end["minFluidJ"],
        "fixedNodes": int(stats["fixedNodes"]),
        "support": s["support"],
        "massKg": stats["inertialMassKg"],
        "payloadKg": stats["payloadKg"],
        "gridSHA256": audit["inputs"]["gridSHA256"],
        "finalSHA256": end["gridSHA256"],
    }
    print(key, peak, checked["forceRelL2"], flush=True)
    return result, steps, checked


def study(work, destination):
    rows = []
    checks = []
    updates = []
    for key in CASES:
        row, states, checked = collect(work, key)
        checks.append({"case": key, **checked})
        rows.append(row)
        updates.extend({"case": key, **step} for step in states)
    destination.mkdir(parents=True, exist_ok=False)
    table(destination / "comparison.csv", rows)
    table(destination / "checks.csv", checks)
    table(destination / "steps.csv", updates)
    save(destination / "recipes.json", {key: inputs(key) for key in CASES})


def package(work, output):
    import tempfile

    public = INPUT / "equilibrium"
    with tempfile.TemporaryDirectory() as tmp:
        dest = Path(tmp) / "tables"
        study(work, dest)
        for f in dest.iterdir():
            if f.read_bytes() != (public / f.name).read_bytes():
                raise ValueError("Table changed: " + f.name)
    with ZipFile(output, "x") as z:
        manifest = []

        def include(label, path):
            data = path.read_bytes()
            add(z, label, data)
            manifest.append(f"{sha256(data).hexdigest()}  {label}\n")

        for name in ("LICENSE", "VOLUME.md"):
            include(name, ROOT / name)
        for name in ("README.md", "comparison.csv", "checks.csv", "steps.csv", "recipes.json"):
            include(name, public / name)
        for key in CASES:
            grid, _ = geometry(work, key)
            include(key + "/body.eg3", grid)
            for name in (
                "coupling.csv",
                "coupling.json",
                "final/flow.vtk",
                "final/history.csv",
                "final/loads.json",
                "final/loads.tet",
                "final/loads.stl",
                "final/report.json",
                "final/skin.vtk",
                "final/solid.vtk",
                "final/xyz.npy",
                "final/settings.json",
                "final/stats.json",
            ):
                include(key + "/" + name, work / key / name)
        add(z, "SHA256SUMS.txt", "".join(manifest).encode())


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sp = p.add_subparsers(dest="action", required=True)
    for action in ("solve", "study", "package"):
        command = sp.add_parser(action)
        command.add_argument("work", type=Path)
        if action == "solve":
            command.add_argument("cases", choices=[*CASES, "all"], nargs="+")
        else:
            command.add_argument("out", type=Path)
    a = p.parse_args()
    if a.action == "solve":
        for key in CASES if a.cases == ["all"] else a.cases:
            solve(a.work, key)
    elif a.action == "study":
        study(a.work, a.out)
    else:
        package(a.work, a.out)


if __name__ == "__main__":
    main()
