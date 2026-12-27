"""Cross-check pack placement, time histories, conservative load transfer and rejection."""

import gzip
import json
import math
from array import array
from dataclasses import asdict
from hashlib import sha256
from importlib import import_module
from pathlib import Path
from zipfile import ZipFile

import pytest

pytest.importorskip("wasmtime")
pytest.importorskip("numpy")
pytest.importorskip("scipy")
ROOT = Path(__file__).resolve().parents[1]
NAME = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
creative = import_module(NAME + ".creative")
pl = import_module(NAME + ".creative.volume.placement")
logic = import_module(NAME + ".creative.volume.incidence")
folder = ROOT / "examples/volume/placement"


def test_seeded_trials():
    # A nearby point must be recomputed. Search the other side when the
    # monotonicity hint fails. A closer point is never accepted unmeasured.
    def go(*rows, limit=9):
        return logic.seeded(-2, 8, 1e-4, limit, list(rows), 3)

    start = [3, 0.5]
    same = [-2, 1]
    other = [8, -0.5]
    assert go() == ["sample", 3]
    assert go([3, -1]) == ["sample", 8]
    assert go(start) == ["sample", -2]
    assert go(start, same, limit=2) == ["limit", -2]
    assert go(start, same) == ["sample", 8]
    assert go(start, same, [8, 0.01]) == ["unbracketed", 8]
    assert go(start, same, other) == ["sample", 5.5]
    assert go(start, same, other, limit=3) == ["limit", 8]
    assert go(start, same, other, [5.5, 0]) == ["matched", 5.5]
    assert go(start, [-2, -0.5]) == ["sample", 0.5]
    assert go([3, 0]) == ["matched", 3]


@pytest.mark.parametrize(
    "overrides",
    [
        {"front": 75},
        {"rear": 0},
        {"height": 101},
        {"radius": 0},
        {"lateral": -1},
        {"dt": math.nan},
        {"stations": True},
        {"trials": 1},
        {"lower": 10},
        {"upper": 18},
        {"moment_tolerance": 0},
        {"contact_scale": -1},
        {"skin_mm": 0},
        {"alpha_micro": 201},
        {"film": -1},
        {"conductivity": 0},
        {"startup": 2.5},
        {"grid": 31},
    ],
)
def test_bad_intervals(overrides):
    with pytest.raises(ValueError):
        pl.Search(**overrides)


def test_control_replay():
    cfg = asdict(pl.Search(lateral=15, front=16, grid=32, alpha_micro=0))
    obj = {"placement": {"schema": "aero-placement-settings/1", "controls": cfg}}
    assert asdict(pl.controls(obj, {})) == cfg
    assert pl.controls(obj, {"grid": 48}).grid == 48
    assert pl.controls({}, {}).alpha_micro == 23
    for sub in [
        None,
        {},
        dict(obj["placement"], schema="other"),
        dict(obj["placement"], controls=cfg | {"unknown": 1}),
        dict(obj["placement"], controls=cfg | {"front": math.inf}),
    ]:
        with pytest.raises(ValueError):
            pl.controls({"placement": sub}, {"front": 18})


def test_feasible_mission_and_transfer():
    cfg = pl.Search()
    d = creative.design("x57")
    flow = pl.environment(d)
    q = 0.5 * creative.analyze(d)["rho"] * d["speed"] ** 2
    assert pl.su2.dynamic_pressure(flow["static_pa"], flow["mach"]) == pytest.approx(q)
    with pytest.raises(ValueError, match="Mach"):
        pl.environment(creative.design("evlift"))
    with pytest.raises(ValueError, match="battery"):
        pl.environment(creative.design("oa-a320"))
    battery = pl.mission.battery(d)
    pair = pl.paired.generate(d, 24)
    heat, load, s = pl.station_heat(pair, "x57", battery, 0, cfg, 20)
    assert math.isclose(sum(heat.contact), 1, abs_tol=1e-10)
    assert (s["inertiaKg"], s["payloadKg"]) == (d["mass"], battery["pack"]["kg"])
    assert s["payloadXPct"] == 20
    assert load.frame.seconds == heat.summary["legEnds"][1]["seconds"]
    assert load.describe()["nodes"] == pair.report["solidNodes"]
    assert load.frame.reference_c == battery["thermal"]["initialC"]
    assert heat.summary["maxImbalanceJ"] < 1e-3
    assert heat.summary["peakCellC"] > max(load.frame.values)
    duplicate = load.freeze(pair.tetra)
    load.frame.values[0] += 1
    assert load.describe()["fieldSHA256"] != duplicate.describe()["fieldSHA256"]
    with pytest.raises(ValueError, match="temperature"):
        load.freeze(pair.tetra + b"x")
    with pytest.raises(ValueError):
        cfg.boundary(18, battery)
    for vals in (array("d"), array("d", [math.nan]) * len(heat.contact)):
        f = pl.TemperatureFrame(pair.report["tetraSHA256"], 1, 25, vals)
        with pytest.raises(ValueError):
            pl.equilibrium.ThermalLoad(f).freeze(pair.tetra)


def test_thermal_load_selects_neither_bad_lift_nor_failed_station(tmp_path, monkeypatch):
    # Let the real thermal model run. Abort at the first unsuccessful lift search.
    d = creative.design("x57")
    calls = []

    def no_lift(*args, **kw):
        calls.append(kw["thermal"].describe())
        return {"state": "unbracketed", "points": [], "selected": None}

    monkeypatch.setattr(pl.matched, "run", no_lift)
    out = tmp_path / "eval"
    item = pl.run("x57", d, output=out)
    assert item["state"] == "lift-unbracketed"
    assert item["selected"] is None and not item["positions"] and item["next"] is None
    assert len(calls) == 1 and item["failedStation"] == 20
    assert json.loads((out / "placement.json").read_text()) == item
    with pytest.raises(FileExistsError):
        pl.run("x57", d, output=out)


def cases():
    return json.loads(gzip.decompress((folder / "placements.json.gz").read_bytes()))["cases"]


def test_exported_pressure_power_and_archive(tmp_path):
    from scripts import placement_web as web

    web.publish(creative, ROOT, tmp_path, tmp_path / "public")
    out = tmp_path / "public/examples/placement"
    index = json.loads((tmp_path / "placement-index.json").read_text())
    recovered = (out / index["file"]).read_bytes()
    assert len(recovered) == index["bytes"] and sha256(recovered).hexdigest() == index["sha256"]
    data = cases()
    assert json.loads(recovered)["cases"] == data
    by_key = {c["key"]: c for c in data}
    for k in ("x57", "long", "evlift"):
        group = [by_key[k + "-" + str(n)] for n in (24, 32, 48)]
        assert all(row["target"]["battery"] == group[0]["target"]["battery"] for row in group)
        assert len({row["target"]["mesh"]["tetraSHA256"] for row in group}) == 3
    for c in data:
        t = c["target"]
        s = pl.Search(**t["controls"])
        assert t["flow"] == pytest.approx(pl.environment(t["design"]))
        assert t["battery"]["pack"]["kg"] < t["design"]["mass"]
        for i, r in enumerate(c["positions"]):
            assert pl.advance(s, c["positions"][:i]) == ["sample", r["stationPct"]]
            assert abs(r["liftRatio"]) <= s.lift_tolerance
            assert r["pressureWorkKw"] == pytest.approx(
                r["pressureDragN"] * t["design"]["speed"] / 1000
            )
            assert r["cellC"] == pytest.approx(
                next(v[1] for v in c["records"][i]["heat"] if v[0] == r["thermalSeconds"])
            )
        if c["selected"] is not None:
            pick = c["positions"][c["selected"]]
            assert abs(pick["momentRatio"]) <= s.moment_tolerance
            assert pick["marginC"] >= 0
    a = by_key["x57-24"]
    assert a["positions"][a["selected"]]["stationPct"] == pytest.approx(57.7065447)
    for k in ("x57-32", "x57-48"):
        assert by_key[k]["state"] == "unbracketed"
        assert by_key[k]["selected"] is None
    cold = by_key["cold-24"]
    assert cold["target"]["controls"]["alpha_micro"] == 0
    assert cold["records"][0]["heat"] == a["records"][0]["heat"]
    assert abs(cold["positions"][0]["maxMisesMPa"] - a["positions"][0]["maxMisesMPa"]) > 1e-5


def test_reject_stale_results():
    from scripts import placement_web as web

    for field, change in [
        ("selection", lambda c: c.update(selected=None)),
        ("station", lambda c: c["positions"][0].update(stationPct=20.1)),
        (
            "frozen temperature",
            lambda c: c["records"][0]["lift"]["target"]["temperature"].update(seconds=0),
        ),
        ("heat", lambda c: c["records"][0]["heat"][0].__setitem__(1, 130)),
        ("bad pressure", lambda c: c["positions"][0].update(pressureWorkKw=0)),
        ("wrong node order", lambda c: c["positions"][0].update(fieldSHA256="a" * 64)),
    ]:
        c = cases()[0]
        change(c)
        with pytest.raises(ValueError):
            web.validate(c, logic)
    g = cases()[0]["geometry"]
    with ZipFile(folder / "fields.zip") as z:
        raw = z.read(g["file"])
        with pytest.raises(ValueError):
            web.binary(z, g | {"sha256": "a" * 64}, g["file"])
    with pytest.raises(ValueError):
        web.geometry(raw[:-1], g)
    j = 12 * g["nodes"]
    with pytest.raises(ValueError):
        web.geometry(raw[:j] + b"\xff" * 4 + raw[j + 4 :], g)
