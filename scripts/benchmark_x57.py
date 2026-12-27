"""Compare the tabulated X-57 mission with fixed and re-sized cell arrangements.

Use the listed segment powers without renormalizing the schedule. All cases
use the same terminal power, gross mass, ambient and start temperature.
"""

import argparse
import importlib
import math
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from .benchmark_prisms import DATA, PACKAGE, V, mission, save
from .benchmark_transient import table
from .verify_transient import assemble, compare, reference

API = importlib.import_module(PACKAGE + ".creative")
ENG = importlib.import_module(API.__name__ + ".engineering")
X = importlib.import_module(ENG.__name__ + ".x57")
T = importlib.import_module(V.__name__ + ".hybrid.transient")
paired = importlib.import_module(V.__name__ + ".paired")
DEST = DATA.parent / "engineering" / "x57"


def enumeration(settings, legs):
    """Independent exhaustive search, without binary search or pack_trial."""
    c = settings
    s, p = np.meshgrid(
        np.arange(1, math.floor(c["highBusV"] / c["fullV"]) + 1),
        np.arange(1, c["maxParallel"] + 1),
        indexing="ij",
    )
    count = s * p
    kg = count * c["cellGrams"] * (1 + c["overheadPct"] / 100) / 1000
    liters = count * c["cellMl"] * (1 + c["overheadPct"] / 100) / 1000
    feasible = (kg <= c["budgetKg"]) & (liters <= c["budgetL"])
    resistance = c["cellMohm"] / 1000
    volts = c["cellV"]
    ua = c["cellUA"]
    capacity = c["cellGrams"] * c["cellCp"] / 1000
    temp = np.full_like(s, c["initialC"], dtype=float)
    peak = temp.copy()
    ah = np.zeros_like(temp)
    loss = np.zeros_like(temp)
    for entry in legs:
        dt = entry["minutes"] * 60
        ambient = entry["ambientC"]
        w = entry["powerKw"] * 1000 / count
        delta = (volts / 2) ** 2 - resistance * w
        feasible &= delta >= 0
        loaded = volts / 2 + np.sqrt(np.maximum(delta, 0))
        current = w / loaded
        watts = current**2 * resistance
        loss += watts * count * dt / 3.6e6
        eq = ambient + watts / ua
        temp = eq + (temp - eq) * math.exp(-dt * ua / capacity)
        peak = np.maximum(peak, temp)
        ah += current * dt / 3600
        feasible &= (s * loaded >= c["lowBusV"] - 1e-10) & (current <= c["cellAmps"] + 1e-10)
    soc = 100 * (1 - ah / c["cellAh"])
    feasible &= (peak <= c["maxCellC"] + 1e-9) & (soc >= c["reservePct"] - 1e-9)
    if not feasible.any():
        raise ValueError("No feasible topology")
    objective = kg if c["objective"] == "mass" else loss
    winner = np.unravel_index(np.where(feasible, objective, np.inf).argmin(), s.shape)
    return (
        int(feasible.sum()),
        int(s[winner]),
        int(p[winner]),
        float(soc[winner]),
        float(loss[winner]),
    )


def build(dest):
    d = API.design("x57")
    pair = paired.generate(d, 24, scale=8)
    models = []
    history = []
    electrical = []
    summary = []
    segments = []
    for name, reserve, goal in [
        ("reference", 0, "mass"),
        ("soc05", 5, "mass"),
        ("soc10", 10, "mass"),
        ("soc15", 15, "mass"),
        ("soc20", 20, "mass"),
        ("loss20", 20, "loss"),
    ]:
        config = X.scenario(reserve, objective=goal)
        fixed = name == "reference"
        analysis = ENG.run(d, config, modules=["mission", "battery"])
        duty = analysis["mission"]
        if fixed:
            for i, (key, sec, w) in enumerate(X.LOAD):
                leg = duty["legs"][i]
                segments.append(
                    {
                        "segment": key,
                        "seconds": sec,
                        "referenceWPerCell": w,
                        "terminalKw": leg["powerKw"],
                        "energyKwh": leg["powerKw"] * sec / 3600,
                    }
                )
            estimate = {"energyKwh": 46.2, "peakKw": 145}
            data = {
                "source": X.SOURCE,
                "article": X.PAPER,
                "supplement": X.SUPPLEMENT,
                "reported": estimate,
                "fromSegments": {k: duty[k] for k in ("minutes", "energyKwh", "peakKw")},
                "series": X.SERIES,
                "parallel": X.PARALLEL,
                "packs": X.PACKS,
                "nodes": pair.report["solidNodes"],
                "elements": pair.report["solidCells"],
                "volumeDifferencePct": pair.report["volumeDifferencePct"],
                "tetraSHA256": pair.report["tetraSHA256"],
            }
        else:
            expected = enumeration(analysis["settings"], duty["legs"])
            search = analysis["battery"]
            got = search["best"]
            np.testing.assert_allclose(
                [search["feasible"], got["series"], got["parallel"], got["endSoc"], got["lossKwh"]],
                expected,
                rtol=1e-10,
                atol=1e-9,
            )
        battery = mission.battery(
            d, config, arrangement=(X.SERIES, X.PARALLEL * X.PACKS) if fixed else None
        )
        pack = battery["pack"]
        solution = T.on_pair(pair, "x57", battery)
        params = solution.summary["parameters"]
        system = assemble(pair.tetra, params)
        ref = reference(system, params, battery["legs"])
        checks = compare(solution, system, ref, battery["legs"])
        energy = pack["nominalKwh"] * (1 - pack["endSoc"] / 100) - pack["lossKwh"]
        if not (
            math.isclose(energy, duty["energyKwh"], abs_tol=1e-9)
            and checks["cellErrorK"] < 0.001
            and checks["solidErrorK"] < 0.02
        ):
            raise ValueError("Mission energy or temperature check failed")
        row = {
            "id": name,
            "selection": "fixed" if fixed else goal,
            "reservePct": reserve,
            **{
                k: pack[k]
                for k in (
                    "series",
                    "parallel",
                    "cells",
                    "nominalKwh",
                    "kg",
                    "lossKwh",
                    "peakC",
                    "minBusV",
                    "endSoc",
                )
            },
            "peakCellC": solution.summary["peakCellC"],
            "peakTimeS": solution.summary["peakTimeS"],
            "lastCellC": solution.trace[-1]["cellC"],
            "feasible": 0 if fixed else battery["feasible"],
            **checks,
        }
        summary.append(row)
        models.append({"id": name, "study": config, "pack": pack, "result": row})
        for p in solution.trace:
            history.append({"id": name, **p})
        for i, leg in enumerate(battery["legs"]):
            electrical.append(
                {
                    "id": name,
                    "segment": X.LOAD[i][0],
                    "lossKw": leg["lossKw"],
                    "endCellC": leg["cellEndC"],
                    "segmentEnd3dC": solution.summary["legEnds"][i + 1]["cellC"],
                }
            )
        print(name, row["series"], row["parallel"], row["endSoc"], row["peakCellC"], flush=True)
    dest.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=dest) as tmp:
        path = Path(tmp)
        table(path / "segments.csv", segments)
        table(path / "comparison.csv", summary)
        table(path / "losses.csv", electrical)
        table(path / "history.csv", history)
        save(path / "study.json", X.scenario())
        save(
            path / "report.json",
            {
                "schema": "aero-x57-sfp/1",
                **data,
                "scenarios": models,
                "files": {
                    p.name: sha256(p.read_bytes()).hexdigest() for p in sorted(path.iterdir())
                },
            },
        )
        for p in path.iterdir():
            p.replace(dest / p.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dest", type=Path, default=DEST)
    build(parser.parse_args().dest)
