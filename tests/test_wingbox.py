"""Analytic and finite-difference checks independent of NASA source availability."""

from importlib import import_module
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("scipy")
ROOT = Path(__file__).parents[1]
PKG = ("iaea" if (ROOT / "iaea").is_dir() else "aircraftplot") + ".creative.volume.wingbox."
deck = import_module(PKG + "deck")
frame = import_module(PKG + "frame")
loading = import_module(PKG + "loading")
report = import_module(PKG + "report")


def test_only_the_published_nasa_deck_is_supported(tmp_path):
    p = tmp_path / "desk.bdf"
    p.write_text("GRID        1")
    with pytest.raises(ValueError, match="unmodified"):
        deck.load(p)
    assert deck.number("-1.324-5") == pytest.approx(-1.324e-5)
    assert deck.number("3.2E-4") == pytest.approx(0.00032)
    assert deck.number(".01+2") == pytest.approx(1.0)


def test_rigid_end_offset_derivatives():
    from scipy.spatial.transform import Rotation

    rng = np.random.default_rng(820)
    r = rng.normal(size=(24, 3))
    r[0] = 0.0
    r[1] *= 1e-10
    r[2:] *= np.linspace(0.01, 3.12, len(r) - 2)[:, None] / np.linalg.norm(r[2:], axis=1)[:, None]
    f, w = rng.normal(size=(2, len(r), 3))
    delta, j = frame.offsets(r, w)
    np.testing.assert_allclose(delta + w, Rotation.from_rotvec(r).apply(w), atol=3e-14)
    H = frame.offsets(r, w, f)
    np.testing.assert_allclose(H, H.transpose(0, 2, 1), atol=1e-13)
    for direction in np.eye(3):
        a, A = frame.offsets(r + 1e-6 * direction, w)
        b, B = frame.offsets(r - 1e-6 * direction, w)
        np.testing.assert_allclose((a - b) / 2e-6, j @ direction, atol=3e-9)
        diff = np.einsum("ni,nij->nj", f, (A - B) / 2e-6)
        np.testing.assert_allclose(diff, H @ direction, atol=1e-8)


def test_wingbox_mapping_preserves_rigid_virtual_work():
    rng = np.random.default_rng(42)
    x = rng.random((100, 3))
    points = rng.random((20, 3)) + 1.4
    load = rng.normal(size=(20, 3)) * 1e3
    f, meta = loading.distribute(x, points, load, neighbors=32)
    assert meta["errorN"] < 1e-8 and meta["errorNm"] < 1e-8
    axis, shift = rng.normal(size=(2, 3))
    assert (f * (np.cross(axis, x) + shift)).sum() == pytest.approx(
        (load * (np.cross(axis, points) + shift)).sum(), abs=1e-8
    )
    with pytest.raises(ValueError):
        loading.distribute(np.c_[np.arange(100), np.zeros((100, 2))], points, load)


def test_membrane_resultant_patch():
    x = np.array([[-1.0, -0.5, 0.0], [1.0, -0.5, 0.0], [1.0, 0.5, 0.0], [-1.0, 0.5, 0.0]])
    f = np.array([[-0.5, 0.0, 0.0], [0.5, 0.0, 0.0], [0.5, 0.0, 0.0], [-0.5, 0.0, 0.0]])
    assert report.membrane(x, f, 0.02) == pytest.approx(50.0)
    # Transverse forces give no in-plane work.
    assert report.membrane(x, f[:, [2, 1, 0]], 0.02) == 0.0


def panel():
    pytest.importorskip("pyfe3d")

    def group(index, prop, nodes):
        return deck.Elements(
            np.array([index]), np.array([prop]), np.array([nodes], dtype="i"), np.array([0])
        )

    xyz = np.array(
        [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [1.0, 1.0, 0.0], [0.0, 1.0, 0.0], [1.5, 0.5, 0.01]]
    )
    return import_module(PKG + "shell").Model(
        deck.Deck(
            np.arange(5),
            xyz,
            {1: (70e9, 27e9, 0.3)},
            {16: (1, 0.02)},
            {30: (1, 0.001, 1e-8, 2e-8, 1e-8)},
            [group(1, 16, [0, 1, 2, 3]), group(2, 16, [1, 4, 2]), group(3, 30, [1, 2])],
            np.array([[1.0, 0.0, 0.0]]),
            np.array([[[0.0, 0.0, 0.12], [0.0, 0.0, 0.12]]]),
            np.zeros((5, 6)),
            np.zeros((5, 6), dtype=bool),
        )
    )


def test_eccentric_beam_and_shell_invariant_to_finite_rotation():
    from scipy.spatial.transform import Rotation

    model = panel()
    r = np.array([0.2, -0.7, 0.3])
    d = model.deck
    u = np.zeros_like(d.force)
    u[:, :3] = Rotation.from_rotvec(r).apply(d.x) - d.x + np.array([0.2, 0.4, -0.1])
    u[:, 3:] = r
    f = model.assemble(u, False)
    np.testing.assert_allclose(f, 0.0, atol=3e-6)


def test_assembled_shell_and_offset_beam_tangent():
    model = panel()
    rng = np.random.default_rng(120)
    u = rng.normal(size=(5, 6)) * 0.005
    v = rng.normal(size=u.shape)
    f, k = model.assemble(u)
    p, q = model.assemble(u + 1e-6 * v, False), model.assemble(u - 1e-6 * v, False)
    expected = (p - q).ravel() / 2e-6
    assert np.linalg.norm(k @ v.ravel() - expected) < 2e-8 * np.linalg.norm(expected)
    assert np.max(abs(k - k.T)) < 2e-12 * np.max(abs(k))
    assert np.isfinite(f).all()


def test_tunnel_timoshenko_with_end_moment_and_axial_torsion():
    """Closed-form cantilever. The weak axis follows the global +z direction."""
    module = import_module(PKG.removesuffix("wingbox.") + "tunnel")
    length = 2.35
    ea, ei1, ei2, gj = 2e7, 4e3, 8e3, 1e3
    q = module.Beam(
        np.array([[0.0, 0.0, 0.0], [length, 0.0, 0.0]]),
        np.zeros((1, 2, 3)),
        np.array([[ea, ei1, ei2, gj]]),
        np.array([[length, -0.5, 0.0]]),
        np.array([[length, 0.5, 0.0]]),
    )
    f = np.zeros((2, 6))
    f[-1] = [200.0, 34.0, 27.0, 9.0, -17.0, 11.0]
    u, a = module.solve(q, f)
    assert a["energyError"] < 1e-10
    assert u[1, 0] == pytest.approx(200 * length / ea)
    assert u[1, 3] == pytest.approx(9 * length / gj)
    for i, p, m, ei in ((2, 27, 17, ei1), (1, 34, 11, ei2)):
        displacement = p * length**3 / (3 * ei) + m * length**2 / (2 * ei) + p * length / ea
        assert u[1, i] == pytest.approx(displacement)
    # The external loads are offset by a rigid arm under an arbitrary 3D rotation.
    from scipy.spatial.transform import Rotation

    arm = np.array([0.14, -0.23, 0.28])
    q.offsets[:] = arm
    u, a = module.solve(q, f)
    assert a["energyError"] < 1e-10
    x = q.points
    rot = Rotation.from_rotvec([0, 0, 0.84]).as_matrix()
    q.points = x @ rot.T
    q.offsets[:] = arm @ rot.T
    z, _ = module.solve(q, f.reshape(-1, 3).dot(rot.T).reshape(2, 6))
    np.testing.assert_allclose(z.reshape(-1, 3), u.reshape(-1, 3) @ rot.T, atol=1e-11)


def test_tunnel_twist_independent_measurements_and_stiffness():
    import csv

    tunnel = ROOT / "examples/volume/tunnel"

    def records(name):
        with (tunnel / name).open(encoding="utf-8-sig", newline="") as f:
            return list(csv.DictReader(f))

    cases = records("verification.csv")
    tables = records("twist.csv")
    readings = records("readings.csv")
    forces = records("resultants.csv")
    assert (len(cases), len(tables), len(readings), len(forces)) == (5, 30, 13, 85)
    module = import_module(PKG.removesuffix("wingbox.") + "tunnel")
    for ref in cases:
        key = ref["case"]
        assert ref["deckSHA256"] == module.SOURCE
        assert float(ref["energyError"]) < 1e-9
        assert float(ref["freeResidual"]) < 1e-9
        assert float(ref["forceErrorLbf"]) < 1e-7
        assert float(ref["momentErrorLbfIn"]) < 1e-7
        assert float(ref["complianceErrorDeg"]) < 1e-7
        runs = [r for r in readings if r["case"] == key]
        assert len(runs) == (1 if key == "tail-87" else 3)
        assert [int(r["grid"]) for r in forces if r["case"] == key] == list(range(1, 18))
        rows = [r for r in tables if r["case"] == key]
        errors = []
        for i, (eta, r) in enumerate(zip(module.STATIONS, rows, strict=True), 1):
            assert float(r["eta"]) == eta
            measured = [float(v[f"THETA{i}"]) for v in runs]
            assert float(r["measuredDeg"]) == pytest.approx(np.mean(measured))
            assert float(r["minimumDeg"]) == min(measured)
            assert float(r["maximumDeg"]) == max(measured)
            assert float(r["qPsf"]) == pytest.approx(np.mean([float(v["QWALL"]) for v in runs]))
            e = float(r["calculatedDeg"]) - float(r["measuredDeg"])
            assert float(r["errorDeg"]) == pytest.approx(e)
            if eta:
                errors.append(e)
        assert float(ref["rmseDeg"]) == pytest.approx(np.sqrt(np.mean(np.square(errors))))
        assert float(ref["maxAbsErrorDeg"]) == pytest.approx(max(map(abs, errors)))
        assert float(ref["rmseDeg"]) < 0.21


def test_six_published_shell_and_beam_states():
    import csv
    import gzip
    import json
    from hashlib import sha256

    from scripts.pack_wingbox import CASES, MODES, inspect

    folder = ROOT / "examples/volume/wingbox"
    external = folder.parent / "rans" / "rans.json"
    with (folder / "checks.csv").open(encoding="utf-8-sig") as stream:
        checks = {v["test"]: v for v in csv.DictReader(stream)}
    assert set(checks) == {"steps", "shear", "support24", "support96"}
    assert float(checks["steps"]["relativeL2"]) < 1e-6
    assert float(checks["shear"]["relativeL2"]) < 1e-4
    for key in CASES:
        r = json.loads((folder / (key + ".json")).read_bytes())
        assert r["memberSHA256"] == deck.DIGEST and r["fixed"] == 476
        assert r["offsetBars"] == 4439 and r["dofs"] == 83148
        inputs = r["loading"]
        if key == "gvw":
            assert inputs == {"source": "GVW", "subcase": 2, "SPC": 2, "LOAD": 3}
            assert r["results"]["linear"]["maxDispM"] == pytest.approx(4.048324, abs=2e-6)
            assert r["results"]["nonlinear"]["maxDispM"] == pytest.approx(3.89516, abs=2e-6)
        else:
            assert inputs["inputSHA256"] == sha256(external.read_bytes()).hexdigest()
            assert inputs["errorNm"] < 1e-5 and inputs["errorN"] < 1e-5
            assert inputs["wallLoad"] == ("total" if key == "viscous" else "pressure")
            assert inputs["neighbors"] == 48
        table = None
        same = None
        for law in MODES:
            with gzip.open(folder / (key + "-" + law + ".vtk.gz")) as h:
                raw = h.read()
            audit = inspect(raw, r, law)
            assert audit["sha256"] == r["files"][law + ".vtk"]
            assert same in (None, audit["inputSHA256"])
            same = audit["inputSHA256"]
            with gzip.open(folder / (key + "-" + law + "-nodes.csv.gz")) as h:
                rows = h.read()
            assert sha256(rows).hexdigest() == r["files"][law + "-nodes.csv"]
            import io

            vals = np.loadtxt(io.BytesIO(rows), delimiter=",", skiprows=1)
            assert vals.shape == (13858, 16)
            if table is not None:
                np.testing.assert_array_equal(vals[:, :4], table[:, :4])
                np.testing.assert_array_equal(vals[:, 10:13], table[:, 10:13])
            table = vals
            n = r["nodes"]
            for i, k in enumerate(
                ("points", "displacement_m", "rotation_rad", "applied_N", "reaction_N")
            ):
                x = np.frombuffer(raw, ">f8", count=3 * n, offset=audit["offsets"][k]).reshape(
                    -1, 3
                )
                np.testing.assert_array_equal(vals[:, 1 + 3 * i : 4 + 3 * i], x)
            accepted = r["results"][law]
            assert accepted["relativeResidual"] <= 1e-6
            assert accepted["relativeForce"] < 2e-6 and accepted["relativeMoment"] < 2e-6
            assert accepted["strainEnergyJ"] == pytest.approx(
                sum(accepted["energyByComponentJ"].values()), rel=2e-12
            )
            if law == "nonlinear":
                assert accepted["increments"][-1]["factor"] == 1
                assert all(v["relativeResidual"] <= 1e-6 for v in accepted["increments"])


def test_tunnel_custom_loads_and_invalid_inputs(tmp_path):
    import csv

    module = import_module(PKG.removesuffix("wingbox.") + "tunnel")
    path = ROOT / "examples/volume/tunnel/resultants.csv"
    f = module.nodal_loads(path, "tail85")
    assert f.shape == (17, 6)
    assert f[:, 2].sum() == pytest.approx(852.609128, abs=1e-5)
    with pytest.raises(ValueError, match="complete"):
        module.nodal_loads(path, "missing")
    with pytest.raises(ValueError, match="original"):
        module.read(path)
    with path.open(encoding="utf-8-sig", newline="") as stream:
        lines = list(csv.reader(stream))
    target = tmp_path / "custom.csv"
    with target.open("w", newline="") as stream:
        csv.writer(stream).writerows(lines + [lines[1]])
    with pytest.raises(ValueError, match="single load"):
        module.nodal_loads(target, "tail85")
    lines[2][4] = "nan"
    with target.open("w", newline="") as stream:
        csv.writer(stream).writerows(lines)
    with pytest.raises(ValueError, match="complete"):
        module.nodal_loads(target, "tail85")
