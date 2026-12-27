"""Independent balance checks for the disk jet and airframe examples."""

from __future__ import annotations

import math

import meshio
import numpy as np

from .verify_tet_balance import equilibrium, gradient
from .verify_wall_heat import stress


def field_check(field, diameter, body=None):
    """Reintegrate continuity, source, power and momentum at the saved states."""
    m = field.mesh
    h = m.h
    q = field.source
    v = m.copies * h**3
    T = 2 * math.pi * diameter**2
    np.testing.assert_allclose(v * q.sum(), T, rtol=1e-13)
    np.testing.assert_allclose(
        (field.velocity[2] * q).sum() * v / T, field.summary["diskSpeed"], rtol=1e-12
    )
    if not m.quarter:
        for coord in np.meshgrid(*m.axes(2), indexing="ij", sparse=True):
            np.testing.assert_allclose((q * coord).sum() * v, 0, atol=1e-12)
    worst = 0.0
    through = 0.0
    for u, w, z in (field.velocity, field.last):
        net = ((u[1:] - u[:-1]) + (w[:, 1:] - w[:, :-1]) + (z[:, :, 1:] - z[:, :, :-1])) * h * h
        worst = max(worst, float(np.max(abs(net))) / h**3)
        through = max(through, float(abs(net.sum()) * m.copies))
        if m.quarter and (np.any(u[0]) or np.any(w[:, 0])):
            raise ValueError("Flow crosses a symmetry plane")
    mean = (field.last[2][:, :, 1:] + field.last[2][:, :, :-1]) * 0.5
    info = field.summary
    impulse = float(
        v * mean.sum() - info["appliedImpulse"] + info["bodyImpulse"] + info["outgoingImpulse"]
    )
    if not (worst < 1e-10 and through < 1e-10 and abs(impulse) < 1e-9):
        raise ValueError("Wake mass or integrated axial momentum does not balance")
    result = {"meanOrEndDiv": worst, "boundaryFlux": through, "impulseError": impulse}
    if body is None:
        return result
    a = m.zeros()
    body.force(field.velocity, a)
    force = body.reactions(field.velocity)
    residual = force.sum(axis=0) + np.array([accel.sum() * v for accel in a])
    torques = np.cross(body.points, force).sum(axis=0)
    loss = float(np.sum(body.interpolate(field.velocity) * force))
    work = loss
    for axis, (vec, accel) in enumerate(zip(field.velocity, a, strict=True)):
        xyz = np.meshgrid(*m.axes(axis), indexing="ij", sparse=True)
        i, j = (axis + 1) % 3, (axis + 2) % 3
        torques[i] += float(v * (xyz[j] * accel).sum())
        torques[j] -= float(v * (xyz[i] * accel).sum())
        work += float(v * (vec * accel).sum())
    np.testing.assert_allclose([*residual, *torques, work], 0.0, atol=1e-11)
    if loss <= 0:
        raise ValueError("Body drag must dissipate energy")
    result.update(
        bodyForce=float(np.linalg.norm(residual)),
        bodyTorque=float(np.linalg.norm(torques)),
        bodyPower=abs(work),
    )
    return result


def structure(path, result, mesh, applied, temperature=None, reference=25.0):
    """Reconstruct nodal force and stress from the exported VTK order."""
    f = meshio.read(path)
    cfg = result.inputs
    point = f.point_data
    ids = f.cells_dict["tetra"]
    n, e = np.frombuffer(mesh, dtype="<u4", count=2, offset=40).astype(int)
    original = np.frombuffer(mesh, dtype="<f8", count=3 * n, offset=56).reshape(-1, 3)
    tetra = np.frombuffer(mesh, dtype="<u4", count=4 * e, offset=56 + 24 * n).reshape(-1, 4)
    lookup = {tuple(pt): i for i, pt in enumerate(original)}
    mapping = np.array([lookup[tuple(pt)] for pt in f.points])
    np.testing.assert_array_equal(np.sort(mapping), np.arange(n))
    np.testing.assert_array_equal(
        sorted(map(tuple, np.sort(mapping[ids], axis=1))),
        sorted(map(tuple, np.sort(tetra, axis=1))),
    )
    forces = applied[mapping] if applied is not None else np.zeros_like(f.points)
    np.testing.assert_array_equal(forces, point["applied_N"])
    x = f.points[ids]
    g = gradient(x[:, 1:] - x[:, :1])
    delta = np.zeros(n)
    if temperature is not None:
        t = temperature[mapping]
        np.testing.assert_array_equal(point["nodal_temperature_C"].ravel(), t)
        delta = t - reference
        flux = -cfg["conductivity"] * np.einsum("eij,ei->ej", g, delta[ids])
        np.testing.assert_allclose(f.cell_data_dict["heat_flux_W_m2"]["tetra"], flux, atol=1e-7)
    report = stress(f, ids, g, delta, cfg)
    report.update(equilibrium(f, None, cfg, reference_c=reference if applied is None else None))
    stats = result.stats
    u = point["displacement_m"]
    np.testing.assert_allclose(np.linalg.norm(u, axis=1).max() * 1000, stats["maxDispMm"])
    sigma = f.cell_data_dict["cauchy_MPa"]["tetra"]
    dev = sigma - sigma.trace(axis1=1, axis2=2)[:, None, None] / 3 * np.eye(3)
    equivalent = np.sqrt(1.5 * np.sum(dev**2, axis=(1, 2)))
    np.testing.assert_allclose(equivalent.max(), stats["maxMisesMPa"], atol=1e-10)
    if not (report["nodalForceL2"] <= 1.1 * cfg["tolerance"] and report["cauchyMPa"] < 1e-7):
        raise ValueError("Wake-driven structural verification failed")
    return report
