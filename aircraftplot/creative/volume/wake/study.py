"""End-to-end hover examples, from a disk solution to deformed TET4 fields."""

from __future__ import annotations

import json
from dataclasses import asdict
from math import pi
from pathlib import Path

import numpy as np

from ... import catalog, validate
from ...__main__ import report
from ...rotor import GRAVITY
from ..hybrid import sizing
from . import airframe, fields, response, storage
from .immersed import Immersed
from .measure import CASES, Probe, compare, score
from .solver import solve


def experimental(out, key, grid, settings, *, source=None, callback=None, export=True):
    """Table I dimensions and speed. No reconstruction of an unreported body."""
    case = CASES[key]
    if settings.ramp + settings.mean > settings.time:
        raise ValueError("Complete the ramp before averaging disk flow")
    if case["cant"] != "flat":
        raise ValueError("The plotted uncanted comparison excludes Mavic 3E and Elios 3")
    d = case["diameterM"] / case["diagonalM"]
    if source is None:
        f = solve(grid, d, settings, callback=callback)
    else:
        f, saved, ratio = storage.read(source)
        if saved != settings or ratio != d or f.mesh != grid or f.summary["bodyImpulse"] != 0:
            raise ValueError("Different geometry or solver settings")
    out = Path(out)
    if out.exists():
        raise FileExistsError(out)
    models = [case]
    if key == "offboard1":
        # Only D/l enters the dimensionless problem with fixed eddy viscosity.
        # Cases share a solve. Keep the individual U_H and measured ordinates.
        models.append(CASES["offboard2"])
    samples = []
    records = []
    probe = Probe(f)
    for c in models:
        if c["diameterM"] / c["diagonalM"] != d:
            raise ValueError("Cases cannot share a nondimensional field")
        rows = compare(probe, c)
        samples.extend({"case": c["id"], **r} for r in rows)
        sub = {}
        for quantity in ("profile", "offset", "width", "center"):
            sub[quantity] = {
                model: score(rows, quantity, model, far=quantity in ("width", "center"))
                for model in ("cfd", "jet")
            }
        speed = c["inducedMS"]
        density = c["massKg"] * GRAVITY / (2 * pi * c["diameterM"] ** 2 * speed**2)
        records.append(
            {
                "id": c["id"],
                "equivalentDensity": density,
                "errors": sub,
                "axis3MS": float(probe.speed(0, 0, 3)) * speed if probe.depth >= 3 else None,
            }
        )
    summary = {
        "schema": "aero-wake-experiment/1",
        "mesh": asdict(grid),
        "settings": asdict(settings),
        "diameterRatio": d,
        "run": fields.describe(f),
        "models": records,
    }
    out.mkdir(parents=True)
    fields.table(out / "history.csv", f.history)
    fields.table(out / "probes.csv", samples)
    if export:
        storage.write(out / "field", f, settings, d)
        for model, c in zip(records, models, strict=True):
            fields.volume(
                out / (c["id"] + ".vtk"),
                f,
                length=c["diagonalM"],
                speed=c["inducedMS"],
                rho=model["equivalentDensity"],
            )
    fields.save(out / "experiment.json", summary)
    return summary, f


def structural(path, pair, selected, nodal, kind, *, material=None, audit=None):
    mech = kind != "thermal"
    heat = kind != "mechanical"
    r = response.equilibrium(pair, selected, nodal if mech else None, heat=heat, **(material or {}))
    vtk = path / (kind + ".vtk")
    vtk.write_bytes(r.vtk("solid"))
    values = {
        k: r.stats[k]
        for k in (
            "maxDispMm",
            "maxMisesMPa",
            "misesP99MPa",
            "relative",
            "minJ",
            "fixedNodes",
            "newton",
            "inertialMassKg",
        )
    }
    if r.inputs["law"] == "finiteJ2":
        values.update({k: r.stats[k] for k in ("maxPlasticPct", "dissipatedJ")})
    if audit:
        values["check"] = audit(
            vtk,
            r,
            pair.tetra,
            np.asarray(nodal.values).reshape(-1, 3) if mech else None,
            selected.history.frames[2][1] if heat else None,
            selected.history.summary["parameters"]["initialC"],
        )
    fields.save(vtk.with_suffix(".json"), {"settings": r.inputs, **r.summary(), **values})
    return values


def pack(
    folder,
    key,
    d,
    pair,
    info,
    nodal,
    cell,
    *,
    material=None,
    audit=None,
    detailed=True,
    verify_heat=None,
):
    cfg, selection = airframe.select(pair, key, d, info, cell)
    path = folder / cell
    data = (
        report(key, d)
        if key in catalog()
        else {"schema": "aero-design/1", "id": key, "name": "Custom multirotor", "design": d}
    )
    fields.save(path.with_suffix(".json"), data | {"engineering": cfg})
    data = {**selection.summary, "trials": selection.rows}
    if not detailed:
        return data
    sizing.save(path, pair, selection)
    if selection.state != "ok":
        return data
    if verify_heat:
        data["thermalCheck"] = verify_heat(
            pair.tetra, selection.battery, selection.history.summary, path / "mission"
        )
    data["response"] = {
        name: structural(path, pair, selection, nodal, name, material=material, audit=audit)
        for name in ("mechanical", "thermal", "combined")
    }
    data["trace"] = [
        [v[k] for k in ("seconds", "cellC", "minC", "maxC")] for v in selection.history.trace
    ]
    return data


def aircraft(
    out,
    key,
    d,
    *,
    grid=airframe.FRAME_GRID,
    settings=airframe.FRAME_TIME,
    penalty=60.0,
    resolution=24,
    source=None,
    material=None,
    callback=None,
    audit=None,
    verify_heat=None,
    detailed=True,
):
    """Hold total mass fixed and resize both cell formats for the adjusted load."""
    out = Path(out)
    if out.exists():
        raise FileExistsError(out)
    validate(d)
    chosen = response.material(**material) if material else None
    if d["layout"] != "multi" or d["energy"] != "battery" or d["rotors"] != 4:
        raise ValueError("Choose a battery-powered multirotor with four axes")
    if d["minutes"] < 0.02 or settings.mean + settings.ramp > settings.time:
        raise ValueError("Check hover duration and complete the ramp before averaging")
    if source is None:
        pair, body, solution = airframe.frame(
            d, grid, settings, resolution=resolution, penalty=penalty, callback=callback
        )
    else:
        source = Path(source)
        root = source.parent if source.name == "field" else source
        path = root / ("airframe.json" if source.name == "field" else "info.json")
        saved_case = json.loads(path.read_text(encoding="utf-8"))
        if penalty != saved_case["balance"]["resistance"]:
            raise ValueError("Mismatched airframe resistance in cache")
        solution, saved, diam = storage.read(source)
        pair = airframe.paired.generate(d, resolution, scale=8)
        body = Immersed(grid, airframe.Plan.of(d), pair.tetra, penalty=penalty)
        if (
            saved != settings
            or diam != body.plan.ratio
            or solution.mesh != grid
            or pair.tetra != (root / "loads.tet").read_bytes()
            or body.tetraSHA256 != saved_case["tetraSHA256"]
            or list(body.plan.origin) != saved_case["plan"]["origin"]
            or body.plan.length != saved_case["plan"]["length"]
            or body.plan.coaxial != saved_case["plan"]["coaxial"]
            or not solution.summary["bodyImpulse"]
        ):
            raise ValueError("Airframe field does not match the expected grid and geometry")
    info, down, pull = airframe.setup(d, pair, body, solution)
    nodal = response.forces(pair, down, pull)
    balance = info["balance"]
    meta = {
        "schema": "aero-wake-airframe/1",
        "id": key,
        "design": d,
        "mesh": asdict(grid),
        "settings": asdict(settings),
        "resolution": resolution,
        "nodes": len(down),
        "elements": int.from_bytes(pair.tetra[44:48], "little"),
        **info,
        "flow": fields.describe(solution),
    }
    out.mkdir(parents=True)
    fields.table(out / "history.csv", solution.history)
    storage.write(out / "field", solution, settings, body.plan.ratio)
    (out / "loads.tet").write_bytes(pair.tetra)
    if detailed:
        (out / "loads.stl").write_bytes(pair.grid.stl)
        fields.volume(
            out / "air.vtk",
            solution,
            length=body.plan.length,
            speed=balance["speedMS"],
            origin=body.plan.origin,
            rho=balance["density"],
            body=body,
        )
        np.savetxt(
            out / "loads.csv",
            np.hstack((body.xyz, down, pull)),
            header="x_m,y_m,z_m,bodyX_N,bodyY_N,bodyZ_N,rotorX_N,rotorY_N,rotorZ_N",
            delimiter=",",
            comments="",
        )
        (out / "loads.bin").write_bytes(np.asarray(nodal.values, dtype="<f8").tobytes())
    if chosen:
        meta["material"] = chosen
    meta["packs"] = {
        name: pack(
            out,
            key,
            d,
            pair,
            meta,
            nodal,
            name,
            material=chosen,
            audit=audit,
            detailed=detailed,
            verify_heat=verify_heat,
        )
        for name in ("standard", "compact")
    }
    fields.save(out / "airframe.json", meta)
    return meta, solution, body
