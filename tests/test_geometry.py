import csv
import gzip
import json
from math import pi
from types import SimpleNamespace

import numpy as np
import pytest

from aircraftplot import PRESETS, build, defaults, load
from aircraftplot.cli import main
from aircraftplot.mesh import COLORS
from aircraftplot.parameters import MOUNTS, coordinates
from arguments import DroneArguments, NormalArguments
from component import compute_engine_lower_main_wing
from helper import bezier, turnover_3d
from scripts.webdata import batches, compile_case
from view import AircraftView


@pytest.mark.parametrize("name", PRESETS)
def test_mesh_integrity(name, monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    model = build(name)
    for s in model.surfaces:
        assert s.material in COLORS
        assert s.vertices.shape[1] == 3
        assert np.isfinite(s.vertices).all()
        assert s.faces.min() >= 0 and s.faces.max() < len(s.vertices)
        a, b, c = s.vertices[s.faces].transpose(1, 0, 2)
        assert np.all(np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-12)
    for key in model.groups:
        cloud = model.points(key)
        assert abs(cloud[:, 1].min() + cloud[:, 1].max()) < 1e-9
    assert len(model.groups) == {"a320": 7, "a320_dist": 8, "drone": 5}[name]


@pytest.mark.parametrize("preset", PRESETS)
def test_affine_browser_mesh_matches_fresh_python_build(preset):
    p = load(preset)
    changes = (
        {"length": 7.08, "stagger": 0.22, "rotor": 0.75, "reach": 1.72}
        if preset == "drone"
        else {"length": 41.2, "span": 33.8, "sweep": 34.2, "dihedral": 5.9, "root": 6.1}
    )
    expected = dict(batches(build(p, **changes)))
    meta, packed = compile_case(p)
    buffer = gzip.decompress(packed)
    offset = 0
    coords = coordinates(p, defaults(p) | changes)
    for part in meta["parts"]:
        v, f = expected[(part["group"], part["material"])]
        size = part["vertices"] * 3
        xyz = np.frombuffer(buffer, "<f4", size, offset).astype(float)
        offset += 4 * size
        idx = np.frombuffer(buffer, "<u4", part["triangles"] * 3, offset)
        np.testing.assert_array_equal(idx, f.flatten())
        offset += idx.nbytes
        for key in part["active"]:
            delta = np.frombuffer(buffer, "<f4", size, offset)
            xyz += (coords[key] - meta["origin"][key]) * delta
            offset += delta.nbytes
        np.testing.assert_allclose(xyz, v.flatten(), atol=4e-6, rtol=0)
    assert offset == len(buffer)


@pytest.mark.parametrize("mount", MOUNTS)
def test_mounts(mount):
    p = load("a320_dist").updated(engine_settings=mount, dist_fan_settings=mount)
    model = build(p)
    assert len(model.points("distributed_fan")) > len(model.points("engine"))
    if mount != "upper_cabin":
        sign = 1 if mount == "upper_mainwing" else -1
        assert np.mean(model.points("engine")[:, 2]) * sign > 0


def test_parameterized_shapes():
    m = build("a320", span=36, length=38, root=1, dihedral=0, sweep=0)
    assert np.ptp(m.points("main_wing")[:, 1]) == pytest.approx(36, abs=0.04)
    assert m.points("after_cabin")[:, 0].max() == pytest.approx(38)
    p = load("a320").updated(tcz=0.5, rein=0.6, reout=0.6)
    assert np.isfinite(build(p).points()).all()


@pytest.mark.parametrize(
    "edits", [{"span": 1}, {"span": float("nan")}, {"sweep": 90}, {"reach": 1}, {"invalid": 1}]
)
def test_reject(edits):
    with pytest.raises(ValueError):
        build(**edits)


def test_custom_csv(tmp_path):
    from aircraftplot.parameters import DATA

    data = (DATA / "a320.csv").read_text()
    path = tmp_path / "experiment.csv"
    path.write_text(data.replace("lower_mainwing", "upper_main_wing"))
    assert load(path).engine_settings == "upper_mainwing"
    path.write_text(data.replace("lower_mainwing", "sideways"))
    with pytest.raises(ValueError):
        load(path)
    path.write_text("name,length\nX,1\nX,2\n")
    with pytest.raises(ValueError):
        load(path)
    with pytest.raises(ValueError):
        load("drone").updated(angles=[1, 3])


def test_legacy_components():
    args = NormalArguments(SimpleNamespace(cname="a320"))
    jet = AircraftView(args)
    expected = compute_engine_lower_main_wing(args, jet.main_wing_arr)
    np.testing.assert_array_equal(jet.engine_arr, expected)
    drone = AircraftView(DroneArguments(SimpleNamespace(cname="drone")))
    assert drone.component_geometry[drone.component_name_idx_dict["arm"]] is drone.arm_arr
    rot = turnover_3d(pi / 4, [1, 2, 3])
    np.testing.assert_allclose(rot.T @ rot, np.eye(3), atol=1e-12)
    np.testing.assert_allclose(bezier(1, 0.5, [[1, 2], [3, 4]]), [2, 3])


def test_cli_and_exports(tmp_path, capsys):
    assert main(["--cname", "drone"]) == 0
    assert "arm" in json.loads(capsys.readouterr().out)["components"]
    obj = tmp_path / "sample.obj"
    main(["--component", "engine", "--output", str(obj)])
    rows = obj.read_text().splitlines()
    count = sum(line.startswith("v ") for line in rows)
    assert count > 10
    assert all(
        1 <= int(i) <= count for line in rows if line.startswith("f ") for i in line.split()[1:]
    )
    out = tmp_path / "points.csv"
    build().select("cabin").save(out)
    with out.open() as stream:
        assert {row["component"] for row in csv.DictReader(stream)} == {"cabin"}
    with pytest.raises(ValueError):
        build().select("no_such_component")
    with pytest.raises(SystemExit) as error:
        main(["--span", "-1"])
    assert error.value.code == 2


def test_images(tmp_path):
    from PIL import Image

    m = build("drone").select("arm")
    m.save(tmp_path / "arm.png", view="top")
    with Image.open(tmp_path / "arm.png") as im:
        bounds = im.getbbox()
        assert 0 < bounds[0] < bounds[2] < im.width
        assert 0 < bounds[1] < bounds[3] < im.height
    m.save(tmp_path / "arm.svg", view="side")
    assert "<svg" in (tmp_path / "arm.svg").read_text()
