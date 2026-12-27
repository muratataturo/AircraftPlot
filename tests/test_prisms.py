"""Whole-airframe SA interchange and numerical checks independent of SU2."""

import importlib
import json
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("scipy")
ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "iaea" if (ROOT / "iaea").exists() else "aircraftplot"
creative = importlib.import_module(PACKAGE + ".creative")
v = importlib.import_module(creative.__name__ + ".volume")
case = importlib.import_module(v.__name__ + ".hybrid.case")
job = importlib.import_module(v.__name__ + ".hybrid.job")
coupled = importlib.import_module(v.__name__ + ".hybrid.coupled")
mesh = importlib.import_module(v.__name__ + ".hybrid.mesh")
wall = importlib.import_module(v.__name__ + ".hybrid.wall")
stress = importlib.import_module(v.__name__ + ".rans.stress")
D = ROOT / "examples/volume"


@pytest.fixture(scope="module")
def sample():
    pair = mesh.paired.generate(creative.design("bwb"), 24)
    return job.Job(pair.grid, pair.tetra, job.Conditions.defaults(pair.grid))


@pytest.fixture(scope="module")
def initial(sample):
    return case.Case.create(sample)


def test_vertical_wedge_gradient_and_normal_stress():
    # Affine velocity on an array of right prisms. The central base node is
    # a wall point with no lateral flux of velocity.
    x = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]], float)
    t = np.array([[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1]])
    xyz = np.vstack([x, x + [0, 0, 0.002]])
    ix = t[:, [0, 2, 1]]
    cells = np.column_stack([ix, ix + len(x)])
    u = xyz[:, 2:3] * [4.0, -2.0, 3.0]
    grad = stress.gradients(xyz, cells, np.arange(5), u)
    expected = np.zeros_like(grad)
    expected[:, :, 2] = [4, -2, 3]
    np.testing.assert_allclose(grad, expected, atol=1e-12)
    n = wall.areas(x + [0, 0, 1], t)
    shear, axial = stress.traction(grad, np.full(5, 0.5), n)
    np.testing.assert_allclose(shear.sum(0), [8, -4, 0], atol=1e-12)
    np.testing.assert_allclose(axial.sum(0), [0, 0, 8], atol=1e-12)
    with pytest.raises(ValueError, match="friction"):
        stress.recover(
            xyz,
            cells,
            np.arange(5),
            np.column_stack((xyz, np.ones(10), u)),
            n,
            np.full(5, 0.5),
            np.zeros((5, 3)),
        )


def test_positive_ends_do_not_guarantee_a_positive_sweep():
    x = np.array([[[0.0, 0, 0], [1, 0, 0], [0, 1, 0]]])
    # Ends are positive but the first edge reverses at t=1/4 and the
    # second at t=1/2, giving a negative Jacobian between those stations.
    v = np.array([[[0, 0, 1], [-4, 0, 1], [0, -2, 1]]], float)
    f0, minimum, _ = mesh.sweep(x, v)
    assert f0.min() > 0 and mesh.normal(x + v)[0, 2] > 0
    np.testing.assert_allclose(minimum, -0.125)


def test_layers_conform_to_the_tetrahedra_and_markers(initial, tmp_path):
    m = initial.mesh
    r = initial.report
    assert r["cells"] == 127094 and r["prisms"] == 42432
    assert r["volumeError"] < 1e-9 and r["minCoreJRatio"] > 0.35
    assert r["minSweepJRatio"] > 0.3
    top = m.faces[:, [0, 2, 1]]
    for row, layer in enumerate(m.prisms()):
        np.testing.assert_array_equal(layer[:, :3], top)
        top = layer[:, 3:]
        assert np.all(mesh.determinants(m.xyz, layer[:, [0, 2, 1, 3]]) > 0)
        assert np.all(mesh.determinants(m.xyz, layer[:, [3, 4, 5, 2]]) > 0)
        step = m.xyz[m.columns[row + 1]] - m.xyz[m.columns[row]]
        np.testing.assert_allclose(
            np.linalg.norm(step, axis=1), r["firstTargetM"] * 1.48**row, rtol=1e-9
        )
    assert not np.intersect1d(m.cells, m.columns[:-1]).size
    assert np.all(np.isin(top, m.cells))
    report = initial.prepare(tmp_path / "stage", (100, 10, 5))
    assert initial.verify_mesh(tmp_path / "stage") == report["meshSHA256"]
    mesh_file = tmp_path / "stage/fluid.su2"
    mesh_file.write_bytes(mesh_file.read_bytes() + b"\n")
    with pytest.raises(ValueError, match="regenerated"):
        initial.verify_mesh(tmp_path / "stage")


def test_reject_mismatched_files_and_unsafe_names(tmp_path, sample):
    path = tmp_path / "test.zip"
    sample.write(path)
    assert job.Job.read(path).metadata == sample.metadata
    with pytest.raises(FileExistsError):
        sample.write(path)
    with ZipFile(path, "a") as z:
        z.writestr("../wing.cfg", "invalid")
    with pytest.raises(ValueError, match="only"):
        job.Job.read(path)
    assert not (tmp_path / "wing.cfg").exists()
    data = sample.metadata
    data["gridSHA256"] = "f" * 64
    path = tmp_path / "bad.zip"
    with ZipFile(path, "w") as z:
        z.writestr("job.json", json.dumps(data))
        z.writestr("body.eg3", sample.grid.data)
        z.writestr("loads.tet", sample.tetra)
    with pytest.raises(ValueError, match="fingerprints"):
        job.Job.read(path)
    with pytest.raises(ValueError, match="match"):
        job.matching(sample.grid, (D / "vertical/loads.tet").read_bytes())


@pytest.mark.parametrize(
    "change",
    [
        {"layers": 1},
        {"growth": 0.99},
        {"layers": True},
        {"firstM": 0.0},
        {"mach": 0.99},
        {"temperature": float("nan")},
        {"sideslip": 11},
        {"reynolds": 4e7},
        {"chord": 0},
    ],
)
def test_conditions(sample, change):
    with pytest.raises(ValueError):
        job.Conditions.defaults(sample.grid, **change)


def test_no_result_before_interface_equilibrium(sample, initial):
    assert not case.settled({"settled": True, "logRho": -8.99})
    assert not case.settled({"settled": False, "logRho": -10})
    with pytest.raises(ValueError, match="unconverged"):
        wall.inspect(initial, None, [{"result": {"settled": False}}])
    with pytest.raises(ValueError):
        coupled.mechanics(sample, 0)
    with pytest.raises(ValueError):
        coupled.mechanics(sample, 1, {"tolerance": 1e-4})
    with pytest.raises(ValueError):
        coupled.mechanics(sample, 1, {"support": "inertia", "payloadKg": 9, "inertiaKg": 8})
    a = case.reference(sample)
    assert sha256(a.stl).hexdigest() == sample.metadata["stlSHA256"]
    xyz = a.xyz.copy()
    xyz[a.far[0], 2] += 0.0001
    with pytest.raises(ValueError, match="farfield"):
        case.Case.create(sample, case.moved(a, xyz))


def test_only_resume_skips_a_single_unfinished_tail(tmp_path):
    one = tmp_path / "stage-01"
    one.mkdir()
    assert case.completed(tmp_path, partial=True) == []
    with pytest.raises(ValueError, match="Non-contiguous"):
        case.completed(tmp_path)
    (one / "complete.json").write_text("{}")
    two = tmp_path / "stage-02"
    two.mkdir()
    assert case.completed(tmp_path, partial=True) == [one]
    (tmp_path / "stage-03").mkdir()
    with pytest.raises(ValueError, match="Non-contiguous"):
        case.completed(tmp_path, partial=True)
