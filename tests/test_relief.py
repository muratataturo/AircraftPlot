"""Six free rigid motions and mass-proportional forces without physical clamps."""

import importlib
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("wasmtime")
ROOT = Path(__file__).resolve().parents[1]
PKG = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
creative = importlib.import_module(PKG + ".creative")
v = importlib.import_module(creative.__name__ + ".volume")


def bar(n, large=0):
    k = v.Kernel()
    k.call("block", n, 2, 2, 0.5)
    k.call("relief_set", 0.0, 2700.0, 0.0, 0.5, 0.0, 0.5, 0.1, 0)
    k.call("fem_init", 1e8, 0.0, 0.4, 0.12, 5e4, 0.0, 3, large, 2, 1e-9)
    return k


@pytest.mark.parametrize("n", (2, 4, 9, 15))
def test_end_loaded_bar(n):
    # Area 1 m^2. In the accelerating frame each element has mean
    # axial stress F times its midpoint divided by the free bar length.
    k = bar(n)
    while k.call("fem_next"):
        pass
    a = k.info()
    assert a["newton"] == 2
    assert a["fixedNodes"] == 0 and a["dofs"] == 3 * a["nodes"]
    assert a["inertialMassKg"] == pytest.approx(2700 * n / 2)
    assert a["accelX"] == pytest.approx(5e4 / (2700 * n / 2))
    assert abs(a["inertiaFx"] + 5e4) < 1e-7
    nn = int(a["nodes"])
    x = np.array(k.read(a["ptrPoints"], "d", nn * 3)).reshape(nn, 3)
    u = np.array(k.read(a["ptrDisp"], "d", nn * 3)).reshape(nn, 3)
    mass = np.array(k.read(a["ptrNodalMass"], "d", nn))
    elements = np.array(k.read(a["ptrHex"], "i", n * 4 * 8)).reshape(-1, 8)
    stress = np.array(k.read(a["ptrStress"], "d", n * 4 * 6)).reshape(-1, 6)
    length = 0.5 * n
    exact = 5e4 / 1e8 * x[:, 0] ** 2 / (2 * length)
    assert np.abs(stress[:, 1:]).max() < 1e-11
    np.testing.assert_allclose(
        stress[:, 0], 0.05 * x[elements, 0].mean(axis=1) / length, atol=1e-12
    )
    np.testing.assert_allclose(u[:, 0], exact - np.average(exact, weights=mass), atol=1e-13)
    assert np.abs(u[:, 1:]).max() < 1e-13
    assert a["frameShiftM"] < 1e-14 and a["frameTwistRad"] < 1e-14


@pytest.mark.parametrize("large", (0, 1))
def test_rigid_acceleration_causes_no_strain(large):
    k = bar(6, large)
    a = k.info()
    n = int(a["nodes"])
    x = np.array(k.read(a["ptrPoints"], "d", n * 3)).reshape(n, 3)
    weights = np.bincount(k.read(a["ptrHex"], "i", 6 * 4 * 8)) * 2700 * 0.5**3 / 8
    center = np.average(x, axis=0, weights=weights)
    omega_dot = np.array([0.3, -0.2, 0.6])
    accel = np.array([1, 4, -9.0])
    load = weights[:, None] * (accel + np.cross(omega_dot, x - center))
    k.memory.write(k.store, load.astype("<f8").tobytes(), int(a["ptrLoad"]))
    while k.call("fem_next"):
        pass
    a = k.info()
    np.testing.assert_allclose([a["alpha" + i] for i in "XYZ"], omega_dot, atol=1e-13)
    np.testing.assert_allclose([a["accel" + i] for i in "XYZ"], accel, atol=1e-13)
    assert a["maxDispMm"] == a["maxMisesMPa"] == a["newton"] == 0
    assert a["relative"] < 1e-12


def check_wrench(r):
    a, f = r.stats, r.fields
    x, u, F, I = (np.array(f[k]).reshape(-1, 3) for k in ("Points", "Disp", "Load", "Inertia"))
    m = np.asarray(f["NodalMass"])
    assert np.min(m) > 0 and not any(f["Held"]) and not any(f["Reaction"])
    r0 = x - np.average(x, axis=0, weights=m)
    current = x + u if r.inputs["law"] in ("neo", "finiteJ2") else x
    arm = current - np.average(current, axis=0, weights=m)
    acceleration = a["loadFactor"] * F.sum(axis=0) / m.sum()
    tensor = np.eye(3) * np.einsum("i,ij,ij->", m, arm, arm) - (m[:, None] * arm).T @ arm
    alpha = np.linalg.solve(tensor, a["loadFactor"] * np.cross(arm, F).sum(axis=0))
    np.testing.assert_allclose(
        I, -m[:, None] * (acceleration + np.cross(alpha, arm)), rtol=1e-9, atol=1e-8
    )
    np.testing.assert_allclose(m @ u, 0, atol=1e-8)
    np.testing.assert_allclose(m @ np.cross(r0, u), 0, atol=1e-8)
    w = a["loadFactor"] * F + I
    np.testing.assert_allclose(w.sum(axis=0), 0, atol=1e-6)
    np.testing.assert_allclose(np.cross(arm, w).sum(axis=0), 0, atol=2e-5)
    assert a["relative"] <= r.inputs["tolerance"]


@pytest.mark.parametrize("law", ("linear", "neo", "j2", "finiteJ2"))
def test_mass_frame_and_load(law):
    d = creative.design("box")
    s = {
        "resolution": 24,
        "biasPct": 25,
        "steps": 2,
        "law": law,
        "support": "inertia",
        "payloadKg": 1000,
        "payloadLayout": "pair",
        "payloadYPct": 30,
        "payloadRadiusPct": 24,
    }
    a = v.solve(d, s)
    check_wrench(a)
    assert sum(a.fields["NodalMass"]) == pytest.approx(d["mass"])
    assert sum(a.fields["Payload"]) == pytest.approx(1000)
    assert a.stats["coreMassKg"] == pytest.approx(d["mass"] - 1000)
    assert a.stats["accelZ"] == pytest.approx(9.80665 * 2)
    assert b"SCALARS nodal_mass_kg" in a.vtk("solid")
    b = v.solve(d, dict(s, clampPct=4, mountPct=93))
    assert a.fields["Disp"] == b.fields["Disp"]


def test_invalid_mass_regions_and_nonpositive_core():
    d = creative.design("box")
    s = {"resolution": 24, "steps": 1, "support": "inertia", "payloadKg": 300}
    with pytest.raises(v.SolverError, match="greater"):
        v.solve(d, dict(s, inertiaKg=275))
    with pytest.raises(v.SolverError, match="four nodes"):
        v.solve(d, dict(s, payloadXPct=0, payloadYPct=100, payloadZPct=0, payloadRadiusPct=1))


@pytest.mark.parametrize("law", ("j2", "finiteJ2"))
def test_inertia_unloading_updates_all_steps(law):
    records = []
    r = v.solve(
        creative.design("box"),
        {
            "support": "inertia",
            "law": law,
            "cycle": "unload",
            "gLoad": 4,
            "steps": 5,
            "resolution": 24,
            "yieldMpa": 0.05,
        },
        on_equilibrium=records.append,
    )
    assert len(records) == 10
    for i, stage in enumerate(records, 1):
        check_wrench(stage)
        assert stage.stats["accelZ"] == pytest.approx(4 * 9.80665 * min(i, 10 - i) / 5)
    check_wrench(r)
    assert not any(r.fields["Inertia"])
    assert r.stats["dissipatedJ"] > 0 and r.stats["maxPlasticPct"] > 0
    assert 0 < r.stats["maxDispMm"] < r.stats["atLoadMm"]


def test_free_body_heat_and_pressure():
    d = creative.design("box")
    thermal = v.solve(d, {"mode": "heat", "support": "inertia", "source": "wing", "resolution": 24})
    check_wrench(thermal)
    assert not any(thermal.fields["Inertia"]) and thermal.stats["maxMisesMPa"] > 0
    flow = v.solve(d, {"mode": "coupled", "support": "inertia", "lengths": 0.75, "resolution": 24})
    check_wrench(flow)
    assert abs(flow.stats["accelZ"]) > 0


def test_reference_mass_matrix():
    import csv
    import json

    base = ROOT / "examples/volume/relief"

    def load(name):
        with (base / (name + ".csv")).open(encoding="utf-8-sig", newline="") as stream:
            return list(csv.DictReader(stream))

    recipes = json.loads((base / "recipes.json").read_bytes())
    rows = load("comparison")
    checks = load("checks")
    cuts = load("sections")
    assert len(rows) == len(checks) == len(recipes) == 12 and len(cuts) == 984
    assert set(recipes) == {
        level + "-" + study
        for level in ("original", "scaled")
        for study in ("held", "uniform", "left", "fuselage", "both", "right")
    }
    for row, check in zip(rows, checks, strict=True):
        k = row["name"]
        assert k == check["name"]
        assert int(float(row["fixedNodes"])) == (2167 if row["code"] == "held" else 0)
        assert v.settings(recipes[k])["pressurePa"] == float(row["pressurePa"])
        assert float(row["minJ"]) > 0 and float(row["relative"]) < 1e-6
        assert float(check["forceRelL2"]) < 8e-7
        assert float(check["stressRelL2"]) < 1e-7
        assert float(check["energyRel"]) < 5e-7
        assert (
            len(bytes.fromhex(check["skinSHA256"]))
            == len(bytes.fromhex(check["solidSHA256"]))
            == 32
        )
        channels = {(c["side"], int(c["etaPct"])) for c in cuts if c["name"] == k}
        assert channels == {
            (side, station) for side in ("left", "right") for station in (*range(20, 100, 2), 99)
        }
        if row["support"] == "clamp":
            assert not row["inertialMassKg"]
            continue
        assert float(check["forceRelL2"]) < 7e-8
        assert float(check["inertiaRelL2"]) < 1e-7
        m = float(row["inertialMassKg"])
        assert m == pytest.approx(233000)
        assert sum(
            float(row[a]) for a in ("skinMassKg", "payloadKg", "coreMassKg")
        ) == pytest.approx(m)
        assert float(row["leftMassKg"]) + float(row["rightMassKg"]) == pytest.approx(
            float(row["payloadKg"])
        )
        assert float(row["leftInertiaZ_N"]) + float(row["rightInertiaZ_N"]) == pytest.approx(
            -float(row["fz"])
        )
        for axis in "XYZ":
            assert float(row["accel" + axis]) * m == pytest.approx(float(row["f" + axis.lower()]))
        assert float(row["balanceN"]) < 1e-5 and float(row["balanceNm"]) < 1e-4
