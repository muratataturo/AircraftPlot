"""Analytic oscillators, consistent mass and direct checks of the published example."""

import gzip
import json
from importlib import import_module
from pathlib import Path
from types import SimpleNamespace

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("scipy")
pytest.importorskip("pyfe3d")
ROOT = Path(__file__).resolve().parents[1]
LIB = ("iaea" if (ROOT / "iaea").exists() else "aircraftplot") + ".creative.volume.flutter."
aero = import_module(LIB + "aero")
mass = import_module(LIB + "mass")
direct = import_module(LIB + "direct")
roots = import_module(LIB + "roots")
files = import_module(LIB + "files")
source = import_module(LIB + "source")
study = import_module(LIB + "study")
DATA = ROOT / "examples/volume/flutter"


def oscillator():
    # s² + (0.12 - q / 100) s + 9 - q / 5 = 0.
    k = np.linspace(0, 1, 6)
    return roots.System([3], k, (0.2 + 0.1j * k)[:, None, None], 10, damping=0.02)


def test_neutral_and_divergence():
    s = oscillator()
    [(q, pole)] = s.neutral(50, increment=0.01)
    assert q == pytest.approx(12)
    assert pole.s.imag == pytest.approx(np.sqrt(9 - 12 / 5))
    assert pole.relative < 1e-12
    assert s.divergence(50) == pytest.approx([45])
    assert not s.divergence(43)
    assert not s.neutral(11)
    sweep = np.linspace(0.1, 21, 80)
    path = s.track(0, s.still(0), sweep)
    assert len(path) == len(sweep)
    for p, r in zip(sweep, path, strict=True):
        assert r.s.real == pytest.approx((p / 100 - 0.12) / 2)
        assert abs(r.s) ** 2 == pytest.approx(9 - p / 5)
        assert r.relative < 1e-10
    assert s.match(45, pole) is None
    assert s.match(q, pole, 12j) is None
    with pytest.raises(ValueError):
        s.matrix(s.upper * 1.1, q)


def test_reject_missing_or_static_tables():
    for k in ([], [0, 1, 1, 2], [0, 1, 2, np.inf], [1, 2, 3, 4]):
        with pytest.raises(ValueError):
            roots.System([3], k, np.ones((len(k), 1, 1)), 10)
    s = roots.System([3], [0, 1, 2, 3], np.ones((4, 1, 1)), 10)
    assert not s.neutral(10, increment=0.02)
    with pytest.raises(ValueError):
        s.neutral(10, increment=0)


def test_mass_of_flat_shell_and_offset_beam():
    vertices = np.array([[[0.0, 0, 0], [3, 0, 0], [3, 2, 0], [0, 2, 0]]])
    for points, target in [(vertices, 60.0), (vertices[:, :3], 30.0)]:
        blocks, kg = mass.panels(points, np.array([0.1]), np.array([100.0]))
        assert kg[0] == pytest.approx(target)
        section = blocks[0].sum(axis=(0, 1))
        np.testing.assert_allclose(section[:3, :3], target * np.eye(3))
        np.testing.assert_allclose(section[3:, 3:], np.diag([1.0, 1.0, 0.0]) * target * 0.1**2 / 12)
        # Integral of x^2 for a rigid rotation about the global y-axis.
        v = np.zeros((points.shape[1], 6))
        v[:, 2] = -points[0, :, 0]
        v[:, 4] = 1
        ratio = 3 if points.shape[1] == 4 else 4.5
        assert np.einsum("ia,ijab,jb", v, blocks[0], v) == pytest.approx(
            target * (ratio + 0.1**2 / 12)
        )
    nodes = vertices[:, :2]
    offsets = np.array([[[0.0, 0, 0.4], [0, 0, 0.4]]])
    blocks, kg = mass.beams(
        nodes, offsets, np.array([[0.0, 1, 0]]), *(np.array([v]) for v in (2.0, 3.0, 0.06, 0.1))
    )
    assert kg[0] == pytest.approx(18.0)
    v = np.array([[0.0, 0.0, 0.0, 0.0, 1.0, 0.0], [0.0, 0.0, -3.0, 0.0, 1.0, 0.0]])
    assert np.einsum("ia,ijab,jb", v, blocks[0], v) == pytest.approx(18 * (3 + 0.4**2 + 0.06 / 3))


def test_anchor_and_spline_reproduce_rigid_motion():
    x = np.array([[0.0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0.5, 0.4, 0.1]])
    point = np.array([1.9, 0.51, 0.2])
    v, omega = np.array([0.7, 2, -3]), np.array([0.4, -0.1, 0.8])
    state = np.column_stack((v + np.cross(omega, x), np.tile(omega, (len(x), 1))))
    for enabled in (False, True):
        a = mass.anchor_map(point, x, np.full(len(x), enabled))
        np.testing.assert_allclose(a @ state.ravel(), v + np.cross(omega, point), atol=1e-14)
        force = np.array([2.0, 3.0, 5.0])
        assert state.ravel() @ (a.T @ force) == pytest.approx((a @ state.ravel()) @ force)
    b, dx = aero.spline(x, point[None, :])
    z = 7 + x[:, 0] - 2 * x[:, 1]
    np.testing.assert_allclose(b @ z, 7 + point[0] - 2 * point[1])
    np.testing.assert_allclose(dx @ z, 1)
    direction = np.array([1.0, 0, 0])
    numerical = [aero.spline(x, point[None, :] + s * direction)[0] for s in (1e-5, -1e-5)]
    np.testing.assert_allclose(dx, (numerical[0] - numerical[1]) / 2e-5, atol=1e-8)


def test_dense_influence_and_mirror():
    upstream = pytest.importorskip("panelaero.DLM")
    span = [np.array([0.0, 0.1, 0.0, 1.0]), np.array([0.5, 2.0, 0.15, 0.7])]
    lat = aero.lattice([(0, 3, 2, *span)])
    grid = lat.grid
    assert grid["n"] == 6
    assert np.sum(grid["A"]) == pytest.approx(np.hypot(1.9, 0.15) * 0.85)
    image = aero.reflect(grid)
    steady = aero.influence(grid, 0.74, block=2)
    for rate in (0.0, 0.12, 0.51):
        A = steady if rate == 0 else steady + aero.influence(grid, 0.74, rate, block=2)
        full = upstream.calc_Qjj(image, Ma=0.74, k=rate)
        np.testing.assert_allclose(
            np.linalg.inv(A), -full[:6, :6] - full[:6, 6:], rtol=1e-11, atol=1e-12
        )
    with pytest.raises(ValueError):
        aero.influence(grid, 1.1)


def test_normalized_elliptic_motion_and_vtk(tmp_path):
    meshio = pytest.importorskip("meshio")
    basis = np.zeros((18, 2))
    basis[0, 0] = 1
    basis[1, 1] = 1
    basis[6, 0] = 0.3
    u, move = direct.normalized(basis, np.array([1.0, 1j]))
    assert abs(u[0]) == pytest.approx(0.001)
    phase = np.exp(1j * np.linspace(0, 2 * np.pi, 67))
    assert np.linalg.norm((phase[:, None] * move[0]).real, axis=1) == pytest.approx(0.001)
    panels = np.array([[[0.0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]]])
    sample = direct.Field({"pressurePa": 100.0}, u, move, panels, np.array([1.0 + 0.5j]))
    dest = tmp_path / "pressure.vtk"
    dest.write_bytes(files.pressure(sample))
    mesh = meshio.read(dest)
    assert mesh.cell_data["deltaP_imag_Pa"][0][0] == pytest.approx(50)
    (tmp_path / "field.npz").write_bytes(files.field_bytes(sample))
    np.testing.assert_array_equal(files.read_field(tmp_path / "field.npz").movement, move)


def test_input_rejection_and_sampling(tmp_path):
    from zipfile import ZipFile

    label = tmp_path / "fake.zip"
    with ZipFile(label, "w") as z:
        z.writestr(source.MEMBER, b"INCLUDE 'nothing'")
    with pytest.raises(ValueError, match="original"):
        source.load(label)
    wing = SimpleNamespace(k=np.array([0.167, 0.25, 1.15]))
    assert set(wing.k) <= set(study.samples(wing))
    assert study.samples(wing, True)[-1] == 8
    with pytest.raises(ValueError):
        source.fixed("*       123")


def test_published_branches_and_corruption():
    checker = import_module("scripts.flutter_web")
    report = json.loads((DATA / "study.json").read_bytes())
    args = [
        gzip.decompress((DATA / (f + ".gz")).read_bytes())
        for f in ("tracks.csv", "fields.bin", "design.bin")
    ]
    checker.validate(report, *args)
    with pytest.raises(ValueError):
        checker.validate(report, args[0], args[1][:-4], args[2])
    report["analysis"]["neutral"][0]["branch"] = 4
    with pytest.raises(ValueError):
        checker.validate(report, *args)
