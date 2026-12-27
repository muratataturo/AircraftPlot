"""Verify that target lift is reached by an evaluated solution, not an interpolant."""

import importlib
import json
from pathlib import Path

import pytest

root = Path(__file__).resolve().parents[1]
api = ("iaea" if (root / "iaea").is_dir() else "aircraftplot") + ".creative.volume."
lift = importlib.import_module(api + "rans.lift")
data = root / "examples/volume/prisms"


def evaluated(i, angle):
    return {
        "angle": angle,
        "CL": 0.08 * angle**2,
        "CD": 0.02 + angle * 0.001,
        "CMy": -0.03,
        "logRho": -9.1,
        "logNu": -9,
        "settled": True,
    }


def test_target_has_its_own_computed_solution(tmp_path):
    sampled = []

    def solve(i, angle):
        assert len(sampled) == i
        sampled.append(angle)
        return evaluated(i, angle)

    summary = lift.seek(solve, 1, 4, 0.5, tolerance=1e-5, limit=20)
    assert summary["state"] == "met"
    final = summary["points"][summary["selected"]]
    assert final["angle"] == sampled[-1] == pytest.approx(2.5, abs=3e-5)
    assert abs(final["errorCL"]) <= 1e-5
    assert len(summary["points"]) == len(set(sampled)) > 3
    lift.report(tmp_path, summary)
    assert json.loads((tmp_path / "lift.json").read_bytes()) == summary
    with pytest.raises(FileExistsError):
        lift.report(tmp_path, summary)


def test_endpoints_no_bracket_exhausted_and_invalid():
    assert lift.seek(evaluated, 2.5, 4, 0.5)["selected"] == 0
    assert lift.seek(evaluated, 1, 2.5, 0.5)["selected"] == 1
    a = lift.seek(evaluated, 1, 2, 0.5)
    assert a["state"] == "unbracketed" and a["selected"] is None
    a = lift.seek(evaluated, 1, 4, 0.5, limit=3)
    assert a["state"] == "incomplete" and a["selected"] is None
    for arg in ({"limit": True}, {"limit": 1}, {"tolerance": 0}):
        with pytest.raises(ValueError):
            lift.seek(evaluated, 1, 4, 0.5, **arg)
    for item in (
        {"logRho": -8.999},
        {"logNu": -6.9},
        {"CD": -0.01},
        {"CL": float("nan")},
        {"settled": False},
        {"angle": 9.0},
    ):
        with pytest.raises(ValueError, match="converged"):
            lift.seek(lambda i, a, item=item: {**evaluated(i, a), **item}, 1, 4, 0.5)


@pytest.mark.parametrize("key", ["sa-yaw", "sa-box24", "sa-evlift24", "sa-fin"])
def test_lift_breakdown_for_both_volume_cell_types(key):
    folder = data / key
    audit = json.loads((folder / "audit.json").read_bytes())
    record = json.loads((folder / "loads.json").read_bytes())
    summary = lift.summarize(audit, record["pressure"]["cells"])
    assert summary["CL"] == audit["full"]["CL"]
    total = sum(summary[k] for k in ("pressureCD", "shearCD", "normalViscousCD"))
    assert total == pytest.approx(summary["CD"], abs=2e-8)
    audit["normalViscousFull"]["CD"] += 0.001
    with pytest.raises(ValueError, match="integral"):
        lift.summarize(audit, summary["cells"])


def test_conflicting_mass_conditions_fail_before_running(tmp_path):
    pytest.importorskip("numpy")
    module = importlib.import_module(api + "hybrid.lift")
    job = importlib.import_module(api + "hybrid.job").Job.read(data / "sa-evlift24/job.zip")
    power = json.loads((data / "sa-evlift24/power.json").read_bytes())
    for options in (
        {},
        {"target": 0.5, "mass_kg": 3000},
        {"mass_kg": 0},
        {"mass_kg": 3700, "power_data": power},
        {"mass_kg": 3700, "structure": {"support": "inertia", "inertiaKg": 3000}},
    ):
        with pytest.raises(ValueError):
            module.fixed_lift(job, tmp_path / "new", **options)
        assert not (tmp_path / "new").exists()


def test_reconstruct_iterations_from_full_span_history():
    web = importlib.import_module("scripts.lift_web")
    folder = data / "sa-yaw"
    audit = web.read(folder / "audit.json")
    raw = (folder / "history.csv").read_bytes()
    web.history(raw, audit)
    header, _, rest = raw.split(b"\n", 2)
    with pytest.raises(ValueError, match="history"):
        web.history(header + b"\n" + rest, audit)
    audit["full"]["CD"] += 1e-5
    with pytest.raises(ValueError, match="Final state"):
        web.history(raw, audit)


def test_published_incidence_search_and_solid_match(tmp_path):
    import shutil

    web = importlib.import_module("scripts.lift_web")
    source = data / "lift"
    report, table = web.collect(source)
    assert table == (source / "comparison.csv").read_bytes()
    grids = {c["level"]: c for c in report["cases"]}
    assert {"131", "222"} <= set(grids)
    assert grids["131"]["solid"] == "sa-cl-131"
    assert grids["222"]["solid"] is None
    for c in grids.values():
        measured = c["points"][c["selected"]]
        assert abs(measured["CL"] - 0.5) <= 0.0005
        assert c["points"][1]["angle"] == report["ntf"]["angle"]
        assert c["selected"] >= 2
        assert measured["pressureCD"] + measured["shearCD"] + measured[
            "normalViscousCD"
        ] == pytest.approx(measured["CD"], abs=2e-8)
    copied = tmp_path / "131"
    shutil.copytree(source / "131", copied)
    audit = copied / "run-00-audit.json"
    value = web.read(audit)
    value["configuration"]["angle"] += 0.01
    audit.write_text(json.dumps(value), encoding="utf-8")
    with pytest.raises(ValueError, match="operating point"):
        web.verify(copied, "131")
