"""Rebuild the placement search, temperature, mechanical balance and pressure work."""

import argparse
import csv
import json
from hashlib import sha256
from importlib import import_module
from pathlib import Path

import meshio
import numpy as np

from . import benchmark_balance as inc
from . import verify_transient as heat
from .benchmark_euler import NAME
from .benchmark_relief import read

pl = import_module(NAME + ".creative.volume.placement")


def compare(a, b, tol=1e-9):
    """Metadata and keys must match. Allow CPU roundoff in measured floats."""
    if isinstance(a, dict):
        if a.keys() != b.keys():
            raise ValueError("Unexpected fields")
        for k in a:
            compare(a[k], b[k], tol)
    elif isinstance(a, list):
        for v, w in zip(a, b, strict=True):
            compare(v, w, tol)
    elif isinstance(a, float):
        np.testing.assert_allclose(a, b, rtol=tol, atol=tol, equal_nan=False)
    elif a != b:
        raise ValueError(f"Different values {a!r} and {b!r}")


def table(path, rows):
    with path.open(encoding="utf-8", newline="") as fp:
        for line, row in zip(csv.DictReader(fp), rows, strict=True):
            if line.keys() != row.keys():
                raise ValueError("Unexpected CSV fields")
            for k, v in row.items():
                if v is None and line[k] == "":
                    continue
                if line[k] != v and (isinstance(v, str) or float(line[k]) != v):
                    raise ValueError("CSV trace mismatch " + k)


def one(folder, index, station, target, config, pair, initial):
    pack = target["battery"]
    leg = target["cruiseIndex"]
    path = folder / f"position-{index:02}"
    saved = read(path / "heat" / "transient.json")
    sol, snap, mech = pl.station_heat(pair, target["id"], pack, leg, config, station)
    compare(sol.summary, saved)
    table(path / "heat/history.csv", sol.trace)
    thermal = heat.verify_history(pair.tetra, pack, saved, path / "heat")
    result = read(path / "lift" / "balance.json")
    t = result["target"]
    expected = inc.matched.inputs(
        lower=config.lower,
        upper=config.upper,
        area=target["areaM2"],
        dynamic_pa=target["dynamicPa"],
        mass_kg=pack["grossKg"],
        tolerance=config.lift_tolerance,
        trials=config.trials,
    )
    expected.update(
        flow=target["flow"],
        structure=mech,
        temperature=snap.describe(),
        youngGpa=config.young_gpa,
        relaxation=1,
        updates=10,
        lengthM=pair.grid.length,
        originM=list(map(float, pair.grid.origin)),
        gridSHA256=sha256(pair.grid.data).hexdigest(),
        tetraSHA256=sha256(pair.tetra).hexdigest(),
    )
    if initial is not None and config.lower < initial < config.upper:
        expected.update(initialAngle=initial)
    compare(expected, t)
    trial_paths = sorted((path / "lift").glob("trial-*/coupling.json"))
    rows = []
    for j, loc in enumerate(trial_paths):
        decision = inc.matched.describe(t, rows)
        audit = read(loc)
        if decision["state"] != "sample" or loc.parent.name != f"trial-{j:02}":
            raise ValueError("Unexpected angle or extra calculation")
        raw = (loc.parent / "final/temperature.f64").read_bytes()
        if raw != snap.binary() or read(loc.parent / "final/temperature.json") != snap.describe():
            raise ValueError("The cruise snapshot changed during coupling")
        if audit["inputs"]["kernelSHA256"] != inc.digest((inc.e.BASE / "roe.wasm").read_bytes()):
            raise ValueError("Changed Euler solver")
        rows.append(inc.matched.record(t, audit, j, decision["next"]))
    if not rows:
        raise ValueError("No completed lift trials")
    compare(inc.matched.describe(t, rows), result)
    table(path / "lift/balance.csv", rows)
    checks = inc.recheck(path, "lift", result, folder / "mesh/body.eg3", folder / "mesh/loads.tet")
    summary = pl.record(index, station, sol, snap, result, pack, target["design"]["speed"], pair)
    selected = trial_paths[summary["selected"]].parent / "final"
    solid = meshio.read(selected / "solid.vtk")
    pd = solid.point_data
    battery_center = np.average(solid.points, axis=0, weights=pd["payload_mass_kg"].ravel())
    np.testing.assert_allclose(
        battery_center,
        [summary[k] for k in ("contactXM", "contactYM", "contactZM")],
        rtol=1e-8,
        atol=1e-8,
    )
    np.testing.assert_allclose(pd["payload_mass_kg"].sum(), pack["pack"]["kg"], rtol=1e-8)
    np.testing.assert_allclose(pd["nodal_mass_kg"].sum(), pack["grossKg"], rtol=1e-8)
    # Independently sum the applied surface forces at the deformed solid nodes.
    # Wall and solid geometry differ by the measured final coupling displacement gap.
    u = pd["displacement_m"]
    pos = solid.points + u
    cg = np.average(pos, axis=0, weights=pd["nodal_mass_kg"].ravel())
    np.testing.assert_allclose(cg[[0, 2]], [summary["cgX"], summary["cgZ"]], atol=1e-7, rtol=1e-8)
    moment = np.cross(pos - cg, pd["applied_N"]).sum(axis=0)[1]
    gap = abs(moment - summary["pitchCgNm"])
    bound = (result["points"][-1]["gapMm"] * 1e-3 + 1.0e-6) * np.linalg.norm(
        pd["applied_N"], axis=1
    ).sum()
    if gap > bound:
        raise ValueError("Moment mismatch exceeds wall gap")
    meta = {**thermal, "momentGap": float(gap), "momentBound": float(bound)}
    return summary, checks, meta


def verify(folder):
    folder = Path(folder)
    report = read(folder / "placement.json")
    target = report["target"]
    cfg = pl.Search(**target["controls"])
    d = target["design"]
    pair = pl.paired.generate(d, cfg.grid)
    compare(pair.report, target["mesh"])
    compare(pair.report, read(folder / "mesh/mesh.json"))
    if any(
        data != (folder / "mesh" / name).read_bytes()
        for name, data in (
            ("loads.stl", pair.grid.stl),
            ("body.eg3", pair.grid.data),
            ("loads.tet", pair.tetra),
        )
    ):
        raise ValueError("Mismatched reference mesh")
    pack = pl.mission.battery(d, pl.study(target["settings"]))
    compare(pack, read(folder / "battery.json"))
    compare(pack, target["battery"])
    flow = pl.environment(d)
    compare(flow, target["flow"])
    q = pl.su2.dynamic_pressure(flow["static_pa"], flow["mach"])
    weight = d["mass"] * pl.matched.GRAVITY
    for name, value in (
        ("dynamicPa", q),
        ("weightN", weight),
        ("targetCL", weight / (q * pair.grid.area)),
        ("lengthM", pair.grid.length),
        ("areaM2", pair.grid.area),
    ):
        compare(value, target[name])
    if report["schema"] != pl.SCHEMA or not report["positions"]:
        raise ValueError("Empty study")
    table(folder / "placement.csv", report["positions"])
    rows = []
    checks = []
    for i, item in enumerate(report["positions"]):
        state, x = pl.advance(cfg, rows)
        if state != "sample":
            raise ValueError("Unexpected additional station")
        seed = rows[-1]["angle"] if rows else None
        summary, tests, thermal = one(folder, i, x, target, cfg, pair, seed)
        compare(summary, item, tol=1e-7)
        rows.append(item)
        checks.append({"index": i, "thermal": thermal, "trials": tests})
    state, _ = pl.advance(cfg, rows)
    if state == "matched" and rows[-1]["marginC"] < 0:
        state = "temperature"
    if (
        state != report["state"]
        or report["next"] is not None
        or state == "sample"
        or report["selected"] != (len(rows) - 1 if state == "matched" else None)
    ):
        raise ValueError("Unverified stopping decision")
    return checks


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path)
    print(json.dumps(verify(p.parse_args().folder), indent=2, allow_nan=False))
