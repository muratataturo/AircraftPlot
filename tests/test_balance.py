"""The incidence solver may select only a measured, closed, coupled load case."""

import gzip
import importlib
import json
import math
from pathlib import Path
from zipfile import ZipFile

import pytest

pytest.importorskip("wasmtime")
pytest.importorskip("numpy")
ROOT = Path(__file__).resolve().parents[1]
NAME = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
module = NAME + ".creative.volume."
inc = importlib.import_module(module + "incidence")
m = importlib.import_module(module + "matched")


def test_safeguarded_search_uses_no_extrapolation():
    def step(rows, limit=10):
        return inc.next_trial(-4, 8, 0.002, limit, rows)

    assert step([]) == ["sample", -4]
    assert step([[-4, 0.001]]) == ["matched", -4]
    assert step([[-4, 1]]) == ["sample", 8]
    assert step([[-4, -0.1], [8, -0.3]])[0] == "unbracketed"
    assert step([[-4, 1], [8, -2]]) == ["sample", 0]
    assert step([[-4, 1], [8, -2], [0, 0.1]], 3)[0] == "limit"
    assert step([[-4, 1], [8, -2], [0, 0.1], [0.38, 0.0001]], 4) == ["matched", 0.38]
    assert step([[-4, -0.25], [8, 0.75]]) == ["sample", -1]
    assert step([[-4, -0.25], [8, 0.75], [-1, -0.1]])[1] > -1
    assert inc.next_trial(0, 1e-9, 0.001, 10, [[0, -1], [1e-9, 1]])[0] == "resolution"


def test_transfer_and_pitch_sign():
    # A vertical force ahead of the CG has a positive pitch moment.
    f = inc.resultant(10, 5, 0, 0, 1, 0.2, 0, 2, 1, -3, 5, 3, 1)
    assert f == pytest.approx([10, 2, -6, 28, -2.8, 0])
    assert inc.resultant(1, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0)[4] is None
    # Roll and pitch are not adjusted for sideslip. Resolve in wind axes.
    a, b = math.radians(6), math.radians(-4)
    axial = 3 * math.cos(a) + 7 * math.sin(a)
    lift = 7 * math.cos(a) - 3 * math.sin(a)
    drag = axial * math.cos(b) + 2 * math.sin(b)
    side = 2 * math.cos(b) - axial * math.sin(b)
    p = inc.resultant(1, 1, 6, -4, lift, drag, 0.2, 1, 3, 2, 7, 0.5, -1)
    assert p == pytest.approx([lift, drag, side, 6.7, -6.7 / 7, 0], abs=1e-12)


@pytest.mark.parametrize(
    "patch",
    [
        {"mass_kg": 0},
        {"mass_kg": True},
        {"area": 0},
        {"dynamic_pa": float("inf")},
        {"tolerance": 0.1},
        {"trials": 1},
        {"lower": 8},
        {"upper": 16},
        {"upper": float("nan")},
    ],
)
def test_weight_inputs(patch):
    data = {
        "mass_kg": 2000,
        "area": 20,
        "dynamic_pa": 2000,
        "lower": -3,
        "upper": 8,
        "tolerance": 0.001,
        "trials": 5,
    }
    with pytest.raises(ValueError):
        m.inputs(**(data | patch))


def mesh():
    v = ROOT / "examples/volume"
    return v / "euler/body.eg3", v / "su2/loads.tet"


def test_reject_inconsistent_mass_support_and_pair(tmp_path):
    grid, solid = mesh()
    dest = tmp_path / "result"
    for setup in [{"support": "clamp"}, {"payloadKg": 300}, {"inertiaKg": 100}]:
        with pytest.raises(ValueError):
            m.run(grid, solid, mass_kg=200, structure=setup, output=dest)
        assert not dest.exists()
    with pytest.raises(ValueError):
        m.run(grid, b"wrong tetrahedra", mass_kg=200, output=dest)
    assert not dest.exists()


def test_unsettled_trial_is_not_an_operating_point(monkeypatch, tmp_path):
    grid, solid = mesh()
    dest = tmp_path / "result"
    monkeypatch.setattr(m.equilibrium, "run", lambda *a, **kw: {"settled": False})
    with pytest.raises(ValueError, match="converged"):
        m.run(grid, solid, mass_kg=3000, lower=2, output=dest)
    r = json.loads((dest / "balance.json").read_bytes())
    assert r["state"] == "failed" and r["points"] == []
    assert r["selected"] is None and r["failedAngle"] == 2 and r["next"] is None
    assert not (dest / "balance.csv").exists()
    with pytest.raises(FileExistsError):
        m.run(grid, solid, mass_kg=3000, output=dest)


def test_static_assets_and_bad_surface(tmp_path):
    from scripts import balance_web as web

    creative = importlib.import_module(NAME + ".creative")
    web.publish(creative, ROOT, tmp_path, tmp_path / "public")
    path = ROOT / "examples/volume/balance"
    d = json.loads(gzip.decompress((path / "study.json.gz").read_bytes()))
    box = next(x for x in d["cases"] if x["key"] == "box-32")
    active = box["search"]
    point = active["points"][active["selected"]]
    assert point["angle"] == pytest.approx(6.1951733)
    assert point["deltaN"] == pytest.approx(1.118327, rel=1e-5)
    assert abs(point["pitchCgNm"]) > 200000
    assert active["target"]["massKg"] == 25620
    for r in d["cases"]:
        report = r["search"]
        if report["selected"] is None:
            assert r.get("field") is None
            continue
        trial = report["points"][report["selected"]]
        assert abs(trial["relative"]) <= report["target"]["relativeTolerance"]
        assert r["maxima"]["pressureError"] < 2e-8
    with ZipFile(path / "fields.zip") as z:
        data = z.read(box["field"]["file"])
        assert (tmp_path / "public/examples/balance/box-32.bin").read_bytes() == data
        with pytest.raises(ValueError):
            web.field(data[:-1], box["field"], point)
        with pytest.raises(ValueError):
            web.field(data, box["field"], point | {"skinMisesMPa": 0})


def test_replay_solar_solution_through_cli(tmp_path, monkeypatch, capsys):
    import sys

    creative = importlib.import_module(NAME + ".creative")
    paired = importlib.import_module(module + "paired")
    grid = tmp_path / "grid"
    paired.generate(creative.design("solar"), 24).write(grid)
    study = ROOT / "examples/volume/balance/study.json.gz"
    saved = json.loads(gzip.decompress(study.read_bytes()))
    result = next(d["search"] for d in saved["cases"] if d["key"] == "solar-24")
    reference = result["points"][result["selected"]]
    target = result["target"]
    out = tmp_path / "matched"
    cmd = [
        "matched",
        str(grid / "body.eg3"),
        str(grid / "loads.tet"),
        str(out),
        "--mass-kg",
        str(target["massKg"]),
        "--lower",
        str(reference["angle"]),
        "--mach",
        str(target["flow"]["mach"]),
        "--static-pa",
        str(target["flow"]["static_pa"]),
    ]
    for k, v in target["structure"].items():
        if k not in {"support", "inertiaKg"}:
            cmd.extend(["--set", f"{k}={v}"])
    monkeypatch.setattr(sys, "argv", cmd)
    m.main()
    replay = json.loads((out / "balance.json").read_bytes())
    assert replay["state"] == "matched" and replay["selected"] == 0
    assert replay["target"]["gridSHA256"] == target["gridSHA256"]
    assert replay["target"]["tetraSHA256"] == target["tetraSHA256"]
    assert replay["points"] == [json.loads(capsys.readouterr().out)]
    assert replay["points"][0] == pytest.approx(reference | {"index": 0}, rel=1e-7, abs=1e-7)
    assert (out / "trial-00/final/skin.vtk").is_file()
    assert len((out / "balance.csv").read_text().splitlines()) == 2
