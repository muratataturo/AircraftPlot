"""Thermal history reproducibility, analytical limits and independent BDF integration."""

import importlib
import json
from copy import deepcopy
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("scipy")
pytest.importorskip("meshio")
root = Path(__file__).resolve().parents[1]
data = root / "examples/volume/prisms/transient"
lib = importlib.import_module(
    ("iaea" if (root / "iaea").exists() else "aircraftplot") + ".creative.volume.hybrid.transient"
)
check = importlib.import_module("scripts.verify_transient")


@pytest.fixture(scope="module")
def case():
    job = lib.mission.Job.read(data / "job.zip")
    report = lib.mission.load_report(data / "power.json", job)
    return job, report


def test_repeat_and_verify_mission(case, tmp_path):
    job, report = case
    seen = []
    run = lib.simulate(job, report, progress=seen.append)
    assert len(seen) == 4 and len(run.frames) == 5
    assert run.summary["steps"] == 371
    assert max(r["imbalanceJ"] for r in run.trace) < 0.001
    assert run.trace[-1]["generatedJ"] / 3.6e6 == pytest.approx(
        report["battery"]["pack"]["lossKwh"]
    )
    assert run.trace[-1]["toAirW"] < 0
    assert run.summary["peakTimeS"] == 30
    assert run.summary["peakCellC"] == pytest.approx(28.1550531427, abs=1e-6)
    assert run.summary["maxResidual"] < 1e-8
    assert run.contact.sum() == pytest.approx(1)
    assert run.contact.min() >= 0
    out = tmp_path / "results"
    lib.save(out, job, run)
    with pytest.raises(FileExistsError):
        lib.save(out, job, run)
    error = check.verify(data / "job.zip", data / "power.json", out)
    assert error["solidErrorK"] < 0.0025 and error["cellErrorK"] < 1.1e-5
    for name in ("solid-002.vtk", "solid-004.vtk"):
        assert (out / name).read_bytes() == (data / name).read_bytes()


def test_decoupled_insulated_analytical_solution(case):
    job, report = case
    # No heat can leave the cells, all temperatures in the solid stay fixed.
    result = lib.simulate(job, report, lib.Boundary(film=0, contactW=0, dt=20))
    p = result.summary["parameters"]
    for row in result.trace:
        assert row["cellC"] == pytest.approx(
            p["initialC"] + row["generatedJ"] / (p["cellCp"] * p["cellKg"])
        )
        assert row["meanC"] == pytest.approx(p["initialC"])
        assert row["minC"] == pytest.approx(p["initialC"])
        assert row["maxC"] == pytest.approx(p["initialC"])
        assert row["transferredJ"] == row["rejectedJ"] == 0
    assert result.summary["maxImbalanceJ"] < 0.001


def test_paired_and_insulated_conserves_combined_energy(case):
    job, report = case
    bc = lib.Boundary(film=0, payloadLayout="pair", payloadYPct=38, dt=10)
    run = lib.simulate(job, report, bc)
    end = run.trace[-1]
    assert abs(end["cellStoredJ"] + end["bodyStoredJ"] - end["generatedJ"]) < 0.001
    assert end["bodyStoredJ"] > 0 and end["transferredJ"] > 0
    sys = check.assemble(job.tetra, run.summary["parameters"])
    np.testing.assert_allclose(sys[-1], run.contact, rtol=1e-9, atol=1e-12)
    xyz = sys[0]
    assert run.contact[xyz[:, 1] > 0].sum() == pytest.approx(0.5)
    assert run.contact[xyz[:, 1] < 0].sum() == pytest.approx(0.5)


def test_recorded_time_convergence(case):
    ref = json.loads((data / "check.json").read_bytes())
    assert ref["schema"] == "aero-pack-check/1"
    levels = ref["levels"]
    assert len(levels) == 5
    for field in ("cellErrorK", "solidErrorK"):
        ratio = levels[-2][field] / levels[-1][field]
        assert 3.8 < ratio < 4.2
    assert levels[-1]["solidErrorK"] < 0.0002


def test_inconsistent_heat_reports_are_rejected(case):
    job, report = case
    wrong = deepcopy(report)
    wrong["battery"]["legs"][1]["lossKw"] *= 2
    with pytest.raises(ValueError, match="Energy"):
        lib.simulate(job, wrong)
    wrong = deepcopy(report)
    wrong["battery"]["grossKg"] = 100
    with pytest.raises(ValueError, match="mass"):
        lib.simulate(job, wrong)
    wrong = deepcopy(report)
    wrong["state"]["velocityMS"] = 100
    with pytest.raises(ValueError, match="same job"):
        lib.simulate(job, wrong)
    with pytest.raises(ValueError, match="steps"):
        lib.simulate(job, report, lib.Boundary(dt=0.01))
    for cfg in (
        {"film": -1},
        {"contactW": -1},
        {"dt": 0},
        {"payloadRadiusPct": 0},
        {"conductivity": float("nan")},
    ):
        with pytest.raises(ValueError):
            lib.Boundary(**cfg)


def test_frozen_cruise_wall_receives_the_right_snapshot(case, tmp_path):
    response = importlib.import_module(lib.__package__ + ".response")
    job, report = case
    solution = lib.simulate(job, report)
    wall = data.parent / "sa-evlift24/loads.json"
    hot, info = response.cruise_end(job, solution, wall, 1)
    _, cold = response.cruise_end(job, solution, wall, 1, alpha_micro=0)
    for name in ("skin", "solid"):
        assert hot.vtk(name) == (data / f"response-{name}.vtk").read_bytes()
    s = info["stats"]
    assert s["heatState"] == "prescribed" and s["thermalSeconds"] == info["seconds"]
    assert info["seconds"] == pytest.approx(solution.summary["legEnds"][2]["seconds"])
    assert s["maxDispMm"] == pytest.approx(2.750833, abs=1e-6)
    assert s["maxMisesMPa"] == pytest.approx(9.982021, abs=1e-6)
    assert abs(s["maxDispMm"] - cold["stats"]["maxDispMm"]) > 1
    for k in ("minC", "meanC", "maxC", "payloadKg", "fx", "fy", "fz"):
        assert s[k] == pytest.approx(cold["stats"][k], abs=1e-8)
    errors = check.verify(data / "job.zip", data / "power.json", data, recipe=wall)["response"]
    assert errors["nodeErrorK"] < 1e-9
    assert errors["fluxErrorWm2"] < 1e-6
    assert errors["wallForceN"] < 1e-8
    for invalid in (-1, 0, True, 4):
        with pytest.raises(ValueError, match="segment"):
            response.cruise_end(job, solution, wall, invalid)
    with pytest.raises(ValueError, match="RANS wall"):
        response.cruise_end(job, solution, data.parent / "sa-bwb24/loads.json", 1)
    changed = json.loads(wall.read_bytes())
    changed["pressure"]["angle"] += 1
    fake = tmp_path / "loads.json"
    fake.write_text(json.dumps(changed))
    with pytest.raises(ValueError, match="RANS wall"):
        response.cruise_end(job, solution, fake, 1)


def test_all_cruise_states_have_an_independent_radau_reference(case):
    job, report = case
    p = lib.parameters(report["battery"], lib.Boundary())
    sys = check.assemble(job.tetra, p)
    legs = report["battery"]["legs"]
    with np.errstate(invalid="raise"):
        bdf = check.reference(sys, p, legs)
        radau = check.reference(sys, p, legs, method="Radau")
    assert bdf.shape == (len(legs) + 1, len(sys[2]))
    np.testing.assert_allclose(bdf, radau, atol=1.0e-6, rtol=0)


@pytest.mark.parametrize("invalid", [0, 129, 1.5, True, "32"])
def test_invalid_startup(invalid):
    with pytest.raises(ValueError):
        lib.Boundary(startup=invalid)


def test_refine_each_leg_without_changing_original_reporting_times(case):
    job, report = case
    assert lib.splits(1, 100) == [100]
    assert lib.splits(8, 100) == [100, 50, 25, 13, 7, 4, 2]
    assert lib.splits(7000, 1) == []
    ref = lib.simulate(job, report)
    refined = lib.simulate(job, report, lib.Boundary(startup=8))
    assert refined.summary["startupSubsteps"] == 8
    assert refined.summary["steps"] == ref.summary["steps"] + (7 + 3 + 1) * 4
    old = [r["seconds"] for r in ref.trace]
    new = [r["seconds"] for r in refined.trace]
    assert np.diff(new).min() > 0
    for row in old:
        assert min(abs(row - x) for x in new) < 2e-9
    for left, right in zip(ref.frames, refined.frames, strict=True):
        start, other = left[0], right[0]
        assert old[start] == pytest.approx(new[other])
        if start < len(old) - 1:
            assert new[other + 1] - new[other] == pytest.approx((old[start + 1] - old[start]) / 8)
    assert refined.trace[-1]["generatedJ"] == pytest.approx(ref.trace[-1]["generatedJ"], rel=1e-11)
    assert refined.summary["maxImbalanceJ"] < 0.001
    with pytest.raises(ValueError, match="20,000"):
        lib.schedule(report["battery"], old[-1] / 19500, 128)
