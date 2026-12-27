"""Free thermal stress tests with zero wall and inertia loads."""

import importlib
import json
from array import array
from copy import deepcopy
from hashlib import sha256

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("scipy")
meshio = pytest.importorskip("meshio")
from scripts import benchmark_expansion as bench

x, v = bench.X, bench.V
sizing = importlib.import_module(v.__name__ + ".hybrid.sizing")


@pytest.fixture(scope="module")
def sample():
    d = bench.lib.design("evlift")
    pair = sizing.paired.generate(d, 24)
    chosen = sizing.select(pair, "evlift", d, contact_scale=0.5, limit=1)
    assert chosen.state == "ok"
    return pair, chosen


@pytest.mark.parametrize("rise", [0, 10, -20])
def test_uniform_temperature_expands_about_center_of_mass(sample, rise):
    pair, _ = sample
    key = sha256(pair.tetra).hexdigest()
    body = v.Surface.load(pair.grid.stl, tetra=pair.tetra, expected_tetra=key, mass_kg=1800)
    n = int.from_bytes(pair.tetra[40:44], "little")
    frame = v.TemperatureFrame(key, 60, 25, array("d", [25 + rise]) * n)
    cfg = {
        "mode": "solid",
        "pressureGrid": "tet4",
        "gLoad": 0,
        "support": "inertia",
        "steps": 3,
        "payloadKg": 300,
        "payloadXPct": 46,
        "alphaMicro": 23,
        "tolerance": 1e-8,
    }
    r = v.solve(body, cfg, temperature_frame=frame)
    xyz = np.asarray(r.fields["Points"]).reshape(-1, 3)
    cg = np.average(xyz, axis=0, weights=r.fields["NodalMass"])
    np.testing.assert_allclose(
        np.asarray(r.fields["Disp"]).reshape(-1, 3), 23e-6 * rise * (xyz - cg), atol=1e-12
    )
    assert max(np.abs(r.fields["Stress"])) < 1e-8
    assert r.stats["minJ"] == pytest.approx((1 + 23e-6 * rise) ** 3, abs=1e-11)
    assert r.stats["relative"] < 1e-8 and r.stats["flowState"] == "off"
    assert not any(r.fields["Load"]) and not any(r.fields["Inertia"])
    with pytest.raises(ValueError, match="zero g-load"):
        v.solve(body, dict(cfg, gLoad=1), temperature_frame=frame)
    with pytest.raises(ValueError, match="temperature frame"):
        v.solve(body, cfg)
    with pytest.raises(ValueError, match="digest"):
        v.Surface.load(pair.grid.stl, tetra=pair.tetra)


def test_segment_recording_and_independent_stress_check(sample, tmp_path):
    pair, choice = sample
    original = tmp_path / "selection"
    sizing.save(original, pair, choice)
    dest = tmp_path / "deformation"
    records = x.run(original, dest)
    assert len(records) == 4
    for i, item in enumerate(records):
        ref = choice.history.summary["legEnds"][i + 1]
        assert item["time"] == ref["seconds"]
        path = dest / item["name"]
        info = json.loads(path.with_suffix(".json").read_bytes())
        source = meshio.read(original / "mission" / item["name"])
        assert info["leg"] == i and info["stats"]["maxC"] == ref["maxC"]
        assert info["stats"]["maxMisesMPa"] > 0
        check = bench.verify(path, info, source, 25)
        assert check["wallForceN"] == check["nodeErrorK"] == 0
        assert check["nodalForceL2"] <= 1.1e-8
    a, b = x.segment_end(pair, choice.history, 2)
    assert a.vtk("solid") == (dest / "solid-003.vtk").read_bytes()
    assert b["stats"]["solidState"] == "converged"
    bad = deepcopy(choice.history)
    bad.frames[3] = bad.frames[0]
    with pytest.raises(ValueError, match="boundaries"):
        x.segment_end(pair, bad, 2)
    for bad_leg in (-1, 4, True):
        with pytest.raises(ValueError):
            x.segment_end(pair, choice.history, bad_leg)
    with pytest.raises(FileExistsError):
        x.run(original, dest)
    (original / "loads.tet").write_bytes(pair.tetra[:-1])
    with pytest.raises(ValueError, match="hashes"):
        x.repeat(original)


def test_time_resolved_replay_checks_extrema_and_conservation(sample, tmp_path):
    """Short, nonuniform time grid with multiple steps per segment."""
    from scripts.thermal_path_web import timeline
    from scripts.thermal_paths import check

    pair, choice = sample
    m = deepcopy(choice.battery)
    for i, leg in enumerate(m["legs"]):
        leg["minutes"] = (5.7 + i) / 60
    pack = m["pack"]
    pack["lossKwh"] = sum(r["minutes"] * r["lossKw"] / 60 for r in m["legs"])
    base = tmp_path / "evlift"
    base.mkdir()
    (base / "battery.json").write_text(json.dumps(m))
    (base / "loads.stl").write_bytes(pair.grid.stl)
    (base / "loads.tet").write_bytes(pair.tetra)
    bc = x.transient.Boundary(contactW=pack["cells"] * m["thermal"]["cellUA"] * 0.5)
    solution = x.transient.on_pair(pair, "evlift", m, bc)
    x.transient.save(base / "mission", pair, solution)
    seen = []
    dest = tmp_path / "peak"
    peaks = x.history(base, dest, progress=seen.append)
    assert len(seen) == solution.summary["steps"] + 1 == 9
    for k, step in peaks.items():
        assert seen[step][k] == max(r[k] for r in seen)
    snapshots = []
    for n, leg in enumerate(solution.summary["legEnds"][1:]):
        assert seen[leg["index"]]["seconds"] == leg["seconds"]
        snapshots.append(
            {
                "id": "evlift",
                "series": str(pack["series"]),
                "parallel": str(pack["parallel"]),
                "tetraSHA256": pair.report["tetraSHA256"],
                "kind": leg["kind"],
                **{k: str(v) for k, v in seen[leg["index"]].items()},
                **{
                    k: "0"
                    for k in (
                        "nodalForceL2",
                        "wallForceN",
                        "nodeErrorK",
                        "cauchyMPa",
                        "fluxErrorWm2",
                    )
                },
            }
        )
    r = check({"id": "evlift", **pack}, snapshots, base, dest)
    assert r["checked"] == len(set(peaks.values()))
    assert r["maxForceError"] < 1.1e-8
    raw = (dest / "history.csv").read_bytes()
    info = {**pack, "peaks": [None] * 10 + [solution.summary["peakCellC"]]}
    options = {"grid": pair.report["tetraSHA256"], "pack": info}
    published = timeline(raw, snapshots, expected=r, **options)
    assert published["peaks"] == peaks
    with pytest.raises(ValueError, match="review"):
        timeline(raw, snapshots, expected={**r, "sha256": "a" * 64}, **options)
    snapshots[1]["series"] = "2"
    with pytest.raises(ValueError, match="endpoints"):
        timeline(raw, snapshots, **options)


def test_graded_startup_replays_sizing_solution_and_checks_frames(sample, tmp_path):
    pair = sample[0]
    cfg = x.transient.Boundary(startup=4)
    chosen = sizing.select(pair, "evlift", bench.lib.design("evlift"), bc=cfg, limit=1)
    assert chosen.state == "ok"
    assert chosen.summary["selected"]["startupSubsteps"] == 4
    folder = tmp_path / "refined"
    sizing.save(folder, pair, chosen)
    _, _, data = x.repeat(folder)
    assert data.summary == chosen.history.summary
    assert data.trace == chosen.history.trace


def test_peak_reference_includes_extra_samples_and_rejects_cross_case_rows():
    import gzip

    from scripts.thermal_path_web import PEAKS, reference_check, rows

    src = bench.SRC
    key = "w78723066"
    payload = gzip.decompress((src / "response" / (key + ".csv.gz")).read_bytes())
    r = next(a for a in rows((src / "peaks.csv").read_bytes()) if a["id"] == key)
    info = {"peaks": {k: int(r[k + "Step"]) for k in PEAKS}, "sha256": r["sha256"]}
    checks = [a for a in rows((src / "peak-checks.csv").read_bytes()) if a["id"] == key]
    out = reference_check(checks, payload, info)
    assert out["first"] == pytest.approx(2.656084811)
    assert out["minC"] == pytest.approx(3.605728899)
    assert max(out["early"], key=lambda item: item[1]) == pytest.approx([1.0, 7.18971878])
    for damaged in (checks[:-1], checks[1:], [*checks, checks[-1]]):
        with pytest.raises(ValueError):
            reference_check(damaged, payload, info)
    checks[-1]["sha256"] = "a" * 64
    with pytest.raises(ValueError):
        reference_check(checks, payload, info)
