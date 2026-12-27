"""Independent numerical regressions for the fitted solid and its energy budget."""

import importlib
import json
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("scipy")
meshio = pytest.importorskip("meshio")
ROOT = Path(__file__).resolve().parents[1]
examples = ROOT / "examples/volume/prisms"
lib = importlib.import_module(
    ("iaea" if (ROOT / "iaea").exists() else "aircraftplot") + ".creative"
)
v = importlib.import_module(lib.__name__ + ".volume")
mission = importlib.import_module(v.__name__ + ".hybrid.mission")
coupled = importlib.import_module(v.__name__ + ".hybrid.coupled")
plane = importlib.import_module(v.__name__ + ".plane")
verify = importlib.import_module("scripts.verify_wall_heat")


@pytest.fixture(scope="module")
def aircraft():
    folder = examples / "sa-bwb24"
    meta = json.loads((folder / "loads.json").read_bytes())
    body = v.Surface.load(
        folder / "loads.stl",
        area_m2=meta["geometry"]["areaM2"],
        expected=meta["geometry"]["sha256"],
        expected_tetra=meta["tetraSha256"],
        tetra=folder / "loads.tet",
        pressure=meta["pressure"],
    )
    return body, meta["volume"]["settings"]


def files(s, dir):
    solid, skin = dir / "verified.vtk", dir / "skin.vtk"
    solid.write_bytes(s.vtk("solid"))
    skin.write_bytes(s.vtk("skin"))
    return solid, skin


@pytest.mark.parametrize("variant", ["center", "pair", "uniform", "skin", "unload", "vent"])
def test_recover_from_vtk_and_compare_the_benchmark(aircraft, tmp_path, variant):
    body, options = aircraft
    data = json.loads((examples / "thermal" / (variant + ".json")).read_bytes())
    r = v.solve(body, {**options, **data["fem"]})
    assert r.inputs == data["settings"]
    assert r.stats["heatState"] == "converged"
    assert r.stats["solidState"] == "converged"
    assert r.stats["flowState"] == "external"
    for key, num in data["values"].items():
        assert r.stats[key] == pytest.approx(num, abs=1e-8, rel=1e-6)
    for key in ("inputW", "rejectedW"):
        assert sum(row[key] for row in r.sections) == pytest.approx(45000, rel=1e-8)
    a, b = files(r, tmp_path)
    assert r.vtk("heat") == a.read_bytes()
    errors = verify.check(a, b, r.inputs)
    assert errors["directSolveK"] < 1e-7
    assert errors["energyIdentity"] < 1e-8
    assert errors["nodalForceL2"] < 1e-7
    if variant == "unload":
        assert r.stats["loadFactor"] == 0 and 0 < r.stats["maxDispMm"] < r.stats["atLoadMm"]
        assert r.stats["maxPlasticPct"] > 0 and r.stats["dissipatedJ"] > 0
        assert "cauchyMPa" not in errors
    else:
        assert errors["cauchyMPa"] < 1e-8
    if variant == "skin":
        assert r.stats["skinMisesMPa"] > 1
    if variant == "center":
        # Do not silently clip the slight undershoot from the Galerkin mesh.
        assert r.inputs["ambientC"] - 0.01 < r.stats["minC"] < r.inputs["ambientC"]
        cut = plane.intersect(r, "y", 0)
        assert min(p[0]["steady_temperature_C"] for p in cut) >= r.stats["minC"] - 1e-9
        assert max(p[0]["steady_temperature_C"] for p in cut) <= r.stats["maxC"] + 1e-9
        for row, _ in cut:
            i = row["cell"]
            np.testing.assert_allclose(
                [row["q" + k + "_W_m2"] for k in "xyz"], r.fields["HeatFlux"][3 * i : 3 * i + 3]
            )


def test_refuses_bad_balance_and_missing_heat_source(aircraft, tmp_path):
    body, options = aircraft
    cfg = dict(options, thermalLoad="station", heatKw=5)
    r = v.solve(body, cfg)
    a, b = files(r, tmp_path)
    for field in ("nodal_temperature_C", "applied_N"):
        mesh = meshio.read(a)
        mesh.point_data[field][7] += 200
        mesh.write(tmp_path / "altered.vtk")
        with pytest.raises((ValueError, AssertionError)):
            verify.check(tmp_path / "altered.vtk", b, r.inputs)
    with pytest.raises(ValueError, match="TET4"):
        v.solve(body, dict(cfg, pressureGrid="hex8"))
    with pytest.raises(v.SolverError, match="heat source"):
        v.solve(body, dict(cfg, payloadRadiusPct=1, payloadXPct=0, payloadYPct=99))


def test_independent_heating_and_frozen_load(aircraft):
    body, options = aircraft
    base = v.solve(body, options)
    fields = {"thermalLoad": "station", "alphaMicro": 0, "heatKw": 3.0, "ambientC": -21}
    cold = v.solve(body, {**options, **fields})
    warm = v.solve(body, {**options, **fields, "heatKw": 9.0, "ambientC": 3})
    for other in (cold, warm):
        assert other.stats["maxDispMm"] == pytest.approx(base.stats["maxDispMm"], rel=1e-9)
        np.testing.assert_allclose(other.fields["Load"], base.fields["Load"])
    np.testing.assert_allclose(
        np.array(warm.fields["NodeTemp"]) - 3,
        3 * (np.array(cold.fields["NodeTemp"]) + 21),
        atol=1e-8,
    )
    assert warm.stats["maxC"] > cold.stats["maxC"]


def test_cruise_report_transfers_one_eligible_segment(tmp_path):
    d = lib.design("evlift")
    j = mission.cruise(d)
    data = mission.report("evlift", d, None, j)
    p = tmp_path / "report.json"
    p.write_text(json.dumps(data))
    assert j.conditions.scales["velocityMS"] == pytest.approx(d["speed"])
    assert j.conditions.scales["densityKgM3"] == pytest.approx(lib.analyze(d)["rho"])
    assert j.conditions.mach == pytest.approx(0.1750669061)
    b = data["battery"]
    assert b["pack"]["series"] == 141 and b["pack"]["parallel"] == 81
    assert b["thermal"]["initialC"] == 25
    assert sum(x["minutes"] * x["lossKw"] / 60 for x in b["legs"]) == pytest.approx(
        b["pack"]["lossKwh"]
    )
    loads = mission.from_report(p, j, 1)
    cfg = coupled.mechanics(j, 70, loads)
    assert cfg["inertiaKg"] == d["mass"]
    assert cfg["payloadKg"] == pytest.approx(999.3375)
    assert cfg["heatKw"] == pytest.approx(2.29353290347)
    assert cfg["ambientC"] == pytest.approx(3.1162188861)
    assert cfg["thermalLoad"] == "station" and cfg["support"] == "inertia"
    assert mission.from_report(p, j, 0)["heatKw"] > cfg["heatKw"]
    for invalid in (-1, True, 1.0, 3, 4):
        with pytest.raises(ValueError):
            mission.from_report(p, j, invalid)
    data["job"]["gridSHA256"] = "f" * 64
    p.write_text(json.dumps(data))
    with pytest.raises(ValueError, match="differ"):
        mission.from_report(p, j, 1)
    with pytest.raises(ValueError, match="Enable"):
        coupled.mechanics(j, 70, {"heatKw": 4})
    assert not mission.battery(lib.design("bwb"))["legs"]


def test_temperature_file_order_and_traction_transfer(aircraft, tmp_path):
    from array import array
    from dataclasses import replace
    from hashlib import sha256

    from scripts.verify_transient import snapshot

    body, base = aircraft
    cfg = dict(base, thermalLoad="station", heatKw=45, steps=3, ambientC=20)
    hot = v.solve(body, cfg)
    n = len(hot.fields["NodeTemp"])
    xyz = np.frombuffer(body.tetra, "<f8", 3 * n, 56).reshape(n, 3)
    count = int.from_bytes(body.tetra[44:48], "little")
    conn = np.frombuffer(body.tetra, "<u4", 4 * count, 56 + 24 * n).reshape(-1, 4)
    points = np.asarray(hot.fields["Points"]).reshape(n, 3)
    assert not np.array_equal(xyz, points)
    mapping = {tuple(x): i for i, x in enumerate(points)}
    values = array("d", (hot.fields["NodeTemp"][mapping[tuple(x)]] for x in xyz))
    frame = v.TemperatureFrame(sha256(body.tetra).hexdigest(), 60, 20, values)
    off = dict(cfg, thermalLoad="off")
    replay = v.solve(body, off, temperature_frame=frame)
    assert replay.stats["heatState"] == "prescribed" and replay.stats["thermalSeconds"] == 60
    assert replay.stats["solidState"] == "converged"
    assert "HeatSource" not in replay.fields and "Cooling" not in replay.fields
    for key in ("NodeTemp", "Temperature", "HeatFlux", "Disp", "Stress", "Load"):
        np.testing.assert_allclose(replay.fields[key], hot.fields[key], rtol=1e-8, atol=1e-8)
    assert all("temperature_C" in r for r, _ in plane.intersect(replay, "y", 0))
    volume, skin = files(replay, tmp_path)
    b, s = meshio.read(volume), meshio.read(skin)
    checks = snapshot(b, s, replay.inputs, (xyz, conn), values, 20)
    assert checks["cauchyMPa"] < 1e-8 and checks["nodalForceL2"] < 1e-7
    with pytest.raises(AssertionError):
        snapshot(b, s, replay.inputs, (xyz, conn), values[::-1], 20)
    with pytest.raises(ValueError, match="temperature frame"):
        v.solve(body, cfg, temperature_frame=frame)
    for bad in (
        replace(frame, tetra_sha256="a" * 64),
        replace(frame, seconds=-2),
        replace(frame, values=values[:-1]),
    ):
        with pytest.raises(ValueError, match="temperature frame"):
            v.solve(body, off, temperature_frame=bad)
    invalid = values[:]
    invalid[0] = float("nan")
    with pytest.raises(v.SolverError):
        v.solve(body, off, temperature_frame=replace(frame, values=invalid))
