"""Publish fixed-load thermal sweeps and independently verify each solid export.

Use --output to generate a separate set, --vtk to keep the dense solid files.
The final RANS wall is held fixed for all variants of a given study.
"""

import argparse
import csv
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

from .benchmark_prisms import BASE, DATA, V, mission, preview, read, save
from .verify_wall_heat import check

STATS = (
    "inputW",
    "rejectedW",
    "conductionIterations",
    "heatResidual",
    "heatBalance",
    "minC",
    "meanC",
    "maxC",
    "maxDispMm",
    "maxMisesMPa",
    "misesP99MPa",
    "skinMisesMPa",
    "maxPlasticPct",
    "plasticVolumePct",
    "dissipatedJ",
    "minJ",
    "relative",
    "peakAtSupport",
    "maxFreeMisesMPa",
    "inertialMassKg",
    "payloadKg",
    "solidCells",
    "heatedCells",
)
HISTORY = (
    "step",
    "loadFactor",
    "maxDispMm",
    "maxMisesMPa",
    "maxPlasticPct",
    "minJ",
    "relative",
    "dissipatedJ",
)
ROOT = DATA / BASE


def scenarios(source):
    base = {"thermalLoad": "station", "heatKw": 45, "steps": 3}
    bwb = "sa-bwb24"
    for key, ja, en, options in (
        ("center", "胴体中央", "Centre station", {}),
        ("pair", "左右に分ける", "Two wing stations", {"payloadLayout": "pair", "payloadYPct": 48}),
        ("uniform", "体積に比例", "Uniform per volume", {"thermalLoad": "uniform"}),
        ("vent", "熱伝達率を2倍", "Double the film coefficient", {"film": 50}),
        ("skin", "外板膜を追加", "Bonded membrane", {"skinThicknessMm": 1.5}),
        (
            "unload",
            "塑性変形と除荷",
            "Plasticity and unloading",
            {"law": "finiteJ2", "yieldMpa": 0.1, "steps": 4, "cycle": "unload"},
        ),
    ):
        yield bwb, key, ja, en, {**base, **options}
    ev = "sa-evlift24"
    power = source / ev / "power.json"
    if power.exists():
        pack = read(power)["battery"]
        study = read(source / ev / "study.json")
        cruise = mission.structure(pack, study["leg"])
        for key, ja, en, options in (
            ("battery", "巡航時の損失", "Cruise losses", {}),
            (
                "outboard",
                "左右に分ける",
                "Two wing stations",
                {"payloadLayout": "pair", "payloadYPct": 38},
            ),
            ("aft", "後方に移す", "Aft station", {"payloadXPct": 65}),
            ("cool", "熱伝達率を2倍", "Double the film coefficient", {"film": 50}),
            ("poor", "熱伝達率を半減", "Half the film coefficient", {"film": 12.5}),
        ):
            yield ev, key, ja, en, {**cruise, **options}


def run(folder, target, job, body, inputs, *, vtk=None):
    study, key, ja, en, change = job
    settings = V.settings({**inputs, **change})
    result = V.solve(body, settings, budget=384)
    stats = result.stats
    if (
        stats["solidState"] != "converged"
        or stats["heatState"] != "converged"
        or not stats["relative"] <= settings["tolerance"]
        or not stats["minJ"] > 0
    ):
        raise ValueError(f"Unsettled thermal case {key}")
    steps = [
        {k: r[k] for k in HISTORY}
        for r in result.history["solid"]
        if r["relative"] <= settings["tolerance"]
    ]
    with TemporaryDirectory() as tmp:
        files = Path(tmp) if vtk is None else vtk / key
        if vtk is not None:
            files.mkdir(exist_ok=False, parents=True)
            save(files / "settings.json", settings)
        for kind in ("solid", "skin"):
            (files / (kind + ".vtk")).write_bytes(result.vtk(kind))
        verification = check(files / "solid.vtk", files / "skin.vtk", settings)
        sample = preview(files, target, heat_id=key)
    item = {
        "schema": "aero-wall-heat/1",
        "id": key,
        "ja": ja,
        "en": en,
        "run": study,
        "recipeSHA256": sha256((folder / "loads.json").read_bytes()).hexdigest(),
        "fem": change,
        "settings": settings,
        "values": {k: stats[k] for k in STATS},
        "steps": steps,
        "verification": verification,
        "preview": sample,
    }
    save(target / (key + ".json"), item)
    return {
        "case": study,
        "variant": key,
        **{
            k: settings[k]
            for k in (
                "thermalLoad",
                "payloadLayout",
                "payloadXPct",
                "payloadYPct",
                "payloadZPct",
                "payloadRadiusPct",
                "ambientC",
                "conductivity",
                "film",
                "alphaMicro",
                "wallLoad",
                "skinThicknessMm",
                "youngGpa",
                "law",
                "yieldMpa",
                "cycle",
            )
        },
        **item["values"],
        "atFullLoadMm": next(r["maxDispMm"] for r in steps if r["loadFactor"] == 1),
        **{k: verification[k] for k in ("directSolveK", "energyIdentity", "maxFluxWm2")},
    }


def generate(source=ROOT, target=ROOT / "thermal", *, vtk=None):
    target.mkdir(exist_ok=True, parents=True)
    rows = []
    current = None
    for job in scenarios(source):
        if current != job[0]:
            current = job[0]
            folder = source / current
            rec = read(folder / "loads.json")
            body = V.Surface.load(
                folder / "loads.stl",
                area_m2=rec["geometry"]["areaM2"],
                pressure=rec["pressure"],
                expected=rec["geometry"]["sha256"],
                tetra=folder / "loads.tet",
                expected_tetra=rec["tetraSha256"],
            )
            inputs = rec["volume"]["settings"]
        row = run(folder, target, job, body, inputs, vtk=vtk)
        rows.append(row)
        print(
            f"{row['variant']:<10} {row['maxC']:.6f} °C, "
            f"{row['maxDispMm']:.6f} mm, ΔT error {row['directSolveK']:.3g} K"
        )
    with (target / "comparison.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "thermal")
    parser.add_argument("--vtk", type=Path)
    a = parser.parse_args()
    generate(target=a.output, vtk=a.vtk)


if __name__ == "__main__":
    main()
