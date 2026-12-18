"""Independent invariants on the adaptive fluid/solid partition and public runs."""

import csv
import importlib
import json
import struct
import sys
from dataclasses import replace
from hashlib import sha256
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("wasmtime")
ROOT = Path(__file__).resolve().parents[1]
PKG = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
creative = importlib.import_module(PKG + ".creative")
p = importlib.import_module(PKG + ".creative.volume.paired")
STL = ROOT / "examples/volume/lifting-body.stl"


def skin(xyz, cells, volume):
    """Every internal face must occur twice, with opposite winding."""
    assert set(np.unique(cells)) == set(range(len(xyz)))
    points = xyz[cells]
    det = np.linalg.det(points[:, 1:] - points[:, :1])
    assert det.min() > 0
    assert det.sum() / 6 == pytest.approx(volume, rel=2e-10)
    faces = cells[:, [[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]]].reshape(-1, 3)
    return boundary(faces)


def boundary(faces):
    i, j, k = faces.T
    assert ((i != j) & (j != k) & (i != k)).all()
    ids = np.sort(faces, axis=1).astype(np.int64)
    key = ids[:, 0] * 100000**2 + ids[:, 1] * 100000 + ids[:, 2]
    parity = np.where((i < j) ^ (j < k) ^ (k < i), 1, -1)
    values, idx, counts = np.unique(key, return_index=True, return_counts=True)
    assert counts.max() <= 2
    assert len(np.unique(key * parity)) == len(faces)
    single = counts == 1
    return set(values[single] * parity[idx[single]])


@pytest.fixture(scope="module")
def wing():
    return p.generate(creative.design("box"), 32)


def test_exact_partition_and_shared_wall(wing):
    g = wing.grid
    m = wing.report
    assert m["resolution"] == 32 and m["referenceResolution"] == 192
    assert m["gridSHA256"] == "dc4903a61afde99e1825c0a1ca4ff697b4607f00998dce82848a8244ac1398cc"
    assert m["stlSHA256"] == sha256(g.stl).hexdigest()
    assert m["tetraSHA256"] == sha256(wing.tetra).hexdigest()
    assert wing.tetra[8:40] == sha256(g.stl).digest()
    assert m["volumeError"] < 1e-9
    assert m["boxVolumeM3"] == pytest.approx(np.prod(np.ptp(g.xyz, axis=0)))
    assert m["solidVolumeM3"] + m["fluidVolumeM3"] == pytest.approx(m["boxVolumeM3"], rel=1e-9)
    assert 0.04 < min(m["fluidQualityMin"], m["solidQualityMin"]) < 1
    assert abs(m["solidVolumeM3"] - m["referenceVolumeM3"]) < abs(
        m["initialVolumeM3"] - m["referenceVolumeM3"]
    )
    n, t, b, v = struct.unpack_from("<4I", wing.tetra, 40)
    assert (n, t, b, v) == (m["solidNodes"], m["solidCells"], len(g.faces), 1)
    x = np.frombuffer(wing.tetra, "<f8", count=3 * n, offset=56).reshape(n, 3)
    e = np.frombuffer(wing.tetra, "<u4", count=4 * t, offset=56 + 24 * n).reshape(t, 4)
    wall = np.frombuffer(wing.tetra, "<u4", offset=56 + 24 * n + 16 * t).reshape(b, 3)
    np.testing.assert_array_equal(x[wall], g.xyz[g.faces])
    assert skin(x, e, m["solidVolumeM3"]) == boundary(wall)
    outer = p._outer(g)
    assert skin(g.xyz, g.cells, m["fluidVolumeM3"]) == boundary(
        np.vstack((g.faces[:, ::-1], outer))
    )
    np.testing.assert_array_equal(np.unique(outer), g.far)
    assert not np.intersect1d(g.faces, g.far).size


def test_edited_design_and_cli_do_not_overwrite(wing, tmp_path, monkeypatch, capsys):
    d = creative.design("box", span=28)
    src = tmp_path / "design.json"
    src.write_text(json.dumps({"id": "box", "schema": "aero-design/1", "design": d}))
    path = tmp_path / "pair"
    monkeypatch.setattr(sys, "argv", ["paired", str(path), "--read", str(src), "--su2"])
    p.main()
    report = json.loads(capsys.readouterr().out)
    assert report == json.loads((path / "mesh.json").read_bytes())
    assert (
        report["gridSHA256"] == "66ad9e6d43dd9be864f20e581e430dfe82805c1d7f62bdbe894becfd1c095a0e"
    )
    grid = p.euler.Grid.read(path / "body.eg3")
    assert grid.data != wing.grid.data and grid.area == d["area"]
    assert grid.stl == (path / "loads.stl").read_bytes()
    assert grid.data == p.euler.pack(path / "su2")
    with pytest.raises(SystemExit, match="2"):
        p.main()
    assert grid.data == (path / "body.eg3").read_bytes()


def test_stl_units_and_domain_size():
    surface = p.Surface.load(STL, unit="mm", area_m2=27.237921)
    pair = p.generate(surface, 32)
    assert (
        pair.report["gridSHA256"]
        == "0d0546def00ce943e4ddf61e41719e378859857e8e82fbcfbac81bf2f8f815b1"
    )
    assert pair.grid.length == pytest.approx(12, rel=1e-5)
    assert pair.grid.area == surface.area_m2
    assert pair.report["volumeError"] < 1e-9
    wider = p.generate(surface, 32, scale=16)
    assert wider.report["halfWidthM"] == 2 * pair.report["halfWidthM"]
    assert wider.report["fluidCells"] > pair.report["fluidCells"]
    assert wider.report["solidVolumeM3"] == pytest.approx(pair.report["solidVolumeM3"], rel=1e-10)


def test_disconnected_wrong_scale_and_size_limit():
    src = p.Surface.load(STL, unit="mm", area_m2=27.237921)
    with pytest.raises(ValueError, match="area"):
        p.generate(replace(src, area_m2=0))
    doubled = src.triangles * 2
    tri = np.asarray(doubled).reshape(-1, 10)
    tri[len(tri) // 2 :, :9:3] += 20
    with pytest.raises(ValueError, match="Disconnected"):
        p.generate(replace(src, triangles=doubled))
    for args in ({"scale": 2}, {"resolution": 60}, {"scale": True}, {"resolution": 32.0}):
        with pytest.raises(ValueError):
            p.generate(src, **args)
    with pytest.raises(ValueError, match="coarser"):
        p.generate(creative.design("box"), 96)


def test_symmetric_design_has_mirrored_nodes_and_faces():
    g = p.generate(creative.design("bwb"), 24, scale=4).grid
    from scipy.spatial import cKDTree

    distance, index = cKDTree(g.xyz).query(g.xyz * [1, -1, 1])
    assert distance.max() < 1e-9
    np.testing.assert_array_equal(index[index], np.arange(len(index)))
    assert boundary(g.faces) == boundary(index[g.faces[:, ::-1]])

    def order(a):
        return set(map(tuple, np.sort(a, axis=1)))

    assert order(g.cells) == order(index[g.cells])


def test_fresh_mesh_solves_flow_and_finite_deformation(wing):
    solution = p.euler.solve(wing.grid, method="mirror")
    assert solution.stats["settled"]
    raw = solution.pressure()
    v = importlib.import_module(PKG + ".creative.volume")
    study = p.Surface.load(
        wing.grid.stl,
        area_m2=wing.grid.area,
        pressure=raw,
        expected=wing.report["stlSHA256"],
        tetra=wing.tetra,
    )
    result = v.solve(
        study,
        {
            "mode": "coupled",
            "pressureGrid": "tet4",
            "pressurePa": raw["dynamicPa"],
            "steps": 1,
            "angle": 5,
            "sideslip": 0,
            "law": "neo",
            "youngGpa": 70,
        },
        budget=384,
    )
    assert result.stats["solidState"] == "converged"
    assert result.stats["minJ"] > 0
    assert result.stats["meanLift"] == pytest.approx(solution.stats["cl"], abs=1e-9)
    assert result.stats["meanDrag"] == pytest.approx(solution.stats["cd"], abs=1e-9)


def test_public_study_has_complete_cases_and_reproducible_grids():
    with (ROOT / "examples/volume/paired/comparison.csv").open(encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 18
    assert {(r["key"], int(r["resolution"])) for r in rows} == {
        (k, n) for k in ("box", "bwb", "evlift", "solar", "freya", "oa-a320") for n in (32, 48, 64)
    }
    for r in rows:
        report = p.generate(creative.design(r["key"]), int(r["resolution"])).report
        for k in ("gridSHA256", "stlSHA256", "tetraSHA256"):
            assert report[k] == r[k]
        assert float(r["forceError"]) < 1e-9
        assert float(r["gapMm"]) <= 0.05 and float(r["relativeL2"]) <= 1e-4
        assert float(r["su2LogRho"]) <= -9
        assert float(r["cpRms"]) < 1e-3
        assert abs(float(r["dCL"])) < 1e-4
