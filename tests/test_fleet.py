"""Transfer a filtered browser batch without interpreting arbitrary paths as inputs."""

import csv
import gzip
import importlib
from copy import deepcopy
from pathlib import Path

import pytest

pytest.importorskip("numpy")
pytest.importorskip("scipy")
ROOT = Path(__file__).resolve().parents[1]
NAME = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
fleet = importlib.import_module(NAME + ".creative.volume.hybrid.fleet")
SRC = ROOT / "examples/volume/prisms"


@pytest.fixture(scope="module")
def data():
    with gzip.open(SRC / "survey/survey.csv.gz", "rt", encoding="utf-8", newline="") as f:
        plan = fleet.from_table(csv.DictReader(f))
    entries = plan["airframes"]
    assert len(entries) == 4726
    assert not any(r["id"] == "quad" for r in entries)
    return {
        "schema": plan["schema"],
        "airframes": [next(r for r in entries if r["id"] == "evlift")],
    }


def test_prepared_is_not_solved_and_resume_checks_content(tmp_path, data):
    dest = tmp_path / "cases"
    rows = fleet.run(data, dest)
    result = rows[0]
    root = dest / result["run"]
    assert result["state"] == "prepared"
    assert "CL" not in result
    assert result["cells"] == 146964 and result["solidCells"] == 5376
    assert not (root / "solution").exists()
    assert (
        fleet.Job.read(root / "job.zip").metadata
        == fleet.Job.read(SRC / "sa-evlift24/job.zip").metadata
    )
    assert fleet.run(data, dest, resume=True) == rows
    with pytest.raises(ValueError, match="Different inputs"):
        fleet.run(data, dest, resume=True, young_gpa=1)
    with pytest.raises(FileExistsError):
        fleet.run(data, dest)
    (root / "mesh.json").write_text("{}")
    with pytest.raises(ValueError, match="Checkpoint changed"):
        fleet.run(data, dest, resume=True)


@pytest.mark.parametrize("k,v", [("gridSHA256", "f" * 64), ("cells", 123), ("mach", 0.7)])
def test_failed_cases_are_separate_and_non_destructive(tmp_path, data, k, v):
    plan = deepcopy(data)
    plan["airframes"][0][k] = v
    dest = tmp_path / "batch"
    (first,) = fleet.run(plan, dest)
    assert first["state"] == "failed"
    (again,) = fleet.run(plan, dest, resume=True)
    assert first["run"] != again["run"]
    assert (dest / first["run"]).is_dir()


def test_input_is_data_only(data):
    entry = data["airframes"][0]
    for change in (
        {"id": "../test"},
        {"solver": "tool"},
        {"cells": True},
        {"tetraSHA256": "abc"},
        {"mach": float("nan")},
    ):
        with pytest.raises(ValueError):
            fleet.validate({**data, "airframes": [{**entry, **change}]})
    with pytest.raises(ValueError):
        fleet.validate({**data, "airframes": [entry, entry]})
