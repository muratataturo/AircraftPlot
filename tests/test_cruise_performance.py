"""Join the actual archived wall to a deliberately short electrical test cycle."""

import importlib
import shutil
from pathlib import Path

import pytest

pytest.importorskip("numpy")
root = Path(__file__).resolve().parents[1]
ex = root / "examples/volume/prisms"
lib = importlib.import_module(
    ("iaea" if (root / "iaea").exists() else "aircraftplot") + ".creative"
)
p = importlib.import_module(lib.__name__ + ".volume.hybrid.performance")


@pytest.fixture
def recorded(tmp_path):
    src = ex / "sa-evlift24-fixed"
    directory = tmp_path / "lift"
    run = directory / "run-00"
    result = run / "result"
    result.mkdir(parents=True)
    shutil.copyfile(src / "coupling.json", run / "coupling.json")
    for f in src.iterdir():
        if f.name.startswith("stage-") or f.name in (
            "audit.json",
            "loads.json",
            "flow.fields.json",
        ):
            shutil.copyfile(f, result / f.name)
    job = p.Job.read(src / "job.zip")
    measured = p.point(run, job, False)
    # For a one-point test of the join, set mass from this measured lift.
    # The public design follows the forward search with a pre-set gross mass.
    q = job.conditions.scales["dynamicPa"]
    mass = measured["liftN"] / 9.80665
    search = p.lift.seek(lambda i, angle: measured, 5, 6, mass * 9.80665 / (q * job.grid.area))
    search.update(job=job.metadata, massKg=mass, areaM2=job.grid.area, dynamicPa=q, coupled=False)
    p.lift.report(directory, search)
    d = {**lib.design("evlift"), "mass": mass, "km": 5, "minutes": 0.5}
    inputs = lib.engineering.study(
        {"cellMohm": 0.65, "cellAmps": 70, "electricEta": 88, "cooldownMin": 1}
    )
    source = tmp_path / "input.json"
    p.write(
        source,
        {"schema": "aero-design/1", "id": "evlift", "design": d, "engineering": inputs},
    )
    return source, directory, d, measured


def test_load_to_thermal_and_nonlinear_response(recorded, tmp_path):
    source, directory, d, measured = recorded
    output = tmp_path / "trial"
    result = p.run(source, directory, output, grid=24, limit=1)
    assert result["state"] == "ok"
    assert result["liftWeightRatio"] == pytest.approx(1, abs=1e-12)
    assert result["rans"]["cruiseKw"] == pytest.approx(measured["dragN"] * d["speed"] / 880)
    assert result["polar"]["cruiseKw"] != pytest.approx(result["rans"]["cruiseKw"])
    assert result["remainingKg"] + result["selection"]["selected"]["kg"] == pytest.approx(d["mass"])
    assert result["response"]["recipeSHA256"] == result["wallSHA256"]
    assert result["response"]["stats"]["minJ"] > 0
    assert result["peakCellC"] <= 50
    assert p.read(output / "design.json")["engineering"]["settings"]["cruiseCd"] == measured["CD"]
    assert p.read(output / "flight/response.json") == result["response"]
    with pytest.raises(FileExistsError):
        p.run(source, directory, output, grid=24, limit=1)


def test_reject_changed_cruise_state_grid_and_solver_log(recorded):
    _, directory, d, _ = recorded
    pair = p.paired.generate(d, 24)
    for key in ("alt", "mass", "speed"):
        with pytest.raises(ValueError, match="design"):
            p.match({**d, key: d[key] + 1}, pair, directory)
    with pytest.raises(ValueError, match="grid"):
        p.match(d, p.paired.generate(d, 32), directory)
    stage = directory / "run-00/result/stage-01-history.csv"
    stage.write_bytes(stage.read_bytes() + b"0\n")
    with pytest.raises(ValueError, match="stage"):
        p.match(d, pair, directory)


def test_infeasible_design_has_no_invented_response(recorded, tmp_path):
    source, directory, _, _ = recorded
    item = p.read(source)
    item["engineering"]["settings"]["budgetKg"] = 10
    p.write(source, item)
    case = tmp_path / "limited"
    result = p.run(source, directory, case, grid=24, limit=1)
    assert result["state"] == "infeasible"
    assert "response" not in result and not (case / "flight").exists()


def test_measured_power_rejects_incompatible_inputs(recorded):
    _, _, d, measured = recorded
    for controls in ({"profile": "manual"}, {"ambientShift": 20}):
        with pytest.raises(ValueError):
            p.demand(d, lib.engineering.study(controls), measured)
    with pytest.raises(ValueError, match="work"):
        p.demand(d, lib.engineering.study(), {**measured, "dragN": measured["dragN"] * 2})


def test_published_drag_load_pack_and_original_temperature_failure(tmp_path):
    import scripts.electric_cruise as case

    folder = ex / case.ID
    source = ex / "electric"
    study = case.read(folder / "study.json")
    audit = case.read(folder / "audit.json")
    study.update(
        mass=850,
        recipeSHA256=p.sha256((folder / "loads.json").read_bytes()).hexdigest(),
        tetraSHA256=audit["tetraSHA256"],
        gridHash=audit["gridSHA256"],
        conditions=audit["configuration"],
        area=audit["refAreaM2"],
        ca=audit["full"],
        q=audit["scales"]["dynamicPa"],
    )
    actual = case.validate(lib, source, study)
    assert actual["prior"]["budgetKg"] == 382.5
    assert actual["prior"]["evaluations"] == 79
    assert actual["prior"]["lowestC"] > 55
    report = actual["run"]
    assert report["selection"]["evaluations"] == 236
    assert report["selection"]["selected"]["cells"] == 4845
    assert report["remainingKg"] == pytest.approx(426.0625)
    assert report["point"]["CL"] == pytest.approx(0.217637, abs=5e-4)
    assert report["rans"]["cruiseKw"] == pytest.approx(304.231187)
    assert report["response"]["stats"]["maxMisesMPa"] == pytest.approx(11.81283679)
    altered = tmp_path / "snapshots"
    shutil.copytree(source, altered)
    rejected = altered / "rejected.csv"
    rejected.write_bytes(
        rejected.read_bytes().splitlines(True)[0]
        + b"".join(rejected.read_bytes().splitlines(True)[2:])
    )
    with pytest.raises(ValueError, match="cruise"):
        case.validate(lib, altered, study)
