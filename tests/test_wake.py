"""Manufactured solutions, moment transfer and imported TET4 nodal forces."""

import importlib
import itertools
import json
from array import array
from dataclasses import replace
from hashlib import sha256
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("scipy")
pytest.importorskip("meshio")
pytest.importorskip("wasmtime")

ROOT = Path(__file__).resolve().parents[1]
lib = importlib.import_module(
    ("iaea" if (ROOT / "iaea").is_dir() else "aircraftplot") + ".creative"
)
V = importlib.import_module(lib.__name__ + ".volume")
W = V.__name__ + ".wake."
mac = importlib.import_module(W + "mac")
solve = importlib.import_module(W + "solver")
sampler = importlib.import_module(W + "measure")
immersed = importlib.import_module(W + "immersed")
study = importlib.import_module(W + "study")
cmd = importlib.import_module(W + "__main__")
check = importlib.import_module("scripts.verify_wake")
af = study.airframe
Mesh = mac.Mesh
Settings = solve.Settings


@pytest.mark.parametrize("quarter", [True, False])
def test_pressure_operator_shows_second_order_and_is_an_orthogonal_projection(quarter):
    errors = []
    for n in [6, 12, 24]:
        m = Mesh(n, 1, 1, 1, quarter)
        x, y, s = np.meshgrid(*m.axes(), indexing="ij", sparse=True)
        k = np.pi * 0.5
        p = np.cos(k * x) * np.cos(k * y) * np.sin(k * (s + 1))
        smooth = m.poisson(-3 * k * k * p)
        errors.append(np.linalg.norm(smooth - p) / np.linalg.norm(p))
        rng = np.random.default_rng(333)
        initial = m.zeros()
        for v in initial:
            v[:] = rng.normal(size=v.shape)
        if quarter:
            initial[0][0] = initial[1][:, 0] = 0
        u = tuple(v.copy() for v in initial)
        m.project(u, 0.003)
        assert np.max(abs(mac.divergence(u, m.h))) < 5e-11
        dot = sum(
            mac.integral((b - a) * a, i, m.h)
            for i, (a, b) in enumerate(zip(u, initial, strict=True))
        )
        assert abs(dot) < 1e-11
        m.subtract_gradient(u, p, 0.003)
        restored = m.project(u, 0.003)
        np.testing.assert_allclose(restored, -p, atol=2e-12)
    assert all(3.95 < a / b < 4.1 for a, b in itertools.pairwise(errors))


def test_viscous_shear_mode_and_transport_conservation():
    """w=cos(pi x) has no convective derivative and zero boundary shear."""
    m = Mesh(9, 1, 1, 2, True)
    u = m.zeros()
    x = m.axes(2)[0]
    u[2][:] = np.cos(np.pi * x)[:, None, None]
    nu = 0.016
    a = mac.transport(u, m.h, nu)
    val = -nu * (2 * np.sin(np.pi * m.h / 2) / m.h) ** 2
    np.testing.assert_allclose(a[2], val * u[2], atol=1e-13)
    assert not a[0].any() and not a[1].any()
    rng = np.random.default_rng(15)
    for q in u:
        q[:] = rng.normal(size=q.shape)
    m.project(u, 0.04)
    b = mac.transport(u, m.h, nu)
    assert mac.integral(b[2], 2, m.h) == pytest.approx(-mac.outgoing(u, m.h), abs=1e-13)


def test_projection_preserves_exact_quarter_solution_and_impulse(tmp_path):
    cfg = Settings(time=0.7, mean=0.21, ramp=0.17)
    m = Mesh(6, 1.5, 1, 2)
    a = solve.solve(m, 0.58, cfg)
    b = solve.solve(replace(m, quarter=False), 0.58, cfg)
    assert a.summary["steps"] == b.summary["steps"]
    for field in (a, b):
        check.field_check(field, 0.58)
        assert field.summary["impulseErrorMax"] < 1e-11
        assert field.summary["netFluxMax"] < 1e-11
    x = np.linspace(-1.5, 1.5, 43)
    for s in (0.0, 0.25, 1.97):
        np.testing.assert_allclose(
            sampler.Probe(a).vector(x, -x / 2, s), sampler.Probe(b).vector(x, -x / 2, s), atol=1e-12
        )
    study.storage.write(tmp_path / "disk", a, cfg, 0.58)
    copy, params, diam = study.storage.read(tmp_path / "disk")
    assert params == cfg and diam == 0.58
    for x, y in zip(copy.velocity, a.velocity, strict=True):
        np.testing.assert_array_equal(x, y)
    with pytest.raises(ValueError, match="outside"):
        sampler.Probe(b).speed(0, 0, 2.1)


def test_normalized_paper_data_and_visible_vertices():
    cases = sampler.CASES
    assert len(cases) == 6
    assert cases["mavic3e"]["massKg"] == 0.958
    assert cases["matrice300"]["median"][0] == [0.0, 1.230]
    assert cases["kolibri"]["stations"][-1] == [14.407, 1.574, 0.519]
    assert [
        sum(len(c.get(k, ())) for c in cases.values()) for k in ("offset", "median", "stations")
    ] == [18, 63, 27]
    for s in (2.5, 3.0, 8.5, 15.0):
        peak = sampler.jet(s)
        assert sampler.jet(s, 0.07668 * (s + 5.817)) == pytest.approx(peak / 2)
    with pytest.raises(ValueError, match="2.5"):
        sampler.jet(2.49)
    with pytest.raises(ValueError, match="overlapping"):
        solve.disks(Mesh(), 0.8)
    with pytest.raises(ValueError, match="grid|cells"):
        Mesh(64, 9, 6, 16)


def test_small_study_cli_and_no_extrapolation(tmp_path):
    out = tmp_path / "trial"
    cmd.main(
        [
            str(out),
            "--case",
            "offboard1",
            "--time",
            "1",
            "--mean",
            "0.2",
            "--grid",
            "6",
            "--radius",
            "1.5",
            "--upstream",
            "1",
            "--depth",
            "3.5",
        ]
    )
    data = json.loads((out / "experiment.json").read_text())
    assert len(data["models"]) == 2
    a, b = data["models"]
    assert a["axis3MS"] / b["axis3MS"] == pytest.approx(6.66 / 9.66)
    assert a["errors"]["profile"]["cfd"]["n"] == 8
    assert b["errors"]["center"]["cfd"]["n"] == 2
    assert (out / "offboard2.vtk").read_bytes().startswith(b"# vtk DataFile Version")
    with pytest.raises(SystemExit):
        cmd.main([str(out), "--case", "offboard1"])
    with pytest.raises(SystemExit):
        cmd.main([str(tmp_path / "missing"), "--id", "bwb"])


@pytest.fixture(scope="module")
def fixture():
    key = "w80798339"
    d = lib.design(key)
    m = Mesh(7, 1.5, 1, 2, False)
    pair, body, field = af.frame(d, m, Settings(time=1.5, mean=0.3))
    info, reaction, pull = af.setup(d, pair, body, field)
    return key, d, pair, body, field, info, reaction, pull


def test_immersed_load_is_adjoint_and_preserves_first_moments(fixture):
    _key, d, pair, body, f, info, down, pull = fixture
    check.field_check(f, body.plan.ratio, body)
    np.testing.assert_allclose(body.hubs.T @ body.xyz[:, :2], body.plan.hubs[:, :2], atol=1e-12)
    np.testing.assert_allclose(body.hubs.sum(0), 1)
    assert min(body.hubs.ravel()) >= 0
    assert (down + pull)[:, 2].sum() == pytest.approx(d["mass"] * 9.80665)
    assert info["power"]["baselineW"] == pytest.approx(lib.analyze(d)["hoverKw"] * 1e3, rel=1e-6)
    assert info["balance"]["dissipatedW"] > 0
    with pytest.raises(ValueError, match="full domain"):
        immersed.Immersed(replace(body.mesh, quarter=True), body.plan, pair.tetra)
    with pytest.raises(ValueError, match="four-axis"):
        immersed.Plan.of(lib.design("bwb"))


def test_nodal_load_reorders_and_combines_with_actual_temperature(fixture, tmp_path):
    key, d, pair, _, _, info, down, pull = fixture
    cfg, selection = af.select(pair, key, d, info)
    assert selection.state == "ok"
    assert cfg["segments"][0]["powerKw"] * 1000 == pytest.approx(info["power"]["adjustedW"])
    forces = study.response.forces(pair, down, pull)
    result = study.response.equilibrium(pair, selection, forces)
    assert (
        result.stats["nodalLoadSHA256"]
        == sha256(np.asarray(down + pull, dtype="<f8").tobytes()).hexdigest()
    )
    assert result.stats["thermalSeconds"] == 300 and result.stats["minJ"] > 0
    vtk = tmp_path / "case.vtk"
    vtk.write_bytes(result.vtk("solid"))
    check.structure(vtk, result, pair.tetra, down + pull, selection.history.frames[2][1])
    for invalid in (
        replace(forces, tetra_sha256="0" * 64),
        replace(forces, values=array("d", [1.0])),
        replace(forces, values=array("d", [float("nan")] * len(forces.values))),
    ):
        with pytest.raises(ValueError, match="finite nodal load"):
            study.response.equilibrium(pair, selection, invalid, heat=False)
    with pytest.raises(ValueError, match="finite nodal load"):
        V.solve(lib.design("box"), {"mode": "solid"}, nodal_load=forces)


def test_wake_cache_verifies_input_and_continuity(fixture, tmp_path):
    key, design, pair, body, f, info, _, _ = fixture
    cfg = Settings(time=1.5, mean=0.3)
    src = tmp_path / "field"
    study.storage.write(src, f, cfg, body.plan.ratio)
    (tmp_path / "loads.tet").write_bytes(pair.tetra)
    study.fields.save(tmp_path / "airframe.json", info)
    with pytest.raises(ValueError, match="resistance"):
        study.aircraft(
            tmp_path / "changed", key, design, grid=body.mesh, settings=cfg, penalty=20, source=src
        )
    with pytest.raises(ValueError, match="battery-powered"):
        study.aircraft(tmp_path / "fuel", key, design | {"energy": "fuel"})
    with pytest.raises(ValueError, match="ramp"):
        study.aircraft(tmp_path / "start", key, design, settings=Settings(time=2, mean=2))
    bad = tuple(v.copy() for v in f.velocity)
    bad[0][1, 3, 2] += 1
    path = tmp_path / "bad"
    study.storage.write(path, replace(f, velocity=bad), cfg, body.plan.ratio)
    with pytest.raises(ValueError, match="Invalid"):
        study.storage.read(path)


def test_browser_replay_restores_solver_parameters_only():
    live = {
        "schema": "aero-live-wake/1",
        "settings": {"resolution": 8, "viscosity": 0.03, "penalty": 120},
        "power": {"adjustedW": -1},
    }
    assert cmd.replay({}) == {}
    assert cmd.replay({"wake": live}) == {"grid": 8, "nu": 0.03, "penalty": 120}
    material = {"law": "finiteJ2", "youngGpa": 35, "alphaMicro": 12, "yieldMpa": 1.5}
    options = cmd.replay({"wake": live | {"solid": material}})
    assert options["law"] == "finiteJ2" and options["young"] == 35 and options["yield_mpa"] == 1.5
    for invalid in [
        live | {"solid": material | {"yieldMpa": -1}},
        live | {"solid": material | {"youngGpa": True}},
        None,
        {},
        live | {"schema": "other"},
        live | {"settings": {"resolution": True}},
    ]:
        with pytest.raises(ValueError):
            cmd.replay({"wake": invalid})


def test_edited_airframe_cli_reuses_only_the_flow_and_rejects_stale_geometry(fixture, tmp_path):
    key, design, pair, body, flow, info, _, _ = fixture
    src = tmp_path / "field"
    study.storage.write(src, flow, Settings(time=1.5, mean=0.3), body.plan.ratio)
    study.fields.save(tmp_path / "airframe.json", info)
    (tmp_path / "loads.tet").write_bytes(pair.tetra)
    args = [
        "--grid",
        "7",
        "--radius",
        "1.5",
        "--upstream",
        "1",
        "--depth",
        "2",
        "--time",
        "1.5",
        "--mean",
        "0.3",
        "--reuse",
        str(src),
    ]
    path = tmp_path / "custom.json"
    edited = design | {"mass": design["mass"] * 1.04}
    study.fields.save(path, {"schema": "aero-design/1", "id": key, "design": edited})
    dest = tmp_path / "results"
    cmd.main([str(dest), "--input", str(path), "--law", "finiteJ2", "--yield-mpa", "0.1", *args])
    data = json.loads((dest / "airframe.json").read_bytes())
    assert data["design"] == edited
    assert data["material"]["steps"] == 6
    assert data["packs"]["compact"]["response"]["combined"]["maxPlasticPct"] > 0
    assert data["power"]["adjustedW"] == pytest.approx(info["power"]["adjustedW"] * 1.04**1.5)
    assert data["balance"]["weightN"] == pytest.approx(edited["mass"] * 9.80665)
    assert (dest / "compact/combined.vtk").is_file()
    assert (dest / "loads.tet").read_bytes() == pair.tetra
    assert len((dest / "loads.bin").read_bytes()) == 24 * data["nodes"]
    other = tmp_path / "stale"
    edited["diameter"] *= 0.95
    study.fields.save(path, {"schema": "aero-design/1", "id": key, "design": edited})
    with pytest.raises(SystemExit):
        cmd.main([str(other), "--input", str(path), *args])
    assert not other.exists()


def test_yield_in_the_imported_force_and_temperature_case(fixture):
    key, design, pair, _, _, info, down, pull = fixture
    _, selected = af.select(pair, key, design, info)
    forces = study.response.forces(pair, down, pull)
    r = study.response.equilibrium(
        pair,
        selected,
        forces,
        law="finiteJ2",
        steps=6,
        young=70,
        yield_mpa=0.1,
        alpha_micro=23,
        hardening_gpa=1,
    )
    assert r.stats["minJ"] > 0.99
    assert r.stats["maxPlasticPct"] > 0
    assert r.stats["dissipatedJ"] > 0


@pytest.mark.parametrize("include_body", [True, False])
def test_device_tridiagonal_projection_and_loads_match_scipy(fixture, include_body):
    device = importlib.import_module(W + "device")
    _, _, _, b, f, _, _, _ = fixture
    opts = Settings(time=1.5, mean=0.3)
    if not include_body:
        b = None
        opts = Settings(time=2.7, mean=0.5, upwind=0.3, viscosity=0.022, ramp=0.0)
        f = solve.solve(Mesh(6, 2, 1, 3.5, False), 0.584, opts)
    diameter = b.plan.ratio if include_body else 0.584
    out = device.run(f.mesh, diameter, opts, b)
    for what in ("velocity", "last"):
        for x, y in zip(out[what], getattr(f, what), strict=True):
            np.testing.assert_allclose(x, y, rtol=0, atol=3e-11)
    np.testing.assert_allclose(out["source"], f.source, rtol=0, atol=2e-12)
    np.testing.assert_allclose(out["pressure"], f.pressure, rtol=0, atol=2e-10)
    if b:
        np.testing.assert_allclose(out["reactions"], b.reactions(f.velocity), atol=1e-11)
    s = out["summary"]
    assert s[1] == f.summary["steps"]
    assert max(s[5:8]) < 1e-11
    assert s[15] == pytest.approx(f.summary["diskSpeed"], abs=1e-11)
    assert s[21] < 1e-11
    with pytest.raises(ValueError, match="code"):
        device.run(Mesh(16, 3, 2, 6, False), 0.5, opts)
