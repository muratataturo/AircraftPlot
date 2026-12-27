"""Reassemble the transient problem directly from the job, independently of WebAssembly.

Solve each leg with variable-step BDF. Compare at the *physical* leg boundaries
without interpolating over changes in the boundary conditions.
"""

import argparse
import csv
import json
import struct
from pathlib import Path
from zipfile import ZipFile

import meshio
import numpy as np
from scipy.integrate import BDF, solve_ivp
from scipy.sparse import bmat, coo_matrix, csc_matrix, diags


def assemble(raw, p):
    n, e, t = struct.unpack_from("<3I", raw, 40)
    xyz = np.frombuffer(raw, "<f8", 3 * n, 56).reshape(n, 3)
    tet = np.frombuffer(raw, "<u4", 4 * e, 56 + 24 * n).reshape(e, 4)
    tri = np.frombuffer(raw, "<u4", 3 * t, 56 + 24 * n + 16 * e).reshape(t, 3)
    edge = xyz[tet[:, 1:]] - xyz[tet[:, 0, None]]
    v = np.linalg.det(edge) / 6
    if not v.min() > 0:
        raise ValueError("Invalid tetrahedron")
    # Solve for the four affine nodal shape functions in physical units.
    coords = np.ones((e, 4, 4))
    coords[:, :, 1:] = xyz[tet]
    g = np.linalg.inv(coords)[:, 1:, :]
    local = g.transpose(0, 2, 1) @ g * (v * p["conductivity"])[:, None, None]
    indices = (np.repeat(tet, 4, axis=1).ravel(), np.tile(tet, (1, 4)).ravel())
    core = coo_matrix((local.ravel(), indices), shape=(n, n)).tocsc()
    lump = np.bincount(tet.ravel(), np.repeat(v / 4, 4), minlength=n)
    span = np.ptp(xyz, axis=0)
    weights = np.zeros(n)
    for sign in (-1, 1) if p["paired"] else (1,):
        c = xyz.min(0) + span * [p["x"], 0.5 * (1 + sign * p["y"]), p["z"]]
        r = np.linalg.norm(xyz - c, axis=1) / (p["radius"] * span.max())
        density = lump * np.maximum(0, 1 - r * r) ** 2
        weights += density / density.sum() / (1 + p["paired"])
    a, b, c = xyz[tri].transpose(1, 0, 2)
    boundary = np.linalg.norm(np.cross(b - a, c - a), axis=1) * p["film"] / 6
    air = np.bincount(tri.ravel(), np.repeat(boundary, 3), minlength=n)
    capacity = p["specificHeat"] * (
        (p["grossKg"] - p["packKg"]) * lump / v.sum() + (p["packKg"] - p["cellKg"]) * weights
    )
    mass = np.r_[capacity, p["cellCp"] * p["cellKg"]]
    contact = weights * p["contactW"]
    cross = csc_matrix(-contact[:, None])
    k = bmat(
        [[core + diags(air + contact), cross], [cross.T, csc_matrix([[contact.sum()]])]],
        format="csc",
    )
    np.testing.assert_allclose(k @ np.ones(n + 1), np.r_[air, 0.0], atol=1e-8, rtol=1e-9)
    return xyz, tet, mass, k, air, weights


class TemperatureBDF(BDF):
    """Keep the first backward difference update deterministic across allocators."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # At order one SciPy initializes D[0:2]. The first accepted step
        # forms a higher difference from D[2] before it has a history.
        # This scratch result is replaced before the first order change.
        # Supply zeros only for unused rows, leaving y and h*f untouched.
        work = getattr(self, "D", None)
        if isinstance(work, np.ndarray) and self.order == 1 and self.n_equal_steps == 0:
            work[2:] = 0.0


def reference(system, p, legs, *, method=TemperatureBDF):
    _, _, mass, k, air, _ = system
    x = np.full(len(mass), p["initialC"], float)
    result = [x.copy()]
    op = (-diags(1 / mass) @ k).tocsc()
    for leg in legs:
        source = np.r_[air * leg["ambientC"], leg["lossKw"] * 1000] / mass
        y = solve_ivp(
            lambda t, u, b=source: op @ u + b,
            (0, leg["minutes"] * 60),
            x,
            method=method,
            jac=op,
            rtol=2e-10,
            atol=1e-10,
        )
        if not y.success:
            raise ValueError(y.message)
        if not (
            np.isfinite(y.t).all() and np.isfinite(y.y).all() and y.t[-1] == leg["minutes"] * 60
        ):
            raise ValueError("Incomplete or non-finite reference temperature history")
        x = y.y[:, -1]
        result.append(x.copy())
    return np.array(result)


def compare(solution, system, ref, legs):
    _, _, mass, _, _, weights = system
    p = solution.summary["parameters"]
    np.testing.assert_allclose(solution.contact, weights, atol=1e-12, rtol=1e-9)
    end = solution.summary["legEnds"]
    frames = np.array(
        [np.r_[field, end[i]["cellC"]] for i, (_, field) in enumerate(solution.frames)]
    )
    goals = np.r_[0, np.cumsum([leg["minutes"] * 60 for leg in legs])]
    np.testing.assert_allclose([s["seconds"] for s in end], goals, atol=1e-8)
    np.testing.assert_allclose(frames[:, :-1].min(1), [r["minC"] for r in end], atol=1e-9)
    np.testing.assert_allclose(frames[:, :-1].max(1), [r["maxC"] for r in end], atol=1e-9)
    np.testing.assert_allclose(frames[:, :-1] @ weights, [r["contactC"] for r in end], atol=1e-9)
    stored = (frames - p["initialC"]) * mass
    np.testing.assert_allclose(
        stored.sum(1), [r["generatedJ"] - r["rejectedJ"] for r in end], rtol=1e-8, atol=1e-4
    )
    np.testing.assert_allclose(
        stored[:, -1], [r["generatedJ"] - r["transferredJ"] for r in end], rtol=1e-8, atol=1e-4
    )
    errors = np.abs(frames - ref)
    return {
        "maxStepS": solution.summary["maxStepS"],
        "steps": solution.summary["steps"],
        "cellErrorK": float(errors[:, -1].max()),
        "solidErrorK": float(errors[:, :-1].max()),
        "imbalanceJ": solution.summary["maxImbalanceJ"],
    }


def snapshot(body, skin, cfg, original, values, reference):
    """Match by material coordinates without assuming a particular FEM numbering."""
    from .verify_tet_balance import equilibrium, gradient
    from .verify_wall_heat import stress

    xyz, tet = original
    mapping = {tuple(p): i for i, p in enumerate(xyz)}
    index = np.array([mapping[tuple(p)] for p in body.points])
    np.testing.assert_array_equal(np.sort(index), np.arange(len(xyz)))
    ids = body.cells_dict["tetra"]
    # Orientation and local vertex numbering may differ between readers.
    np.testing.assert_array_equal(
        sorted(map(tuple, np.sort(index[ids], axis=1))), sorted(map(tuple, np.sort(tet, axis=1)))
    )
    expected = np.asarray(values)[index]
    temperature = body.point_data["nodal_temperature_C"].ravel()
    np.testing.assert_array_equal(temperature, expected)
    if skin is not None:
        boundary = np.array([mapping[tuple(p)] for p in skin.points])
        np.testing.assert_array_equal(
            skin.point_data["temperature_C"].ravel(), np.asarray(values)[boundary]
        )
    x = body.points[ids]
    g = gradient(x[:, 1:] - x[:, :1])
    cd = {k: v["tetra"] for k, v in body.cell_data_dict.items()}
    if set(cd) & {"steady_temperature_C", "source_W", "rejected_W"}:
        raise ValueError("A temperature frame has no steady-state heat source")
    np.testing.assert_allclose(cd["temperature_C"].ravel(), expected[ids].mean(1), atol=1e-10)
    flux = -cfg["conductivity"] * np.einsum("eij,ei->ej", g, (expected - reference)[ids])
    np.testing.assert_allclose(cd["heat_flux_W_m2"], flux, atol=1e-7, rtol=1e-9)
    nodal = np.zeros_like(body.points)
    if skin is not None:
        rows = np.argsort(index)[boundary]
        traction = sum(
            skin.point_data["reference_" + k + "_N"]
            for k in ("pressure", "skin_friction", "normal_viscous")
        )
        np.testing.assert_allclose(traction, skin.point_data["applied_N"], atol=1e-8)
        np.add.at(nodal, rows, traction)
    elif cfg["mode"] != "solid" or cfg["gLoad"] != 0 or cfg["support"] != "inertia":
        raise ValueError("Missing wall traction")
    np.testing.assert_allclose(nodal, body.point_data["applied_N"], atol=1e-8, rtol=1e-9)
    errors = {
        "nodeErrorK": float(np.max(np.abs(temperature - expected))),
        "fluxErrorWm2": float(np.max(np.abs(flux - cd["heat_flux_W_m2"]))),
        "wallForceN": float(np.max(np.abs(nodal - body.point_data["applied_N"]))),
    }
    errors.update(stress(body, ids, g, expected - reference, cfg))
    errors.update(equilibrium(body, skin, cfg, reference_c=reference if skin is None else None))
    return errors


def verify_response(folder, system, summary, frames, *, recipe=None):
    from hashlib import sha256

    response = json.loads((folder / "response.json").read_bytes())
    leg = response["leg"]
    cfg = response["settings"]
    p = summary["parameters"]
    stats = response["stats"]
    if not (
        response["schema"] == "aero-cruise-response/1"
        and type(leg) is int
        and 0 <= leg < len(frames) - 1
        and summary["legEnds"][leg + 1]["kind"] == "cruise"
        and response["seconds"] == stats["thermalSeconds"] == summary["legEnds"][leg + 1]["seconds"]
        and response["tetraSHA256"] == summary["job"]["tetraSHA256"]
        and response["referenceC"] == stats["referenceC"] == p["initialC"]
        and cfg["conductivity"] == p["conductivity"]
        and cfg["payloadKg"] == p["packKg"]
        and cfg["inertiaKg"] == p["grossKg"]
        and cfg["support"] == "inertia"
        and cfg["thermalLoad"] == "off"
        and stats["heatState"] == "prescribed"
        and stats["solidState"] == "converged"
        and stats["relative"] <= cfg["tolerance"]
        and stats["minJ"] > 0
    ):
        raise ValueError("Inconsistent response metadata")
    if recipe is not None and response["recipeSHA256"] != sha256(recipe.read_bytes()).hexdigest():
        raise ValueError("Unexpected wall recipe")
    body = meshio.read(folder / "response-solid.vtk")
    wall = meshio.read(folder / "response-skin.vtk")
    _, values = frames[leg + 1]
    lookup = {tuple(r): i for i, r in enumerate(system[0])}
    ids = [lookup[tuple(r)] for r in body.points]
    np.testing.assert_allclose(
        body.point_data["payload_mass_kg"].ravel(), system[-1][ids] * p["packKg"], atol=1e-10
    )
    norm = np.linalg.norm(body.point_data["displacement_m"], axis=1)
    np.testing.assert_allclose(norm.max() * 1000, stats["maxDispMm"], rtol=1e-9)
    peak = body.cell_data_dict["peak_von_Mises_MPa"]["tetra"].max()
    np.testing.assert_allclose(peak, stats["maxMisesMPa"], rtol=1e-9)
    return snapshot(body, wall, cfg, system[:2], values, p["initialC"])


def verify(job, power, folder, *, recipe=None):
    with ZipFile(job) as f:
        raw = f.read("loads.tet")
        meta = json.loads(f.read("job.json"))
    report = json.loads(power.read_bytes())
    summary = json.loads((folder / "transient.json").read_bytes())
    if summary["job"] != meta or report["job"] != meta:
        raise ValueError("Input job mismatch")
    return verify_history(raw, report["battery"], summary, folder, recipe=recipe)


def verify_history(raw, battery, summary, folder, *, recipe=None):
    from types import SimpleNamespace

    p = summary["parameters"]
    legs = battery["legs"]
    system = assemble(raw, p)
    ref = reference(system, p, legs)
    series = json.loads((folder / "solid.vtk.series").read_bytes())["files"]
    frames = []
    with (folder / "history.csv").open(encoding="utf-8", newline="") as f:
        trace = list(csv.DictReader(f))
    if len(trace) != summary["steps"] + 1:
        raise ValueError("Transient history differs")
    for i, (frame, entry) in enumerate(zip(series, summary["legEnds"], strict=True)):
        name = f"solid-{i:03}.vtk"
        if frame["name"] != name or frame["time"] != entry["seconds"]:
            raise ValueError("Bad series entry")
        if any(float(v) != entry[k] for k, v in trace[entry["index"]].items()):
            raise ValueError("Output CSV and segment end differ")
        data = meshio.read(folder / name)
        np.testing.assert_array_equal(data.points, system[0])
        np.testing.assert_array_equal(data.cells_dict["tetra"], system[1])
        np.testing.assert_allclose(data.point_data["contact_share"].ravel(), system[-1], atol=1e-12)
        frames.append((entry["index"], data.point_data["temperature_C"].ravel()))
    errors = compare(
        SimpleNamespace(summary=summary, frames=frames, contact=system[-1]), system, ref, legs
    )
    if (folder / "response.json").exists() or recipe is not None:
        errors["response"] = verify_response(folder, system, summary, frames, recipe=recipe)
    return errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("job", "power", "folder"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--wall", type=Path, help="Expected loads.json for cruise response")
    a = parser.parse_args()
    print(json.dumps(verify(a.job, a.power, a.folder, recipe=a.wall), indent=2, allow_nan=False))
