"""Measure pressure and viscous forces on the current grid in the CFD frame."""

import csv
from dataclasses import asdict, dataclass

import numpy as np
from scipy.spatial import cKDTree

from ..rans import solution as sol
from ..rans import stress, vtu
from ..surface import VISCOUS_FSI_SCHEMA, VISCOUS_SCHEMA
from .case import settled
from .mesh import normal


def coefficients(g, c, x, forces):
    return sol.components(x, forces, c.angle, g.area, c.sideslip, origin=g.origin, length=c.chord)


def _triangles(tri):
    rows = np.sort(tri, axis=1)
    return rows[np.lexsort(rows.T)]


def read_wall(path, m, state):
    x = m.xyz[m.wall]
    with (path / "surface.csv").open(encoding="utf-8-sig") as stream:
        keys = [k.strip() for k in next(csv.reader(stream, skipinitialspace=True))]
        data = np.loadtxt(stream, delimiter=",", ndmin=2)
    if (
        keys != ["PointID", *(s.decode() for s in stress.COLUMNS)]
        or data.shape != (len(x), 10)
        or not np.isfinite(data).all()
    ):
        raise ValueError("Expected the complete no-slip SA wall")
    distance, k = cKDTree(data[:, 1:4]).query(x)
    if (
        distance.max() > 1e-9
        or len(np.unique(k)) != len(x)
        or np.any(data[:, 5:8] != 0)
        or not np.allclose(state[m.wall], data[k, 1:], rtol=1e-12, atol=1e-12)
    ):
        raise ValueError("The fluid wall, CSV and restart differ")
    a = vtu.fields(path / "surface.vtu", 5)
    if not np.array_equal(a["Points"], data[:, 1:4].astype("f")) or not np.array_equal(
        _triangles(k[m.local]), _triangles(a["connectivity"].reshape(-1, 3))
    ):
        raise ValueError("The surface VTU does not match the prepared wall")
    return {
        name: a[name][k].astype(float)
        for name in (
            "Pressure_Coefficient",
            "Skin_Friction_Coefficient",
            "Y_Plus",
            "Laminar_Viscosity",
        )
    }


def areas(x, tri):
    """One third of the oriented triangle area per node (median dual)."""
    a = normal(x[tri]) / 6
    n = np.zeros_like(x)
    for ids in tri.T:
        np.add.at(n, ids, a)
    if np.sum(n * x) <= 0 or np.linalg.norm(n, axis=1).min() <= 0:
        raise ValueError("Invalid wall orientation or area")
    return n


@dataclass
class Loads:
    profile: dict
    audit: dict
    result: object
    state: object


def inspect(case, path, chain, *, displaced=False):
    g, m, c = case.grid, case.mesh, case.job.conditions
    report = chain[-1]["result"]
    if not settled(report):
        raise ValueError("Cannot collect an unconverged RANS field")
    state = stress.restart(path / "restart.dat", m.xyz)
    a = read_wall(path, m, state)
    x = m.xyz[m.wall]
    n = areas(x, m.local)
    area = np.linalg.norm(n, axis=1)
    cp = 0.8 * state[m.wall, 7] - 2 / (1.4 * c.mach**2)
    cf, yp = a["Skin_Friction_Coefficient"], a["Y_Plus"]
    if (
        not np.allclose(cp, a["Pressure_Coefficient"], rtol=1e-6, atol=2e-6)
        or cf.shape != x.shape
        or yp.shape != area.shape
        or not np.isfinite(yp).all()
        or not np.isfinite(cf).all()
        or yp.min() < 0
        or np.max(np.abs(np.sum(n * cf, axis=1) / area)) > 2e-7
    ):
        raise ValueError("Invalid wall Cp, friction or y+")
    p, t = -cp[:, None] * n, cf * area[:, None]
    visc, cf_error = stress.recover(
        m.xyz, next(m.prisms()), m.wall, state, n, a["Laminar_Viscosity"], cf
    )
    total = p + t + visc

    def integrate(forces):
        return coefficients(g, c, x, forces)

    ref = np.array([report["full"][name] for name in sol.FULL_COMPONENTS])
    reported, pressure, friction = sol.reported(path, sol.FULL_COMPONENTS)
    diff = integrate(total) - ref
    if not (
        np.allclose(reported, ref, rtol=0, atol=5.1e-7)
        and np.allclose(pressure, integrate(p), rtol=0, atol=5.1e-7)
        and np.allclose(friction, integrate(t + visc), rtol=0, atol=5.1e-7)
        and np.max(np.abs(diff)) <= 2e-8
    ):
        raise ValueError(
            f"Wall integral differs from SU2. Peak discrepancy {np.max(np.abs(diff)):.4g}"
        )

    _, first = np.unique(g.faces, return_index=True)
    order = first.argsort()
    speed = np.linalg.norm(cf, axis=1)
    rows = np.column_stack((first, p, t, speed, yp))[order]
    audit = {
        **case.report,
        **report,
        "schema": "aero-prism-audit/1",
        "halfDomain": False,
        "lastStageIterations": report["iterations"],
        "iterations": sum(stage["result"]["iterations"] for stage in chain),
        "stages": chain,
        "sourceSHA256": chain[-1]["sha256"],
        "configuration": asdict(c),
        "wallLoad": "pressure + tangential shear + normal viscous stress",
        "pressureFull": sol.as_dict(integrate(p)),
        "shearFull": sol.as_dict(integrate(t)),
        "normalViscousFull": sol.as_dict(integrate(visc)),
        "transmittedMinusSolverFull": sol.as_dict(diff),
        "transmittedFull": sol.as_dict(integrate(total)),
        "sideLoads": {
            name: sol.as_dict(integrate(total * ((1 + sign * np.sign(x[:, 1:2])) / 2)))
            for name, sign in (("positiveY", 1), ("negativeY", -1))
        },
        "yPlus": sol.stats(yp),
        "cfMagnitude": sol.stats(speed),
        "maxCfError": cf_error,
        "skinFrictionAreaM2": float(area.sum()),
    }
    profile = {
        "schema": VISCOUS_FSI_SCHEMA if displaced else VISCOUS_SCHEMA,
        "solver": "SU2 RANS",
        "method": "jst-sa",
        "domain": "full",
        "cells": audit["cells"],
        "mach": c.mach,
        "angle": c.angle,
        "sideslip": c.sideslip,
        "reynolds": c.reynolds,
        "dynamicPa": c.scales["dynamicPa"],
        "iterations": audit["iterations"],
        "logRho": audit["logRho"],
        "logNu": audit["logNu"],
        "vectors": rows.ravel().tolist(),
        "normalViscous": visc[order].ravel().tolist(),
        "cp": cp[m.local].ravel().tolist(),
    }
    reference = case.job.grid.xyz[m.wall].astype("f").astype(float)
    if displaced:
        profile["motionM"] = (x - reference)[order].ravel().tolist()
    elif not np.array_equal(x, reference):
        raise ValueError("Moved positions require a displacement field")
    return Loads(profile, audit, path, state)
