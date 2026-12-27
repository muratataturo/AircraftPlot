"""Recheck thermal stresses at the actual times of the sampled peaks.

Use an independent sparse assembly and variable-step BDF for temperature,
then run the same nonlinear equilibrium solve on both temperature fields.
Use the standard library to read the resulting table in thermal_path_web.
"""

import argparse
import math
from hashlib import sha256
from pathlib import Path

import meshio
import numpy as np
from scipy.integrate import solve_ivp
from scipy.sparse import diags

from .benchmark_expansion import SRC, X, parse, read, table
from .sizing_web import key_check
from .verify_transient import TemperatureBDF, assemble

START = (0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1.0, 2.0, 3.0, 4.0)
FIELDS = ("cellC", "minC", "maxC", "maxMisesMPa", "misesP99MPa", "maxDispMm")


def integration(system, params, legs, ends, samples, *, method=TemperatureBDF):
    """Exact output times on each leg, with independent adaptive internal steps."""
    _, _, mass, k, air, _ = system
    x = np.full(len(mass), params["initialC"], float)
    op = (-diags(1 / mass) @ k).tocsc()
    if len(ends) != len(legs) + 1 or ends[0]["seconds"] != 0 or ends[0]["index"] != 0:
        raise ValueError("Wrong time history")
    if 0 in samples:
        yield 0, -1, 0.0, x
    for i, leg in enumerate(legs):
        duration = 60 * leg["minutes"]
        lo, hi = ends[i]["index"], ends[i + 1]["index"]
        if hi <= lo or not math.isclose(
            duration, ends[i + 1]["seconds"] - ends[i]["seconds"], abs_tol=1.0e-7
        ):
            raise ValueError("Segment duration changed")
        labels = {duration * ((step - lo) / (hi - lo)): step for step in samples if lo < step <= hi}
        # Extra samples between time 0 and the first saved field expose short
        # transients. They are not paired with a different SDIRK reporting time.
        if not i:
            for t in START:
                if t < duration / (hi - lo) - 1e-8:
                    labels[t] = -1
        requested = sorted(set(labels) | {duration})
        source = np.r_[air * leg["ambientC"], leg["lossKw"] * 1000] / mass
        y = solve_ivp(
            lambda t, u, b=source: op @ u + b,
            (0.0, duration),
            x,
            method=method,
            jac=op,
            t_eval=requested,
            rtol=2e-10,
            atol=1e-10,
        )
        if not (y.success and np.array_equal(y.t, requested) and np.isfinite(y.y).all()):
            raise ValueError("Incomplete temperature reference")
        for t, field in zip(y.t, y.y.T, strict=True):
            if t in labels:
                yield labels[t], i, float(t) + ends[i]["seconds"], field
        x = y.y[:, -1].copy()


def compare(source, peaks, key, *, method=TemperatureBDF):
    folder = source / key
    fields = peaks / key
    history = (fields / "history.csv").read_bytes()
    trace = parse(history)
    digest = sha256(history).hexdigest()
    grid = (folder / "loads.tet").read_bytes()
    summary = read(folder / "mission/transient.json")
    battery = read(folder / "battery.json")
    meta = summary["job"]
    params = summary["parameters"]
    if summary.get("startupSubsteps", 1) != 1:
        raise ValueError("Peak study requires the original equally spaced samples within each leg")
    if summary["design"] != key or summary["steps"] != len(trace) - 1:
        raise ValueError("Thermal trace mismatch")
    body = X.Surface.load(
        (folder / "loads.stl").read_bytes(),
        mass_kg=params["grossKg"],
        tetra=grid,
        expected=meta["stlSHA256"],
        expected_tetra=meta["tetraSHA256"],
    )
    system = assemble(grid, params)
    xyz, tet = system[:2]
    v = np.linalg.det(xyz[tet[:, 1:]] - xyz[tet[:, :1]])
    weights = np.bincount(tet.ravel(), np.repeat(v, 4)) / (4 * v.sum())
    peak_steps = read(fields / "peaks.json")
    samples = {1} | set(peak_steps.values())
    records = []
    for step, leg, seconds, data in integration(
        system, params, battery["legs"], summary["legEnds"], samples, method=method
    ):
        temp = data[:-1]
        row = {
            "seconds": seconds,
            "leg": leg,
            "minC": float(temp.min()),
            "maxC": float(temp.max()),
            "meanC": float(temp @ weights),
            "cellC": float(data[-1]),
        }
        result, _ = X._response(body, meta, params, row, temp, 70, 23, 1)
        stats = {**row, **result.stats}
        baseline = trace[step] if step >= 0 else None
        difference = None
        if baseline:
            if not (
                leg == int(baseline["leg"])
                and math.isclose(seconds, float(baseline["seconds"]), abs_tol=1e-7)
            ):
                raise ValueError("Cannot pair different physical times")
            if step in peak_steps.values():
                saved = meshio.read(fields / f"step-{step:05d}-heat.vtk")
                np.testing.assert_array_equal(saved.points, xyz)
                original = saved.point_data["temperature_C"].ravel()
                difference = float(np.max(np.abs(temp - original)))
        records.append(
            {
                "id": key,
                "step": step,
                "seconds": seconds,
                "leg": leg,
                "nodeInfK": difference,
                **{k: float(baseline[k]) if baseline else None for k in FIELDS},
                **{"bdf_" + k: float(stats[k]) for k in FIELDS},
                "bdf_relative": float(result.stats["relative"]),
                "sha256": digest,
            }
        )
    if samples != {r["step"] for r in records if r["step"] >= 0}:
        raise ValueError("Omitted a peak")
    return records


def run(source, peaks, dest, *, ids=None, publish=False):
    if ids and publish:
        raise ValueError("Publication requires the full study")
    keys = ids or [r["id"] for r in parse((peaks / "peaks.csv").read_bytes())]
    results = []
    for key in keys:
        rows = compare(source, peaks, key_check(key))
        results.extend(rows)
        error = max(abs(r["maxMisesMPa"] - r["bdf_maxMisesMPa"]) for r in rows if r["step"] >= 0)
        print(key, len(rows), f"peak and startup Δ {error:.6g} MPa", flush=True)
    table(dest, results)
    if publish:
        if (peaks / "peaks.csv").read_bytes() != (SRC / "peaks.csv").read_bytes():
            raise ValueError("Baseline peaks changed")
        table(SRC / "peak-checks.csv", results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for label in ("source", "peaks", "dest"):
        parser.add_argument(label, type=Path)
    parser.add_argument("--ids", nargs="+")
    parser.add_argument("--publish", action="store_true")
    run(**vars(parser.parse_args()))
