"""Independent checks on the experimental dataset, mechanics and unsteady flow."""

import importlib
import json
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
meshio = pytest.importorskip("meshio")
pytest.importorskip("scipy")
pytest.importorskip("pyfe3d")

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ("iaea" if (ROOT / "iaea").is_dir() else "aircraftplot") + ".creative.volume."
S = PACKAGE + "s10."
study = importlib.import_module(S + "study")
aero = importlib.import_module(S + "aero")
harmonic = importlib.import_module(S + "harmonic")
strain = importlib.import_module(S + "spar")
structure = importlib.import_module(S + "structure")
kinetics = importlib.import_module(S + "equilibrium")
modal = importlib.import_module(S + "modes")
files = importlib.import_module(S + "files")
cli = importlib.import_module(S + "__main__")


@pytest.fixture(scope="module")
def wing():
    return structure.deck()


@pytest.fixture(scope="module")
def model(wing):
    return kinetics.System(wing)


def test_complete_records():
    data = study.measurements()
    rows = data["cases"]
    assert len({r["sha256"] for r in rows}) == len(rows) == 35
    assert sum(r["samples"] for r in rows) == 869958
    assert sum(r["frames"] for r in rows) == 208793
    assert sum(sum(r["strainSamples"]) for r in rows) == 26007484
    assert len(data["sensorYM"]) == 30
    for r in rows:
        assert len(r["frequenciesHz"]) == 3
        assert 29 <= r["cameraTracks"] <= 34
        assert r["completeTracks"] <= r["cameraTracks"]
        assert abs(r["nominalDeg"] - r["alphaDeg"]) < 0.1
        assert len(r["strainMean"]) == 30
        assert all(
            (n == 0) == (v is None)
            for n, v in zip(r["strainSamples"], r["strainMean"], strict=True)
        )
        psd = data["spectrum"]["relativeDB"][r["id"]]
        assert len(psd) == 345 and max(psd) == 0.0
    assert rows[-1]["strainMean"][0] is None
    assert rows[-1]["strainSamples"][15] == 7961
    assert rows[-1]["tipRatio"] == pytest.approx(0.40737, abs=1.0e-5)


def test_deck(wing):
    z = structure.Constraints(wing)
    assert z.n == 6975 and z.reduced == 39798
    assert [len(e.eid) for e in wing.solid.elements] == [6710, 168, 971]
    assert len(wing.masses) == 318 and len(z.target) == 341 and len(wing.points) == 125
    assert wing.solid.ids[z.root] == 8039
    assert wing.aero[1, 1] == pytest.approx(0.547111)
    with pytest.raises(ValueError):
        structure.deck("base")
    with pytest.raises(ValueError):
        structure.deck("TE", float("nan"))


def test_rigid_links_at_large_rotation(wing):
    z = structure.Constraints(wing)
    rng = np.random.default_rng(207)
    q = rng.uniform(-0.7, 0.7, z.reduced)
    v = rng.standard_normal(z.reduced)
    x, T = z.expand(q)
    r = wing.solid.x + x[:, :3]
    delta = np.linalg.norm(r[z.parent] - r[z.target], axis=1)
    np.testing.assert_allclose(delta, np.linalg.norm(z.arm, axis=1), atol=2e-15)
    assert np.all(x[z.target, 3:] == x[z.parent, 3:]) and not np.any(x[z.root])
    eps = 2.0e-6
    xa, Ta = z.expand(q + eps * v)
    xb, Tb = z.expand(q - eps * v)
    np.testing.assert_allclose((xa - xb).ravel() / (2 * eps), T @ v, atol=1e-9)
    F = rng.normal(size=x.shape)
    h = z.geometric(x, F)
    np.testing.assert_allclose(h @ v, (Ta - Tb).T @ F.ravel() / (2 * eps), atol=3.0e-9)


def test_moving_spline_work_and_symmetry(wing):
    z = structure.Constraints(wing)
    a = aero.Aero(wing, 24, 4)
    d = wing.solid
    u = np.zeros_like(d.force)
    y = d.x[:, 1]
    u[:, 2] = 0.2 * y * y
    u[:, 3] = 0.4 * y
    F, f = a.wind(u, 1900, 7.0)
    np.testing.assert_allclose(f.mesh[0], a.mesh[0], atol=1.0e-12)
    np.testing.assert_allclose(F[:, :3].sum(0), 1900 * f.f.sum(0), atol=1.0e-9)
    eps = 1e-7
    w = np.random.default_rng(70).normal(size=u.shape)
    w[z.root] = 0.0

    def loads(x):
        coords, _ = a.map(x)
        edge = 0.75 * coords[:, :-1] + 0.25 * coords[:, 1:]
        return (0.5 * (edge[:-1] + edge[1:])).reshape(-1, 3)

    power = 1900 * np.sum(f.f * (loads(u + eps * w) - loads(u - eps * w))) / (2 * eps)
    assert np.sum(F * w) == pytest.approx(power, abs=2.0e-7)
    assert f.res < 1.0e-11
    zero, m = a.wind(d.force, 1200, 0.0)
    assert not np.any(zero) and not np.any(m.cp)
    with pytest.raises(ValueError):
        aero.Aero(wing, 600, 4)


def test_independent_steady_influence(wing):
    pytest.importorskip("panelaero")
    ref = importlib.import_module(PACKAGE + "flutter.aero")
    grid = ref.lattice([(1, 24, 4, *wing.aero)]).grid
    expected = np.linalg.solve(ref.influence(grid, 0.0), -np.ones(96))
    actual = aero.Aero(wing, 24, 4).wind(wing.solid.force, 1.0, 0.001)[1]
    np.testing.assert_allclose(actual.cp / np.deg2rad(0.001), expected, rtol=1e-8, atol=1e-8)


def test_spar_objectivity(wing):
    from scipy.spatial.transform import Rotation

    x = wing.solid.x
    u = np.zeros_like(wing.solid.force)
    w = np.array([0.62, -0.23, 0.1])
    u[:, 3:] = w
    # Finite rigid motion, including the two offset measuring surfaces.
    u[:, :3] = Rotation.from_rotvec(w).apply(x) + [0.17, 0.04, -0.1] - x
    a = strain.recover(wing, u)
    assert len(a.eid) == 1733
    assert np.max(abs(a.axial)) < 1.0e-5 and np.max(a.mises) < 1.0e-6
    u[:] = 0.0
    u[:, :2] = 0.002 * x[:, :2]
    b = strain.recover(wing, u)
    np.testing.assert_allclose(b.axial, 2000.0, atol=1.0e-6)
    np.testing.assert_allclose(b.mises, 71000.0 * 0.5 * (1.002**2 - 1.0) / (1.0 - 0.33))
    np.testing.assert_allclose(strain.stations(b, study.measurements()["sensorYM"]), 2000.0)


def test_large_aspect_ratio_harmonic_heave():
    # Independent Theodorsen solution of an infinite, oscillating flat plate.
    from scipy.special import hankel2

    ns = 2
    c = 0.1
    errors = []
    for nc in (4, 32):
        x = np.zeros((ns + 1, nc + 1, 3))
        x[:, :, 0] = np.linspace(0.0, c, nc + 1)
        x[:, :, 1] = np.linspace(0.0, 600 * c, ns + 1)[:, None]
        n = np.zeros((ns * nc, 3))
        n[:, 2] = 1.0
        nodes = harmonic.spacing(2, 8.0)
        P = np.eye(ns * nc)[nc - 1 :: nc]
        l0 = 2 / c * P[0]
        l1 = np.r_[np.full(nc, 2 / nc), np.zeros(nc)]
        A, table = harmonic.wake(nodes, x, np.array([1.0, 0.0, 0.0]), n, np.vstack((P, l0, l1)))
        velocity = np.linalg.solve(A, np.ones(len(n)))
        results = []
        for k in (0.02, 0.1, 0.3, 0.5):
            h = 2j * k / c
            phase = np.diff(np.exp(-h * nodes))
            W = (phase @ table.reshape(len(phase), -1)).reshape(ns + 2, ns)
            te = np.linalg.solve(np.eye(ns) + W[:ns], h * (P @ velocity))
            num = h * (l0 + h * l1) @ velocity - (W[-2] + h * W[-1]) @ te
            C = hankel2(1, k) / (hankel2(1, k) + 1j * hankel2(0, k))
            exact = -2 * np.pi * h * C - 0.5 * np.pi * c * h * h
            results.append(abs(num / exact - 1))
        errors.append(np.asarray(results))
    assert np.all(errors[1] < errors[0]) and max(errors[1]) < 0.06


@pytest.mark.parametrize("key", ["TE", "LE"])
def test_ground_modes(key, tmp_path):
    wing = structure.deck(key)
    system = kinetics.System(wing)
    report, p = modal.ground(system, count=6)
    truth = [4.31199, 26.95855, 38.50487] if key == "TE" else [4.35078, 28.82003, 37.29177]
    np.testing.assert_allclose(report["hz"][:3], truth, rtol=1.0e-4)
    assert report["mass"]["totalKg"] == pytest.approx(0.363616, abs=4.0e-6)
    assert report["nearCount"] == 29 and np.min(np.diag(report["mac"])) > 0.72
    assert report["mac"][0][0] > 0.999 and max(report["residual"]) < 3.0e-5
    path = tmp_path / key
    files.ground_files(path, wing, report, p)
    result = meshio.read(path / "modes.vtk")
    assert len(result.points) == 6975 and len(result.cells) == 3
    np.testing.assert_allclose(result.point_data["mode_1"], report["markerScale"][0] * p[0, :, :3])
    assert len(np.loadtxt(path / "markers.csv", delimiter=",", skiprows=1)) == 32


def test_static_equilibrium(model, tmp_path):
    row = next(r for r in study.measurements()["cases"] if r["id"] == "a1-v20")
    _, coarse, fine, sub = next(study.sweep(model, [row]))
    assert not sub and fine.summary["tipRatio"] > 0.0
    for state in [coarse, fine]:
        last = state.history[-1]
        assert last["negatives"] == last["shiftNm"] == 0
        assert state.summary["residual"] <= max(5.0e-8, 1.0e-6 * state.summary["loadNorm"])
        assert state.summary["forceError"] < 2.0e-6 and state.summary["momentError"] < 2.0e-6
    linear = files.FixedLoads(model).solve(row)
    folder = tmp_path / "wind"
    files.wind_files(folder, model.wing, row, coarse, fine, sub, linear)
    report = json.loads((folder / "report.json").read_bytes())
    assert report["observations"] == row and report["baseline"]
    for mesh, n in [("structure", 7849), ("aero", 600), ("spar", 1733)]:
        v = meshio.read(folder / (mesh + ".vtk"))
        assert sum(len(a.data) for a in v.cells) == n
    np.testing.assert_allclose(
        meshio.read(folder / "aero.vtk").cell_data["delta_cp"][0].ravel(), fine.flow.cp
    )
    assert np.load(folder / "equilibrium.npz")["q"].shape == (39798,)
    with pytest.raises(FileExistsError):
        files.wind_files(folder, model.wing, row, coarse, fine, sub, linear)
    with pytest.raises(kinetics.StepError):
        model.solve(3, 500, limit=1)


def test_wake_transfer_and_poles(model):
    row = study.measurements()["cases"][0]
    q = np.zeros(model.links.reduced)
    u, f, w, p, meta = harmonic.tangents(model, row, q, 4, 6)
    assert meta["massError"] < 1.0e-10
    lat = model.grid(4)
    G = harmonic.kernel(lat, 0.0, u, f, p, length=1.6)
    np.testing.assert_allclose(G(0.0), G.steady, atol=1.0e-13)
    np.testing.assert_allclose(G(-4.0), G(4.0).conj(), atol=2.0e-13)
    # Re-solve the full, complex lattice instead of eliminating the trailing edge.
    v = np.array([1.0, 0.0, 0.0])
    x = f.mesh
    span, chord = 24, 4
    n = span * chord
    k = 2.0
    A, _ = harmonic.wake(G.edges, x, v, f.normal, np.zeros((1, n)))
    front = 0.75 * x[:, :-1] + 0.25 * x[:, 1:]
    ctr = 0.5 * (front[:-1] + front[1:]) + 0.25 * np.diff(x[:-1] + x[1:], axis=1)
    wake = np.zeros((n, span), complex)
    for s0, s1 in zip(G.edges[:-1], G.edges[1:], strict=True):
        source = x[:, -1] + v * (s1 + s0) / 2.0

        def influence(te):
            # Infinitesimal first bound interval, followed by infinite legs.
            return aero.influence(
                ctr.reshape(-1, 3), f.normal, te[:, None], te[:, None] + v * 1.0e-7, v
            )

        wake += (
            (influence(source) - influence(source * [1, -1, 1]))
            * (np.exp(-1j * k * s1) - np.exp(-1j * k * s0))
            / (4 * np.pi)
        )
    matrix = A.astype(complex)
    matrix[:, chord - 1 :: chord] += wake
    H, L, C = [aero.dot(f.normal, a) for a in harmonic.motion(lat, u, p)]
    circulation = np.linalg.solve(matrix, A @ circulation_derivative(lat, p) + 1j * k * C.T)
    gam = circulation.reshape(span, chord, len(p))
    dg = np.diff(gam, axis=1, prepend=0.0).reshape(n, len(p))
    q0 = H @ (dg * (2 * lat.mesh[-1, 0, 1] / span))
    exact = q0 + 2j * k * L @ (f.area[:, None] * circulation)
    np.testing.assert_allclose(G(k), exact, rtol=2e-6, atol=2e-6)
    poles = harmonic.frequencies(w, G, row)
    assert len(poles) == 3 and all(r and r["directResidual"] < 1e-5 for r in poles)
    with pytest.raises(ValueError):
        harmonic.tangents(model, row, q + 0.0002, 4, 6)


def circulation_derivative(lat, p):
    v = np.array([1.0, 0.0, 0.0])
    # Recover the steady derivative separately from the reduced matrices.
    nodes = lat.mesh
    columns = []
    for shape in p:
        eps = 1.0e-7 / max(abs(shape[:, :3]).max(), 0.1 * abs(shape[:, 3:]).max())
        x = lat.map(shape * eps)[0]
        y = lat.map(-shape * eps)[0]
        columns.append((aero.vlm(x, v).circulation - aero.vlm(y, v).circulation) / (2 * eps))
    assert nodes.shape == (25, 5, 3)
    return np.stack(columns, axis=1)


def test_bracketing_missing_poles_and_identity():
    boundary = importlib.import_module(S + "boundary")

    def sample(q):
        return {
            "qPa": q,
            "roots": [
                {
                    "hz": 10.0 * (i + 1),
                    "growthPerS": (q - 1250.0) * 0.01 if i == 1 else -1.0,
                    "shape": boundary.pack_mode(np.eye(3)[i : i + 1].astype(complex)),
                }
                for i in range(3)
            ],
        }

    result = boundary.bracket(sample, [500, 1000, 1500], 0.25)
    assert result["status"] == "bracketed"
    assert result["modeLo"] == result["modeHi"] == 2 and result["agreement"] == 1.0
    assert result["loPa"] < 1250 <= result["hiPa"] <= result["loPa"] + 0.25
    assert boundary.bracket(sample, [400, 800])["status"] == "no_crossing"
    assert boundary.bracket(sample, [1400, 1600])["status"] == "positive_at_start"

    def gap(q):
        r = sample(q)
        if q > 1100:
            r["roots"][1] = None
        return r

    assert boundary.bracket(gap, [500, 1000, 1500])["status"] == "unresolved"

    def discontinuous(q):
        r = sample(q)
        if q > 1200:
            r["roots"][1]["hz"] = 33.0 if q >= 1250.0 else 20.0
        return r

    assert boundary.bracket(discontinuous, [500, 1000, 1500])["status"] == "branch_change"
    with pytest.raises(ValueError):
        boundary.bracket(sample, [1000, 900])
    with pytest.raises(ValueError):
        boundary.Setup("LE", float("nan"))
    with pytest.raises(ValueError):
        boundary.Setup("TE", 10, 1.3)


def test_harmonic_amplitudes_and_missing_channels():
    recordings = importlib.import_module("scripts.s10_recordings")
    t = np.arange(2400) / 240.0
    x = 4.3 + 0.2 * np.sin(2 * np.pi * 29.4 * t)
    spectrum = recordings.transform(x)
    assert np.argmax(abs(spectrum)) == 294
    assert abs(spectrum[294]) == pytest.approx(0.2, rel=1e-7)
    a = np.column_stack((x, 2 * x, x))
    a[5, 1] = np.nan
    result = recordings.local_peak(a, 240)
    assert result["peakHz"] == pytest.approx(29.4)
    assert result["channels"] == 2
    assert recordings.local_peak(a[:60], 240) is None
    u = np.array([1 + 1j, 0.4 - 0.3j, -1.0])
    assert recordings.mac(u, 3j * u) == pytest.approx(1.0)


def test_marker_response_is_derivative_of_rigid_projection(wing):
    from scipy.spatial import cKDTree
    from scipy.spatial.transform import Rotation

    boundary = importlib.import_module(S + "boundary")
    rng = np.random.default_rng(71)
    x = wing.solid.x
    u = rng.normal(0, 0.2, (len(x), 6))
    d = rng.normal(size=(2, len(x), 6))
    centers, motion = boundary.marker_modes(wing, u, d)
    ref = np.array(study.measurements()["modes"][wing.key]["xyzM"])
    _, idx = cKDTree(x).query(ref)

    def transformed(q):
        q = q[idx]
        return x[idx] + q[:, :3] + Rotation.from_rotvec(q[:, 3:]).apply(ref - x[idx])

    np.testing.assert_allclose(centers, transformed(u), atol=1e-12)
    e = 1e-6
    for j, a in enumerate(d):
        np.testing.assert_allclose(
            motion[j], (transformed(u + e * a) - transformed(u - e * a)) / (2 * e), atol=1e-9
        )


def test_instruments_reference_power_and_stopped_channels():
    from scripts import s10_signals as sig

    t = np.arange(650 * 3, dtype=float) / 650
    # A clean 26.66 Hz sine in a non-power-of-two window, with a much larger linear drift.
    f = 42 * 650 / 1024
    x = np.column_stack(
        [np.cos(2 * np.pi * f * t) + 23 * t, 2 * np.sin(2 * np.pi * f * t) - 14 * t, 0 * t, 0 * t]
    )
    x[4, 3] = np.nan
    ids, gaps, fixed = sig.channel_set(x)
    assert ids.tolist() == [0, 1] and gaps.tolist() == [3] and fixed.tolist() == [2]
    with pytest.raises(ValueError):
        sig.channel_set(x[:, 2:])
    ref = sig.verify_powers(x[:, ids], 650, 10)
    assert ref["peakHz"] == f and ref["frames"] == 21
    assert ref["maxPower"] == pytest.approx(5.0, abs=1e-4)
    hz, a = sig.window_power(x[:650, ids], 650)
    _, b = sig.window_power(x[:650, [0]], 650)
    _, c = sig.window_power(x[:650, [1]], 650)
    np.testing.assert_allclose(a, b + c, rtol=1e-6, atol=1e-12)
    assert hz.min() >= 4 and hz.max() <= 60 and hz[a.argmax()] == f


def test_inertial_resampling_and_flags_on_original_clocks():
    from scripts import s10_signals as sig

    i = np.arange(4001)
    t = i / 800 + 1.0e-4 * np.sin(0.1 * i)
    u = t * 1.00005
    data = {
        "gyro_1_data": np.column_stack([3 * t - 2, 2 * t, t]),
        "gyro_2_data": np.column_stack([1 + u, 4 * u, u]),
    }
    data["gyro_2_data"][900, 1] = 100.0
    a, flags, native, gap = sig.inertial(data, "gyro", 10, 20)
    assert a.shape == (1300, 4) and flags.shape == (20, 4)
    assert flags[1, 3] == flags.sum() == 1 and a[:, 3].max() < 100
    assert native["device2"][:, 1].max() == 100 and gap < 0.002
    np.testing.assert_allclose(a[:, 0], 3 * (1 + np.arange(1300) / 650) - 2)
    np.testing.assert_allclose(a[:, 2], 2 + np.arange(1300) / 650)
    data["gyro_1_data"][900, -1] = data["gyro_1_data"][899, -1]
    with pytest.raises(ValueError, match="time base"):
        sig.inertial(data, "gyro", 10, 20)


def test_sensor_file_sizes_identifiers_and_digests(tmp_path):
    from scripts.s10_web import instruments

    source = ROOT / "examples/s10"
    manifest = instruments(source, tmp_path)
    data = json.loads((tmp_path / manifest["file"]).read_bytes())
    assert len(list(tmp_path.glob("*.bin"))) == 44
    assert sum(v["ticks"] for v in data["runs"]) == 989
    run = data["runs"][4]
    assert run["run"] == 4024
    assert run["groups"]["camera"]["constant"] == [8, 14]
    assert run["groups"]["strain"]["missing"] == [0, 15]
    assert all(x["groups"]["gyro"]["maxGapS"] < 0.004 for x in data["runs"])


def test_optical_assignment_has_no_solver_dependency():
    from scripts import s10_optical as op

    loc = np.array(study.measurements()["modes"]["TE"]["xyzM"])
    rng = np.random.default_rng(26)
    choose = rng.permutation(len(loc))
    cam = np.broadcast_to(loc[choose], (24, 32, 3)).copy()
    cam += rng.normal(0, 0.00001, cam.shape)
    offset = np.array([-0.028, 0.046, 0.002])
    cam = (
        op.Rotation.from_euler("y", 7, degrees=True).apply(cam.reshape(-1, 3)).reshape(cam.shape)
        + offset
    )
    # Two candidates for one ID must both be rejected.
    repeated = int(np.where(loc[choose, 1] > 0.1)[0][0])
    root = np.where(loc[choose, 1] < 0.03)[0][0]
    cam = np.concatenate((cam, cam[:, repeated : repeated + 1]), axis=1)
    summary = op.register(cam, loc, 7)
    assert summary["ambiguous"] == 2
    for k, i in enumerate(choose):
        m = summary["measured"][i]
        if k == repeated:
            assert m is None
        else:
            assert m["track"] == k
            assert m["distance"] < 1.0e-5
    cam[0, root, 2] = np.nan
    with pytest.raises(ValueError, match="root markers"):
        op.register(cam, loc, 7)


def test_optical_errors_all_35_trials():
    import gzip

    from scripts.s10_optical import compare, errors

    w = json.loads(gzip.decompress((ROOT / "examples/s10/optical.json.gz").read_bytes()))
    assert sorted(w["cases"]) == sorted(r["id"] for r in study.measurements()["cases"])
    assert len(w["roots"]) == 3
    for name, n in [("all", 798), ("guarded", 792), ("near", 708)]:
        paired = []
        for ident, case in w["cases"].items():
            low = ident.split("-")[0] + "-v20"
            if ident != low:
                diff = [compare(case, w["cases"][low], i, w, name) for i in range(32)]
                assert all(diff[k] is None for k in w["roots"])
                paired.extend(x for x in diff if x is not None)
            for alt, other in w["cases"].items():
                if alt != ident and alt.split("-")[0] == ident.split("-")[0]:
                    assert (
                        sum(compare(case, other, i, w, name) is not None for i in range(32)) >= 17
                    )
        assert len(paired) == n
        for model in ("coupled", "linear"):
            np.testing.assert_allclose(
                errors(paired)[model]["rms"], w["scores"][name][model]["rms"]
            )
    np.testing.assert_allclose(
        w["scores"]["all"]["coupled"]["rms"], [0.41837, 1.13675, 4.77587, 4.92708], atol=0.00001
    )


def test_two_damping_ratios_choose_independent_points():
    from scripts.s10_design import scan, solver

    def roots(q, onset):
        return [
            {
                "hz": 19.0 + i,
                "growthPerS": (q - onset) * 0.01 if i == 1 else -2.0,
                "shape": solver.pack_mode(np.eye(3)[i : i + 1].astype(complex)),
            }
            for i in range(3)
        ]

    def sample(q):
        return {"qPa": q, "roots": roots(q, 2888.0), "damped": roots(q, 3080.0)}

    a, b = (scan(sample, k) for k in ("roots", "damped"))
    assert a["loPa"] < 2888 <= a["hiPa"] < b["loPa"] < 3080 <= b["hiPa"]
    assert a["pressures"] != b["pressures"]
    assert a["modeHi"] == b["modeHi"] == 2

    def clipped(q):
        r = sample(q)
        if q > 1600:
            r["damped"][2] = None
        return r

    assert scan(clipped, "damped")["status"] == "unresolved"
    assert scan(clipped, "roots") == a


def test_measured_ramp_sign_and_sensitivity(tmp_path):
    import gzip

    from scripts.s10_web import dynamic

    source = ROOT / "examples/s10"
    data = json.loads(gzip.decompress((source / "motion.json.gz").read_bytes()))
    dynamic(source, tmp_path, structure.DATA)
    assert json.loads((tmp_path / "motion.json").read_bytes()) == data
    samples = data["flutter"]
    assert len(samples) == 11
    assert [s["test"]["run"] for s in samples if s["differencePct"] > 0] == [4031]
    assert np.mean([abs(s["differencePct"]) for s in samples]) == pytest.approx(7.39337, abs=0.0001)
    for r in samples:
        d = r["simulation"]
        assert d["modeHi"] == (2 if r["test"]["side"] == "TE" else 3)
        assert max(p["growth"] for p in d["checks"]["damped"]) < 0
    signal = data["clip"]
    assert signal["synchronized"]["frame0"] == 17999
    assert signal["synchronized"]["maxCameraDifferenceM"] < 1e-10
    assert signal["synchronized"]["run"] == 4307
    assert signal["scores"][2]["mac"] == pytest.approx(0.5642, abs=0.0001)
    assert signal["scores"][2]["cleanMac"] == pytest.approx(0.5839, abs=0.0001)


def test_published_scans_and_seven_gauges(tmp_path):
    import csv
    import gzip
    from hashlib import sha256

    from scripts.s10_design import scan_table
    from scripts.s10_web import pressure, validate

    src = ROOT / "examples/s10"
    d = json.loads(gzip.decompress((src / "study.json.gz").read_bytes()))
    validate(d, (src / "comparison.csv").read_bytes())
    stats = d["errors"]
    assert stats["tip"]["mae"] == pytest.approx(0.00901, abs=2e-6)
    assert stats["linear"]["mae"] > 0.05
    assert [s["n"] for s in stats["wind"]] == [35, 35, 32]
    assert sum(len(g["wind"]) for g in d["designs"]) == 245
    assert all(len(g["wind"]) == 35 for g in d["designs"])
    p = pressure(src, tmp_path, d["designs"])
    assert len(p["gauges"]) == 7
    raw = (tmp_path / "pressure.csv").read_bytes()
    assert raw == scan_table(p["gauges"])
    assert sha256(raw).hexdigest() == p["tableSHA256"]
    rows = list(csv.DictReader(raw.decode().splitlines()))
    assert len(rows) == sum(6 * len(a["samples"]) for a in p["gauges"])
    test = json.loads(gzip.decompress((src / "motion.json.gz").read_bytes()))
    observed = next(m["simulation"] for m in test["flutter"] if m["test"]["run"] == 4024)
    assert sum(len(g["samples"]) for g in p["gauges"]) == 116
    largest = next(g for g in p["gauges"] if g["sparMm"] == 3)
    for s in largest["search"].values():
        assert s["status"] == "no_crossing"
        assert s["pressures"][-1] == 5000 and len(s["pressures"]) == 11
        assert "loPa" not in s and "hiPa" not in s
    for gauge, zero, one in [
        (1.95, 2037.7, 2112.0),
        (2.1, 2427.4, 2519.0),
        (2.25, 2870.7, 2981.66),
        (2.4, 3372.64, 3500.92),
        (2.55, 3951.2, 4108.8),
        (2.7, 4595.1, 4776.76),
    ]:
        g = next(a for a in p["gauges"] if a["sparMm"] == gauge)
        for k, expected in zip(("roots", "damped"), (zero, one), strict=True):
            search = g["search"][k]
            assert search["status"] == "bracketed"
            assert search["hiPa"] - search["loPa"] <= 5.0
            assert search["loPa"] <= expected <= search["hiPa"]
            if k == "roots" and gauge == 2.25:
                assert abs(observed["loPa"] - search["loPa"]) < 5
                assert abs(observed["hiPa"] - search["hiPa"]) < 5
    for row in rows:
        if (
            row["status"] == "bracketed"
            and row["in_own_search"] == "1"
            and float(row["q_Pa"]) <= float(row["bracket_lower_Pa"])
        ):
            assert float(row["growth_per_s"]) < 0
