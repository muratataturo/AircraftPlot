"""Check the generalized eigenproblem and its six-dimensional rigid subspace."""

import importlib
import struct
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("wasmtime")
ROOT = Path(__file__).resolve().parents[1]
name = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
mod = importlib.import_module(name + ".creative.volume.modes")
paired = importlib.import_module(name + ".creative.volume.paired")
verify = importlib.import_module("scripts.verify_modes")


def tetrahedron(points):
    # The four vertices give exactly six physical elastic eigenvalues.
    ids = [0, 1, 2, 3, 1, 2, 3, 0, 3, 2, 0, 1, 3, 0, 2, 1]
    return (
        struct.pack("<8s32s4I", b"AEROTET1", bytes(32), 4, 1, 4, 1)
        + np.asarray(points, "<f8").tobytes()
        + struct.pack("<16I", *ids)
    )


def hz(result):
    return np.array([row["hz"] for row in result.summary["modes"]])


def test_repeated_roots_rotations_and_rigid_translations():
    pytest.importorskip("scipy")
    xyz = np.array([[1.0, 1.0, 1.0], [1.0, -1.0, -1.0], [-1.0, 1.0, -1.0], [-1.0, -1.0, 1.0]])
    if np.linalg.det(xyz[1:] - xyz[0]) < 0:
        xyz[[2, 3]] = xyz[[3, 2]]
    sets = []
    for pts in (xyz, xyz[:, [1, 2, 0]] + np.array([2.0, -8.0, 13.0])):
        mesh = tetrahedron(pts)
        result = mod.solve(mesh, 1200, count=6, tolerance=1.0e-9)
        verify.check(mesh, result)
        assert verify.spectrum(mesh, result.summary)["frequencyError"] < 1.0e-11
        sets.append(hz(result))
        assert result.summary["basis"] == 6
        assert result.masses == pytest.approx([300] * 4)
    assert sets[0] == pytest.approx(sets[1], rel=1.0e-12)
    assert sets[0][:5] == pytest.approx([sets[0][0]] * 5)
    assert sets[0][5] > sets[0][4]


@pytest.fixture(scope="module")
def wing():
    d = mod.design("bwb")
    return paired.generate(d, 24).tetra, d["mass"]


def test_mesh_scaling_and_crosscheck(wing):
    pytest.importorskip("scipy")
    mesh, kg = wing
    ref = mod.solve(mesh, kg)
    assert ref.summary["rigid"] == 6 and ref.summary["fixed"] == 0
    assert hz(ref)[0] == pytest.approx(37.12250391)
    assert verify.check(mesh, ref)["residual"] < 1.0e-6
    assert verify.spectrum(mesh, ref.summary)["frequencyError"] < 1.0e-7
    assert hz(mod.solve(mesh, kg * 4)) == pytest.approx(0.5 * hz(ref), rel=1.0e-8)
    assert hz(mod.solve(mesh, kg, young_gpa=280)) == pytest.approx(2 * hz(ref), rel=1.0e-8)
    ref.vectors[3] += 1
    with pytest.raises(ValueError):
        verify.check(mesh, ref)


def test_paired_masses_and_vtk_round_trip(wing, tmp_path):
    meshio = pytest.importorskip("meshio")
    mesh, kg = wing
    case = mod.solve(
        mesh, kg, count=5, payload_kg=kg * 0.25, center=(0.5, 0.45, 0.5), symmetric=True
    )
    check = verify.check(mesh, case)
    assert check["orthogonality"] < 1.0e-11
    assert check["rigidError"] < 1.0e-11
    data = tmp_path / "modes.vtk"
    data.write_bytes(case.vtk(mesh))
    field = meshio.read(data)
    assert len(field.cells_dict["tetra"]) == case.summary["solidCells"]
    assert np.array_equal(field.point_data["nodal_mass_kg"].ravel(), case.masses)
    for i, f in enumerate(hz(case)):
        shape = field.point_data[f"shape_{i + 1}_{f:.6f}_Hz"]
        assert np.array_equal(shape, np.asarray(case.vectors).reshape(5, -1, 3)[i])
    with pytest.raises(ValueError, match="match"):
        case.vtk(mesh + bytes(1))


def test_numerical_stops_and_bounds(wing):
    mesh, kg = wing
    with pytest.raises(mod.SolverError, match="modal") as stop:
        mod.solve(mesh, kg, limit=4)
    assert stop.value.code == -19
    for options in (
        {"count": 0},
        {"nu": 0.5},
        {"payload_kg": kg},
        {"center": (0, 2, 0)},
        {"young_gpa": float("nan")},
        {"tolerance": -1},
    ):
        with pytest.raises(ValueError):
            mod.solve(mesh, kg, **options)
    with pytest.raises(ValueError, match="TET4"):
        mod.solve(mesh[:-1], kg)
    with pytest.raises(ValueError, match="at least four"):
        mod.solve(mesh, kg, payload_kg=1, center=(0, 1, 0), radius=0.01)


@pytest.mark.parametrize("boxes, key", [(False, "oa-a320"), (True, "box-499")])
def test_modal_survey_rebuilds_selected_mesh_and_repeats_all_modes(tmp_path, boxes, key):
    import csv
    import gzip
    import io
    import json
    from zipfile import ZipFile

    from scripts import benchmark_modes as bench
    from scripts import mode_web

    lib = importlib.import_module(name + ".creative")
    count = 600 if boxes else 12288
    stem = "box-modes" if boxes else "modes"
    data = gzip.decompress((bench.SRC / (stem + ".csv.gz")).read_bytes())
    rows = mode_web.table(data)
    inputs = (
        [] if boxes else mode_web.table(gzip.decompress((bench.SRC / "survey.csv.gz").read_bytes()))
    )
    archive = io.BytesIO()
    with ZipFile(archive, "w") as f:
        series = mode_web.validate_survey(lib, bench.SRC, inputs, f, boxes=boxes)
    with ZipFile(archive, "r") as f:
        assert f.read(stem + ".csv") == data
        report = json.loads(f.read(stem + ".json"))
    assert len(rows) == len(series) == count == report["count"]
    assert report["states"] == {"ok": count}
    source = next(r for r in rows if r["id"] == key)
    bench.run(tmp_path, [key], boxes=boxes)
    [computed] = csv.DictReader((tmp_path / "modes.csv").read_text().splitlines())
    assert computed["tetraSHA256"] == source["tetraSHA256"]
    assert computed["grossKg"] == source["grossKg"]
    assert computed["state"] == "ok"
    for i in range(1, 5):
        freq = float(computed[f"hz{i}"])
        assert freq == pytest.approx(float(source[f"hz{i}"]), rel=2.0e-8)
        assert freq == pytest.approx(series[int(source["index"])][i - 1], abs=1.0e-6)
    assert float(computed["residual"]) < 1.05e-6
    marker = tmp_path / "progress" / (source["index"] + ".json")
    row = json.loads(marker.read_bytes())
    row["id"] = "other"
    marker.write_text(json.dumps(row))
    with pytest.raises(ValueError, match="Stale"):
        bench.run(tmp_path, [key], boxes=boxes)
