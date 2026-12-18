"""Full-grid browser solver, independent of the stored SU2 pressure distributions."""

import csv
import importlib
import json
import struct
from hashlib import sha256
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("wasmtime")
ROOT = Path(__file__).resolve().parents[1]
PKG = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
v = importlib.import_module(PKG + ".creative.volume")
e = importlib.import_module(v.__name__ + ".euler")
surface = importlib.import_module(v.__name__ + ".surface")
BASE = ROOT / "examples/volume"
DATA = BASE / "euler"


@pytest.fixture(scope="module")
def mirror():
    return e.solve(DATA / "body.eg3", mach=0.35, angle=6, sideslip=3)


@pytest.mark.parametrize(
    ("name", "folder"), [("body", "su2"), ("bwb", "custom"), ("crm", "crm"), ("fin", "vertical")]
)
def test_same_faces_and_order_as_solid(name, folder):
    g = e.Grid.read(DATA / (name + ".eg3"))
    assert g.stl == (BASE / folder / "loads.stl").read_bytes()
    assert sha256(g.stl).digest() == (BASE / folder / "loads.tet").read_bytes()[8:40]
    assert np.all(np.linalg.det((x := g.xyz[g.cells])[:, 1:] - x[:, :1]) > 0)


def test_mirror_conserves_and_transfers_to_3d_tetrahedra(mirror, tmp_path):
    s = mirror.stats
    assert s["settled"] and 50 < s["iteration"] < 600
    assert s["pressureGap"] == 0
    for field in ("massError", "energyError", "momentumError", "deltaCL", "deltaCD", "deltaCS"):
        assert 0 <= s[field] < 1e-5
    assert max(s["relative"], s["maximum"]) < 1e-6
    assert s["cl"] == pytest.approx(0.42795815, abs=3e-6)
    assert s["cd"] == pytest.approx(0.22381624, abs=2e-6)
    assert s["nodes"] == 12348 and s["edges"] == 74700 and s["cells"] == 56956
    assert np.all(mirror.data[5] > 0) and np.isfinite(mirror.data).all()
    out = tmp_path / "fresh"
    mirror.write(out, tetra=BASE / "su2/loads.tet")
    record = json.loads((out / "loads.json").read_bytes())
    assert record["pressure"]["solver"] == "Euler 3D"
    assert record["pressure"]["method"] == "roe-mirror"
    assert (out / "flow.vtk").read_bytes().startswith(b"# vtk DataFile Version 3.0")
    assert (
        len(list(csv.reader((out / "history.csv").read_text().splitlines()))) == s["iteration"] + 1
    )
    body = v.Surface.load(
        out / "loads.stl",
        expected=record["geometry"]["sha256"],
        area_m2=record["geometry"]["areaM2"],
        pressure=record["pressure"],
        tetra=out / "loads.tet",
        expected_tetra=record["tetraSha256"],
    )
    r = v.solve(body, record["volume"]["settings"])
    assert r.stats["solverLocal"] == 1
    assert r.stats["maxDispMm"] == pytest.approx(3.31221, abs=1e-4)
    assert r.stats["meanLift"] == pytest.approx(s["cl"], abs=1e-6)
    assert r.stats["meanDrag"] == pytest.approx(s["cd"], abs=1e-6)
    with pytest.raises(ValueError, match="new output"):
        mirror.write(out)


def test_velocity_projection_compared_to_independent_su2_run():
    baseline = json.loads((BASE / "su2/integrals.json").read_bytes())
    r = e.solve(DATA / "body.eg3", mach=0.35, angle=6, sideslip=3, method="projected")
    assert r.stats["settled"]
    assert r.pressure()["method"] == "roe-projected"
    assert r.stats["cl"] == pytest.approx(baseline["CL"], abs=3e-5)
    assert r.stats["cd"] == pytest.approx(baseline["CD"], abs=1e-5)
    # Projection has a discrete reaction distinct from the sampled pressure.
    assert r.stats["momentumError"] < 1e-5 and r.stats["pressureGap"] > 0.2


def test_unsettled_and_invalid_fields_never_export_loads(mirror, tmp_path):
    raw = mirror.grid.data
    trial = e.solve(raw, method="limited", limit=75)
    assert not trial.stats["settled"]
    with pytest.raises(ValueError, match="unconverged"):
        trial.pressure()
    out = tmp_path / "review"
    trial.write(out)
    assert {f.name for f in out.iterdir()} == {"history.csv", "report.json", "flow.vtk"}
    p = mirror.pressure()
    for x in (
        {"method": "roe-muscl"},
        {"pressureGap": 0.01},
        {"relative": 2e-6},
        {"momentumError": 0.01},
        {"massError": float("nan")},
        {"energyError": -1},
    ):
        with pytest.raises(ValueError):
            surface.check_pressure(p | x, len(p["cp"]))
    for x in (
        {"mach": 0.1},
        {"angle": 18},
        {"sideslip": 11},
        {"static_pa": 1},
        {"method": "unknown"},
        {"limit": 0},
    ):
        with pytest.raises(ValueError):
            e.solve(raw, **x)


def test_defective_geometry_rejected_before_flux_evaluation(mirror):
    g = mirror.grid
    with pytest.raises(ValueError, match="header"):
        e.Grid.read(g.data[:-8])
    mismatched = bytearray(g.data)
    mismatched[64] ^= 1
    with pytest.raises(ValueError, match="surface"):
        e.Grid.read(bytes(mismatched))
    # Inverting one tetrahedron must fail the 3D geometry checks in Wasm.
    bad = bytearray(g.data)
    first = 96 + 24 * len(g.xyz)
    a, b = struct.unpack_from("<2I", bad, first)
    struct.pack_into("<2I", bad, first, b, a)
    with pytest.raises(ValueError, match="orientation"):
        e.solve(bytes(bad), limit=1)
    struct.pack_into("<I", bad, first, len(g.xyz))
    with pytest.raises(ValueError, match="index"):
        e.solve(bytes(bad), limit=1)


def test_equilibrium_uses_deformed_wall_and_replays_in_fem(tmp_path):
    pytest.importorskip("scipy")
    eq = importlib.import_module(v.__name__ + ".equilibrium")
    dest = tmp_path / "static"
    result = eq.run(DATA / "body.eg3", BASE / "su2/loads.tet", output=dest, angle=6, sideslip=3)
    assert result["settled"]
    assert len(result["steps"]) == 3
    first, _, end = result["steps"]
    assert first["cl"] > end["cl"]
    assert end["cl"] == pytest.approx(0.42765253, abs=3e-6)
    assert end["maxDispMm"] == pytest.approx(3.305755, abs=0.00001)
    assert end["gapMm"] < 0.00004
    assert 0.99 < end["minFluidJ"] < 1 < end["maxFluidJ"] < 1.01
    assert max(step["forceError"] for step in result["steps"]) < 1e-9
    out = dest / "final"
    data = json.loads((out / "loads.json").read_bytes())
    p = data["pressure"]
    assert p["schema"] == surface.DISPLACED_SCHEMA
    assert all((out / path).stat().st_size > 128 for path in ("solid.vtk", "flow.vtk", "xyz.npy"))
    g = e.Grid.read(DATA / "body.eg3")
    xyz = np.load(out / "xyz.npy", allow_pickle=False)
    np.testing.assert_array_equal(g.xyz[g.far], xyz[g.far])
    wall, first_index = np.unique(g.faces.ravel(), return_index=True)
    assert len(p["motionM"]) == 3 * len(wall)
    ids = g.faces.ravel()[np.sort(first_index)]
    np.testing.assert_allclose(
        g.xyz[ids].astype(np.float32) + np.array(p["motionM"]).reshape(-1, 3),
        xyz[ids],
        atol=1e-13,
        rtol=0,
    )
    body = v.Surface.load(
        out / "loads.stl",
        area_m2=g.area,
        expected=data["geometry"]["sha256"],
        pressure=p,
        tetra=out / "loads.tet",
    )
    solid = v.solve(body, data["volume"]["settings"], budget=384)
    assert solid.stats["maxDispMm"] == pytest.approx(end["maxDispMm"], rel=1e-10)
    with pytest.raises(ValueError):
        surface.check_pressure({**p, "motionM": [float("nan")] * 3}, len(p["cp"]))


def test_equilibrium_refuses_wrong_inputs_and_withholds_unsettled_loads(tmp_path):
    pytest.importorskip("scipy")
    eq = importlib.import_module(v.__name__ + ".equilibrium")
    pair = (DATA / "body.eg3", BASE / "su2/loads.tet")
    for bad in ({"young_gpa": float("nan")}, {"relaxation": 0}, {"updates": 11}):
        with pytest.raises(ValueError):
            eq.run(*pair, **bad)
    dest = tmp_path / "partial"
    audit = eq.run(*pair, angle=6, sideslip=3, updates=1, relaxation=0.75, output=dest)
    assert not audit["settled"] and len(audit["steps"]) == 2
    assert (dest / "coupling.csv").exists()
    assert not (dest / "final").exists()


def test_complete_euler_matrix_and_independent_reference():
    def read(name):
        with (DATA / name).open(encoding="utf-8", newline="") as f:
            return list(csv.DictReader(f))

    comparisons = read("comparison.csv")
    su2 = read("su2.csv")
    cases = {"body35", "bwb35", "crm35", "crm85", "fin85", "fin85p", "fin85n"}
    references = {(r["case"], r["method"]): r for r in su2}
    assert len(comparisons) == len(su2) == len(references) == 21
    assert set(references) == {(k, m) for k in cases for m in e.METHODS}
    for row in comparisons:
        case, method = row["case"], row["method"]
        ref = references.pop((case, method))
        assert row["settled"] == "True" and int(row["iteration"]) <= e.MAX_STEPS
        assert float(row["maxDispMm"]) > 0 and float(row["maxMisesMPa"]) > 0
        assert float(row["relative"]) < 1e-6 and float(row["maximum"]) < 1e-6
        for field in ("massError", "energyError", "momentumError", "deltaCL", "deltaCD", "deltaCS"):
            assert 0 <= float(row[field]) < 1e-5
        assert float(ref["su2LogRho"]) <= -9
        for k in ("CL", "CD", "CMy"):
            assert float(row[k.lower()]) - float(ref["su2" + k]) == pytest.approx(
                float(ref["d" + k]), abs=1e-11
            )
        if method == "projected":
            assert float(row["pressureGap"]) > 0
            assert abs(float(ref["dCL"])) < 1.68e-5 and abs(float(ref["dCD"])) < 1.12e-5
            assert float(ref["cpRms"]) < 1.53e-4
        else:
            assert float(row["pressureGap"]) == 0
    for key in ("fin", "body", "crm", "bwb"):
        steps = read(key + "-coupling.csv")
        assert [int(step["iteration"]) for step in steps] == list(range(len(steps)))
        assert steps[0]["gridSHA256"] == sha256((DATA / (key + ".eg3")).read_bytes()).hexdigest()
        assert all(r["settled"] == "False" and float(r["forceError"]) < 1e-9 for r in steps[:-1])
        last = steps[-1]
        assert last["settled"] == "True" and float(last["forceError"]) < 1e-9
        assert float(last["gapMm"]) <= 0.05 and float(last["relativeL2"]) <= 1e-4
        assert max(float(last[k]) for k in ("deltaCL", "deltaCD", "deltaCMy")) <= 1e-5
        assert all(
            0.2 <= float(r["minFluidJ"]) <= float(r["maxFluidJ"]) <= 5 and float(r["minJ"]) > 0
            for r in steps
        )


def test_two_way_ir_with_skin_and_payload_matches_replay_and_gross_load(tmp_path):
    pytest.importorskip("scipy")
    eq = importlib.import_module(v.__name__ + ".equilibrium")
    structure = {
        "support": "inertia",
        "inertiaKg": 6000,
        "skinThicknessMm": 0.4,
        "payloadKg": 100,
        "payloadLayout": "pair",
        "payloadYPct": 25,
        "payloadRadiusPct": 20,
    }
    dest = tmp_path / "frame"
    result = eq.run(
        DATA / "body.eg3",
        BASE / "su2/loads.tet",
        output=dest,
        angle=6,
        sideslip=3,
        structure=structure,
    )
    assert result["settled"] and len(result["steps"]) == 3
    assert result["support"] == "inertia" and "clampPct" not in result
    assert result["structure"].items() >= structure.items()
    last = result["steps"][-1]
    assert last["maxDispMm"] == pytest.approx(2.779448298, abs=1e-5)
    assert last["cl"] == pytest.approx(0.427821849, abs=1e-6)
    assert last["alphaY"] == pytest.approx(-2.36416123, abs=1e-5)
    for step in result["steps"]:
        assert step["minFluidJ"] > 0.99
        assert step["forceError"] < 1e-9
        assert step["skinMassKg"] == pytest.approx(62.999424448)
        assert step["coreMassKg"] + step["payloadKg"] + step["skinMassKg"] == pytest.approx(6000)
        assert max(step["balanceN"], step["balanceNm"]) < 1e-5
        assert max(step["frameShiftM"], step["frameTwistRad"]) < 1e-10
    out = dest / "final"
    data = json.loads((out / "loads.json").read_bytes())
    assert data["volume"]["settings"].items() >= structure.items()
    body = v.Surface.load(
        out / "loads.stl",
        area_m2=data["geometry"]["areaM2"],
        pressure=data["pressure"],
        tetra=out / "loads.tet",
        expected=data["geometry"]["sha256"],
    )
    solid = v.solve(body, data["volume"]["settings"], budget=384)
    assert solid.stats["fixedNodes"] == 0
    assert json.loads((out / "stats.json").read_bytes()) == solid.stats
    assert json.loads((out / "settings.json").read_bytes()) == solid.inputs
    if importlib.util.find_spec("meshio"):
        from scripts.verify_equilibrium import check

        report = check(dest, DATA / "body.eg3")
        assert report["coefficientError"] < 1e-10
        assert report["machError"] < 2e-6
        assert report["energyRel"] < 1e-9
        assert report["gapMm"] == pytest.approx(last["gapMm"], rel=1e-10)
        with pytest.raises(ValueError, match="grid differs"):
            check(dest, DATA / "fin.eg3")
        assert report["forceRelL2"] < 1.1e-6
        assert report["inertiaRelL2"] < 1e-9
        assert report["appliedRelL2"] < 1e-9
    for field in ("skin", "solid"):
        assert solid.vtk(field) == (out / (field + ".vtk")).read_bytes()
    for key in ("maxDispMm", "skinMisesMPa", "alphaX", "alphaY", "alphaZ", "inertialMassKg"):
        assert solid.stats[key] == pytest.approx(last[key], rel=1e-10)
    f = np.array(solid.fields["Load"]).reshape(-1, 3)
    a = np.array([last["accel" + k] for k in "XYZ"])
    np.testing.assert_allclose(a * 6000, f.sum(0), atol=1e-6, rtol=1e-10)


def test_coupled_mechanics_inputs_checked_before_solver(tmp_path, mirror):
    pytest.importorskip("scipy")
    eq = importlib.import_module(v.__name__ + ".equilibrium")
    for changes in (
        {"law": "finiteJ2"},
        {"support": False},
        {"skinPoisson": 0.49},
        {"pressurePa": 9000},
        {"payloadLayout": "quad"},
        {"steps": 1.5},
        {"support": "inertia", "inertiaKg": 10, "payloadKg": 10},
        [],
        False,
    ):
        with pytest.raises(ValueError):
            eq.run(None, None, structure=changes, output=tmp_path / "invalid")
    assert not (tmp_path / "invalid").exists()
    with pytest.raises(ValueError, match="TET4"):
        mirror.write(tmp_path / "missing", structure={"skinThicknessMm": 2})
    with pytest.raises(ValueError, match="youngGpa"):
        mirror.write(tmp_path / "negative", young_gpa=-2)
    c = importlib.import_module(v.__name__ + ".coupling")
    parse = c.parser().parse_args
    file = BASE / "lifting-body.stl"
    args = [
        "run",
        "--stl",
        str(file),
        "--surface-json",
        str(file.with_suffix(".json")),
        "--set",
        "support=inertia",
        "--set",
        "payloadLayout=pair",
        "--set",
        "payloadKg=100",
        "--set",
        "skinThicknessMm=1",
        "--set",
        "inertiaKg=6000",
    ]
    _, _, opts = c.inputs(parse(args))
    assert opts["support"] == "inertia" and opts["payloadLayout"] == "pair"
    assert opts["inertiaKg"] == 6000 and opts["skinThicknessMm"] == 1
    with pytest.raises(ValueError, match="Payload"):
        c.inputs(parse(args + ["--set", "inertiaKg=95"]))


def test_structure_link_preserves_flight_conditions_but_refuses_unrelated_values():
    settings = importlib.import_module(v.__name__ + ".settings")
    assert settings.elastic_options(None) == {}
    assert settings.elastic_options({"steps": 2.0, "poisson": 0.2}) == {"steps": 2, "poisson": 0.2}
    for value in (
        {"heatKw": 2},
        {"wallLoad": "total"},
        {"cycle": "hold"},
        {"youngGpa": 70},
        {"inertiaKg": -1},
        {"payloadKg": True},
        {"steps": float("inf")},
    ):
        with pytest.raises(ValueError):
            settings.elastic_options(value)


def test_principal_energy_near_identity_keeps_quadratic_terms():
    pytest.importorskip("scipy")
    from scripts.verify_relief import strain_energy

    stretches = np.array([[1.0, 1.0, 1.0], [1.0 + 1e-9, 1.0, 1.0], [1.0, 1.0 - 1e-9, 1.0]])
    mu, lam = 2e10, 3e10
    result = strain_energy(stretches, mu, lam)
    assert result[0] == 0
    increment = stretches.sum(axis=1) - 3
    np.testing.assert_allclose(result[1:], (mu + lam / 2) * increment[1:] ** 2, rtol=1e-6, atol=0)
    with pytest.raises(ValueError, match="principal"):
        strain_energy([[1, 1, 0]], mu, lam)


def test_equilibrium_matrix_complete_and_consistent(tmp_path):
    from scripts.benchmark_equilibrium import CASES, inputs
    from scripts.volume_web import equilibrium_data

    folder = BASE / "equilibrium"
    equilibrium_data(folder, tmp_path)
    records = json.loads((tmp_path / "equilibrium.json").read_bytes())
    assert len(records) == 15 and {r["case"] for r in records} == set(CASES)
    assert sum(r["body"] == "design" for r in records) == 6
    assert sum(r["body"] == "fin" for r in records) == 6
    for row in records:
        recipe = inputs(row["case"])
        assert recipe["flow"] == row["flow"]
        assert recipe["structure"] == row["structure"]
        steps = row["history"]
        assert steps[0]["iteration"] == 0 and 1 <= len(steps) - 1 <= 10
        assert steps[-1]["settled"] and not any(r["settled"] for r in steps[:-1])
        assert all(r["minFluidJ"] >= 0.2 and r["forceError"] < 1e-9 for r in steps)
        assert (row["fixedNodes"] == 0) == (row["structure"]["support"] == "inertia")
        assert row["coefficientError"] < 1e-10
        assert row["forceRelL2"] < 1.1e-6
        assert steps[-1]["gapMm"] <= 0.05 and steps[-1]["relativeL2"] <= 1e-4
    fin = next(x for x in records if x["case"] == "fin85p-pair")
    assert fin["cells"] == 343828 and fin["solidCells"] == 98065
    assert fin["history"][0]["maxDispMm"] == pytest.approx(155.2921, abs=1e-4)
    assert fin["history"][-1]["maxDispMm"] == pytest.approx(142.799965, abs=1e-4)
