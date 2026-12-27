"""Analytical rigid-body, finite-strain and time-dependent reference problems."""

import importlib
import json
import struct
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("scipy")
pytest.importorskip("meshio")
pytest.importorskip("wasmtime")
ROOT = Path(__file__).resolve().parents[1]
LIB = ("iaea" if (ROOT / "iaea").is_dir() else "aircraftplot") + ".creative.volume."
mod = importlib.import_module(LIB + "modes")
direct = importlib.import_module(LIB + "dynamics.direct")
loads = importlib.import_module(LIB + "dynamics.loads")
pulse = importlib.import_module(LIB + "dynamics.pulse")
cli = importlib.import_module(LIB + "dynamics.__main__")
case = ROOT / "examples/volume/prisms/sa-electric32"


@pytest.fixture(scope="module")
def single():
    pos = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], dtype="<f8")
    mesh = (
        struct.pack("<8s32s4I", b"AEROTET1", bytes(32), 4, 1, 4, 1)
        + pos.tobytes()
        + struct.pack("<16I", 0, 1, 2, 3, 1, 2, 3, 0, 3, 2, 0, 1, 3, 0, 2, 1)
    )
    result = mod.solve(mesh, 300, count=6, young_gpa=0.1, tolerance=1.0e-9)
    force = np.zeros((4, 3))
    force[1] = [100000, -50000, 300000]
    return mesh, result, force


@pytest.mark.parametrize("ratio", [0, 1.0e-12, 0.02, 0.5])
def test_exact_ringdown_and_resonance(ratio):
    checker = importlib.import_module("scripts.verify_pulse")
    p = pulse.Pulse(damping=ratio)
    drive = 2 * np.pi / p.width_s
    w = drive * np.array([1, 1 + 1.0e-15, 2, 5])
    force = np.array([1, 2, -3, 0.0])
    t = p.times
    q, v = pulse.response(t, w, force, p)
    independent = checker.reference(vars(p), w, force, t)
    np.testing.assert_allclose(q, independent[0], atol=1e-16, rtol=1e-9)
    np.testing.assert_allclose(v, independent[1], atol=1e-13, rtol=1e-9)
    if ratio == 0:
        assert abs(q[150, 0]) < 1e-20
        assert v[150, 0] == pytest.approx(-p.height * p.width_s / 4, abs=1e-15)


def test_reference_constraints_and_consistent_tangent(single):
    mesh, result, force = single
    body = direct.Body(*single)
    xyz = body.xyz
    balanced = body.load.reshape(-1, 3)
    assert np.linalg.norm(balanced.sum(0)) < 1e-9
    assert np.linalg.norm(np.cross(xyz, balanced).sum(0)) < 1e-9
    v = np.random.default_rng(34).normal(0, 0.01, 12)
    k = body.stiffness()
    assert np.linalg.norm(k @ body.rigid) < 1e-7
    np.testing.assert_allclose(body.evaluate(v, False).force, k @ v, atol=1e-8)
    w = np.random.default_rng(42).normal(size=12)
    u = body.evaluate(v, True)
    derivative = (
        body.evaluate(v + w * 1.0e-7, True).energy - body.evaluate(v - w * 1.0e-7, True).energy
    ) / 2.0e-7
    assert derivative == pytest.approx(w @ u.force, rel=2e-8)
    rot = np.array([[0, 0, 1], [0, 1, 0], [-1, 0, 0]])
    assert np.linalg.norm(body.evaluate((xyz @ rot - xyz).ravel(), True).force) < 1e-7
    with pytest.raises(ValueError, match="Jacobian"):
        body.evaluate(-xyz.ravel(), True)
    with pytest.raises(ValueError, match="excitation"):
        direct.integrate(mesh, result, np.ones_like(force))


def test_complete_basis_newmark_second_order_and_energy(single):
    errors = []
    for n in (96, 192, 384):
        p = pulse.Pulse(steps=n, damping=0.02)
        solution = pulse.modal(*single, p)
        actual = []
        result = direct.integrate(
            *single, p, nonlinear=False, observe=lambda item, dst=actual: dst.append(item.u)
        )
        exact = solution.q @ solution.basis
        errors.append(np.linalg.norm(actual - exact) / np.linalg.norm(exact))
        assert result.summary()["relativeEnergyError"] < 1e-9
        assert result.summary()["maxAxisErrorM"] < 1e-15
        assert result.summary()["maxIterations"] == 1
        assert result.history[-1]["dissipatedJ"] > 0
    assert 3.85 < errors[0] / errors[1] < 4.15
    assert 3.85 < errors[1] / errors[2] < 4.15


def test_nonlinear_force_and_rejected_increment(single):
    p = pulse.Pulse(steps=240, height=1)
    run = direct.integrate(*single, p)
    meta = run.summary()
    assert meta["minJ"] < 0.999
    assert meta["maxIterations"] > 1
    assert meta["relativeResidual"] < 1e-8
    assert meta["relativeEnergyError"] < 2e-5
    with pytest.raises(ValueError, match="failed"):
        direct.integrate(*single, p, max_iterations=1, tolerance=1.0e-12)


def test_wall_recipe_and_patch_integrity(single):
    mesh = (case / "loads.tet").read_bytes()
    data = json.loads((case / "loads.json").read_bytes())
    force = loads.wall_force(mesh, data)
    press = loads.wall_force(mesh, data, component="pressure")
    np.testing.assert_allclose(force.sum(0), [4074.17554, -0.00124581374, 8609.41939], rtol=1e-7)
    assert np.linalg.norm(force - press) > 1
    patch = loads.patch_force(mesh, -1234, axis=1)
    np.testing.assert_allclose(patch.sum(0), [0, -1234, 0])
    with pytest.raises(ValueError, match="matching"):
        loads.wall_force(single[0], data)
    with pytest.raises(ValueError, match="surface nodes"):
        loads.patch_force(single[0], 1, center=(0.5, 0, 0.5), radius=0.01)
    with pytest.raises(ValueError):
        pulse.Pulse(steps=60)
    with pytest.raises(ValueError):
        pulse.modal(mesh, single[1], force)


def test_cli_writes_replayable_vectors_and_rejects_overwrite(tmp_path, single):
    meshio = pytest.importorskip("meshio")
    model = tmp_path / "demo.tet"
    model.write_bytes(single[0])
    target = tmp_path / "trial"
    argv = [
        "--tet",
        str(model),
        "--newtons",
        "500",
        "--patch",
        "1",
        "-1",
        "0",
        "--mass-kg",
        "300",
        "--young-gpa",
        "0.1",
        "--count",
        "6",
        "--direct",
        "neo",
        "--width-ms",
        "3",
        "--end-ms",
        "12",
        "--steps",
        "96",
        str(target),
    ]
    cli.main(argv)
    report = json.loads((target / "response.json").read_bytes())
    assert (target / "direct.csv").read_text().count("\n") == 98
    assert (target / "modal.csv").read_text().count("\n") == 98
    peak = meshio.read(target / "peak-maxM.vtk")
    assert np.linalg.norm(peak.point_data["displacement_m"], axis=1).max() == pytest.approx(
        report["direct"]["peaks"]["maxM"]["maxM"]
    )
    with pytest.raises(SystemExit):
        cli.main(argv)
    bad = tmp_path / "invalid"
    with pytest.raises(SystemExit):
        cli.main([*argv[:-1], str(bad), "--steps", "1"])
    assert not bad.exists()
