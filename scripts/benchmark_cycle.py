"""Study increment sensitivity of the full WBNPTV static unloading example."""

import argparse
import csv
import json
import math
from hashlib import sha256
from importlib import import_module
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

from .benchmark_crm import PACKAGE, ROOT, write
from .verify_cycle import check_series

volume = import_module(PACKAGE + ".creative.volume")
SOURCE = ROOT / "examples/volume/vertical"
RANGES = (4, 8, 12, 16, 24, 32)


def read(path):
    return json.loads(path.read_bytes())


def table(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def settings(n):
    base = read(SOURCE / "fin85p.json")["volume"]["settings"]
    return volume.settings(
        dict(base, steps=n, law="finiteJ2", cycle="unload", yieldMpa=20, hardeningGpa=1.5)
    )


def collect(folder):
    recorded = read(folder / "equilibrium.json")
    root = folder / "increments"
    cfg = read(root / "conditions.json")
    n = cfg["settings"]["steps"]
    source = read(SOURCE / "fin85p.json")
    result = recorded["volumeResult"]
    s = result["stats"]
    if (
        n not in RANGES
        or cfg["settings"] != settings(n)
        or cfg["settings"] != recorded["volume"]["settings"]
        or any(recorded[k] != source[k] for k in ("geometry", "tetraSha256", "pressure"))
        or cfg["cells"] != 98065
        or cfg["nodes"] != 32104
        or s["solidState"] != "converged"
        or s["transferN"] > 1e-5
        or s["transferNm"] > 1e-5
        or s["loadFactor"] != 0
    ):
        raise ValueError("Use the published WBNPTV pressure and solid with the cycle settings")
    steps = []
    data = table(root / "steps.csv")
    if len(data) != 2 * n:
        raise ValueError("Incomplete load history")
    final = {item["step"]: item for item in result["history"]["solid"]}
    for i, row in enumerate(data, 1):
        r = {k: float(v) for k, v in row.items() if k not in ("file", "sha256")}
        if (
            i != r["step"]
            or r != final[i]
            or r["relative"] > cfg["settings"]["tolerance"]
            or r["loadFactor"] != min(i, 2 * n - i) / n
            or not all(math.isfinite(v) for v in r.values())
            or r["minJ"] <= 0
        ):
            raise ValueError("Inconsistent equilibrium")
        steps.append({"increments": n, **r, "sha256": row["sha256"]})
    if (
        steps[n - 1]["maxDispMm"] != s["atLoadMm"]
        or steps[-1]["maxDispMm"] != s["maxDispMm"]
        or data[-1]["sha256"] != sha256((folder / "solution-solid.vtk").read_bytes()).hexdigest()
    ):
        raise ValueError("Equilibrium and saved solution differ")
    checks = [{"increments": n, **c} for c in check_series(root)]
    last = checks[-1]
    summary = {
        "increments": n,
        "totalSteps": 2 * n,
        "newton": int(s["newton"]),
        "atLoadMm": s["atLoadMm"],
        "residualMm": s["maxDispMm"],
        "atLoadMPa": s["atLoadMPa"],
        "residualMPa": s["maxMisesMPa"],
        "maxPlasticPct": s["maxPlasticPct"],
        "plasticVolumePct": s["plasticVolumePct"],
        "minJ": min(r["minJ"] for r in steps),
        "maxRelative": max(r["relative"] for r in steps),
        "maxStressRelL2": max(r["stressRelL2"] for r in checks),
        "maxForceRelL2": max(r["forceRelL2"] for r in checks),
        "dissipatedJ": s["dissipatedJ"],
        "storedJ": s["strainEnergyJ"],
        "externalWorkJ": last["externalWorkJ"],
        "workGapJ": last["workGapJ"],
        "workGapPct": 100 * last["workGapJ"] / (last["storedJ"] + last["dissipatedJ"]),
    }
    return summary, steps, checks


def study(folders, out):
    if out.exists():
        raise ValueError("Choose a new study directory")
    rows = sorted((collect(f) for f in folders), key=lambda t: t[0]["increments"])
    if tuple(row["increments"] for row, _, _ in rows) != RANGES:
        raise ValueError("Expect one cycle at each step count")
    out.mkdir(parents=True, exist_ok=False)
    write(out / "comparison.csv", [r for r, _, _ in rows])
    write(out / "steps.csv", [r for _, steps, _ in rows for r in steps])
    write(out / "checks.csv", [r for _, _, checks in rows for r in checks])


def package(folders, out):
    """Keep two complete series and the convergence tables for all six."""
    if out.exists():
        raise ValueError("Choose a new file")
    source = ROOT / "examples/volume/cycle"
    rows = table(source / "steps.csv")
    cases = {read(f / "increments/conditions.json")["settings"]["steps"]: f for f in folders}
    if len(cases) != len(folders) or set(cases) != set(RANGES):
        raise ValueError("Need all six computed cycles")
    sums = {}
    out.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out.parent) as temp:
        name = Path(temp) / out.name
        with ZipFile(name, "x", compression=ZIP_DEFLATED, compresslevel=5) as z:

            def add(rel, path, expected=None):
                data = path.read_bytes()
                sums[rel] = sha256(data).hexdigest()
                if expected and sums[rel] != expected:
                    raise ValueError("Modified file " + rel)
                z.writestr(rel, data)

            for f in ("comparison.csv", "steps.csv", "checks.csv", "README.md"):
                add(f, source / f)
            base = read(SOURCE / "fin85p.json")
            add("input/loads.stl", SOURCE / "loads.stl", base["geometry"]["sha256"])
            add("input/loads.tet", SOURCE / "loads.tet", base["tetraSha256"])
            add("input/fin85p.json", SOURCE / "fin85p.json")
            add("input/source.md", SOURCE / "README.md")
            for n, folder in sorted(cases.items()):
                prefix = f"n{n}/"
                for f in ("cuts.csv", "history.csv", "increments/conditions.json"):
                    add(prefix + f, folder / f)
                if n not in (min(RANGES), max(RANGES)):
                    continue
                for f in (
                    "solution-skin.vtk",
                    "increments/steps.csv",
                    "increments/solid.vtk.series",
                ):
                    add(prefix + f, folder / f)
                files = [r for r in rows if int(r["increments"]) == n]
                if len(files) != 2 * n:
                    raise ValueError("Incomplete cycle")
                for i, r in enumerate(files, 1):
                    f = f"increments/solid-{i:03d}.vtk"
                    add(prefix + f, folder / f, r["sha256"])
            z.writestr("SHA256SUMS.txt", "".join(h + "  " + k + "\n" for k, h in sums.items()))
        name.rename(out)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=("study", "package"))
    p.add_argument("destination", type=Path)
    p.add_argument("folders", type=Path, nargs="+")
    a = p.parse_args()
    (study if a.action == "study" else package)(a.folders, a.destination)


if __name__ == "__main__":
    main()
