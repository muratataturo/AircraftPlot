"""Check saved time histories and VTK extrema without the integration code."""

import csv
import json
from hashlib import sha256

import meshio
import numpy as np
from scipy.integrate import solve_ivp

from .verify_modes import geometry, masses, material
from .verify_tet_balance import gradient, inertial, scatter


def columns(path):
    with path.open(encoding="utf-8") as f:
        data = list(csv.DictReader(f))
    return {key: np.array([float(row[key]) for row in data]) for key in data[0]}


def reference(pulse, omega, reference_force, time):
    """Independent adaptive integration of all retained elastic coordinates."""
    end, width = pulse["end_s"], pulse["width_s"]
    alpha = 2 * pulse["damping"] * omega[0]
    n = len(omega)
    q, vel = np.empty((2, len(time), n))
    y = np.zeros(2 * n)
    for start, finish in ((0, width), (width, end)):
        if finish <= start:
            continue

        def eq(t, state):
            k = 0.5 * (1 - np.cos(2 * np.pi * t / width)) if t < width else 0
            a = reference_force * (pulse["height"] * k) - alpha * state[n:] - omega**2 * state[:n]
            return np.concatenate((state[n:], a))

        sol = solve_ivp(
            eq,
            (start, finish),
            y,
            method="DOP853",
            rtol=2e-12,
            dense_output=True,
            atol=np.repeat([1e-21, 1e-17], n),
            max_step=0.5 / omega[-1],
        )
        if not sol.success:
            raise ValueError(sol.message)
        pick = (time >= start) & (time <= finish)
        values = sol.sol(time[pick])
        q[pick] = values[:n].T
        vel[pick] = values[n:].T
        y = sol.y[:, -1]
    return q, vel


def compare(one, two):
    size = max(np.linalg.norm(two), 1e-30)
    return float(np.linalg.norm(one - two) / size)


def check_frame(path, mesh, report, row, force):
    """Recover balanced loads, Cauchy stress and residual in current coordinates."""
    frame = meshio.read(path)
    xyz, ids, grad, vol = geometry(mesh)
    modes = report["modes"]
    mass = masses(xyz, ids, vol, modes)
    elastic = report["direct"]["law"] == "linear"
    lam, mu = material(modes)
    if not (np.array_equal(frame.points, xyz) and np.array_equal(frame.cells_dict["tetra"], ids)):
        raise ValueError("Different grid in peak field")
    data = frame.point_data
    u = data["displacement_m"]
    v = data["velocity_m_per_s"]
    a = data["acceleration_m_per_s2"]
    applied = force + inertial(xyz, force, mass)
    np.testing.assert_allclose(applied * row["load"], data["balanced_load_N"], atol=1e-11)
    sigma = frame.cell_data_dict["cauchy_Pa"]["tetra"]
    h = u[ids].transpose(0, 2, 1) @ grad
    F = np.eye(3) + h
    jac = np.linalg.det(F)
    if elastic:
        expected = mu * (h + h.transpose(0, 2, 1))
        expected[:, range(3), range(3)] += lam * h.trace(axis1=1, axis2=2)[:, None]
    else:
        expected = mu * (F @ F.transpose(0, 2, 1) - np.eye(3))
        expected[:, range(3), range(3)] += lam * np.log(jac[:, None])
        expected /= jac[:, None, None]
        current = xyz + u
        edge = current[ids[:, 1:]] - current[ids[:, :1]]
        grad, vol = gradient(edge), np.linalg.det(edge) / 6
    # Direct evaluation of F and log(det(F)) loses precision close to rest.
    np.testing.assert_allclose(sigma, expected, rtol=2e-8, atol=0.00015)
    eig = np.linalg.eigvalsh(sigma)
    vm = np.sqrt(np.square(eig - np.roll(eig, 1, axis=1)).sum(1) / 2)
    np.testing.assert_allclose(vm, frame.cell_data_dict["von_mises_Pa"]["tetra"].ravel(), atol=1e-8)
    np.testing.assert_allclose(jac, frame.cell_data_dict["J"]["tetra"].ravel(), rtol=1e-13)
    internal = scatter(xyz, ids, grad, sigma, vol)
    np.testing.assert_allclose(internal, data["internal_force_N"], atol=2e-10)
    drift = mass[:, None] * (a + report["alphaPerS"] * v)
    residual = applied * row["load"] - internal - drift
    res = np.linalg.norm(residual + inertial(xyz, residual, mass))
    error = res / (np.linalg.norm(applied) * abs(report["pulse"]["height"]))
    rms = float(np.sqrt(np.average(np.sum(u**2, axis=1), weights=mass)))
    if (
        not error <= 1.01e-8
        or abs(error - row["relativeResidual"]) > 1e-10
        or abs(vm.max() - row["maxVonMisesPa"]) > 1e-6
        or abs(np.linalg.norm(u, axis=1).max() - row["maxM"]) > 1e-13
        or abs(rms - row["rmsM"]) > 1e-13
        or abs(np.sum(mass[:, None] * v * v) * 0.5 - row["kineticJ"]) > 1e-12
    ):
        raise ValueError("The dynamic field does not recover the recorded balance and extrema")
    return float(error)


def verify(folder, mesh, force, result):
    report = json.loads((folder / "response.json").read_bytes())
    for name, digest in report["sha256"].items():
        if (folder / name).parent != folder or sha256(
            (folder / name).read_bytes()
        ).hexdigest() != digest:
            raise ValueError("Inconsistent response file")
    if (
        report["modes"]["tetraSHA256"] != sha256(mesh).hexdigest()
        or (folder / "loads.tet").read_bytes() != mesh
        or report["modes"]["payloadKg"] != result.summary["payloadKg"]
        or report["modes"]["center"] != result.summary["center"]
    ):
        raise ValueError("Check mesh and pack identity")
    history = columns(folder / "direct.csv")
    modes = columns(folder / "modal.csv")
    drive = report["pulse"]
    t = history["timeS"]
    np.testing.assert_allclose(t, np.linspace(0, drive["end_s"], drive["steps"] + 1))
    np.testing.assert_array_equal(t, modes["timeS"])
    np.testing.assert_allclose(
        history["load"],
        drive["height"]
        * 0.5
        * (1 - np.cos(2 * np.pi * t / drive["width_s"]))
        * (t <= drive["width_s"]),
        atol=1e-14,
    )
    freq = np.array([row["hz"] for row in result.summary["modes"]])
    n = len(freq)
    vectors = np.array(result.vectors).reshape(n, -1)
    f = vectors @ force.ravel()
    np.testing.assert_allclose(f, report["generalizedN"], atol=1e-9)
    q, vel = reference(drive, 2 * np.pi * freq, f / result.summary["grossKg"], t)
    qerr = compare(q, np.stack([modes[f"q{j + 1}M"] for j in range(n)], 1))
    verr = compare(vel, np.stack([modes[f"v{j + 1}Mps"] for j in range(n)], 1))
    peaks = report["direct"]["peaks"]
    errors = []
    for name, row in peaks.items():
        if row["step"] != int(np.argmax(history[name])) or any(
            history[key][row["step"]] != v for key, v in row.items()
        ):
            raise ValueError("Wrong sample selected at peak")
        errors.append(check_frame(folder / ("peak-" + name + ".vtk"), mesh, report, row, force))
    if (
        not max(qerr, verr) < 1e-8
        or not history["minJ"].min() > 0
        or not report["direct"]["relativeEnergyError"] < 1e-6
        or not history["relativeResidual"].max() < 1.01e-8
        or not np.all(np.diff(history["dissipatedJ"]) >= 0)
    ):
        raise ValueError("Dynamic reference tolerance exceeded")
    return {"dop853Displacement": qerr, "dop853Velocity": verr, "peakBalance": max(errors)}
