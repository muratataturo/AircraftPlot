"""Catalog coverage and integer re-sizing without treating a mesh as a flow solution."""

import csv
import importlib
from hashlib import sha256
from zipfile import ZipFile

import pytest

pytest.importorskip("numpy")
pytest.importorskip("meshio")
pytest.importorskip("scipy")
bench = importlib.import_module("scripts.benchmark_sizing")
web = importlib.import_module("scripts.survey_web")
prisms = importlib.import_module("scripts.prism_web")
package = importlib.import_module("scripts.package_prisms")
sizing = bench.sizing
survey = importlib.import_module(sizing.__package__ + ".survey")


def test_screen_resume_and_reject_changed_inputs(tmp_path):
    out = tmp_path / "sample"
    ids = ["box", "bwb", "evlift", "quad"]
    result = survey.survey(out, ids=ids, save_heat=True)
    assert result["source"] == "selection" and result["states"]["prism"] == {
        "ready": 2,
        "outside": 2,
    }
    assert result["states"]["transient"] == {"solved": 2, "noPack": 2}
    assert (out / "thermal/evlift/solid.vtk.series").is_file()
    payload = (out / "survey.csv").read_bytes()
    for row, key in zip(web.parse(payload), ids, strict=True):
        assert row["id"] == key
        web.check(row, bench.lib.design(key))
        if key == "quad":
            assert row["condition"] == "noWing" and float(row["peakCellC"]) > float(row["targetC"])
        if key == "evlift":
            assert int(row["cells"]) == 146964 and float(row["peakCellC"]) < float(row["targetC"])
            with pytest.raises(ValueError, match="prism"):
                web.check({**row, "cells": "1"}, bench.lib.design(key))
    assert survey.survey(out, ids=ids, save_heat=True, resume=True) == result
    assert (out / "survey.csv").read_bytes() == payload
    with pytest.raises(ValueError, match="Restart parameters"):
        survey.survey(out, ids=ids, save_heat=True, resume=True, resolution=32)
    with pytest.raises(ValueError, match="distinct"):
        survey.survey(out, ids=["box", "box"])


def test_integer_order_ties_and_sampling_budget():
    options = [
        {"series": s, "minParallel": i, "maxParallel": j}
        for s, i, j in [(4, 2, 10), (8, 1, 3), (7, 3, 5), (5, 2, 4)]
    ]
    first = {}
    for r in sorted(options, key=lambda r: r["series"]):
        for p in range(r["minParallel"], r["maxParallel"] + 1):
            first.setdefault(r["series"] * p, (r["series"], p))
    assert list(sizing.totals(options)) == [(n, *first[n]) for n in sorted(first)]
    d = bench.lib.design("quad")
    mesh = sizing.paired.generate(d, 24)
    trial = sizing.select(mesh, "quad", d, limit=1)
    assert trial.summary["state"] == "incomplete"
    assert trial.summary["selected"] is None
    assert trial.rows[0]["cells"] == 6118 and trial.rows[0]["peakCellC"] > 52
    for wrong in (False, -2, 0, 1.5):
        with pytest.raises(ValueError):
            sizing.select(mesh, "quad", d, limit=wrong)
    d = bench.lib.design("evlift")
    mesh = sizing.paired.generate(d, 24)
    small = sizing.select(mesh, "evlift", d, limit=1)
    assert small.state == "ok"
    assert small.summary["selected"]["cells"] == 141 * 81
    assert small.summary["selected"]["marginK"] > 20


def test_cached_integer_search_and_thermal_handoff():
    with (bench.SRC / "sizing.csv").open(encoding="utf-8", newline="") as f:
        candidates = list(csv.DictReader(f))
    quad = next(v for v in candidates if v["id"] == "quad")
    assert int(quad["evaluations"]) == 94
    assert float(quad["previousPeakC"]) > 50 >= float(quad["peakCellC"])
    d = bench.lib.design("quad")
    m = sizing.mission.battery(d, arrangement=(169, 38))
    history = sizing.transient.on_pair(sizing.paired.generate(d, 24), "quad", m)
    assert history.summary["peakCellC"] == pytest.approx(float(quad["peakCellC"]), abs=1e-7)


@pytest.mark.parametrize("case", ["sa-fin", "sa-evlift24"])
def test_binary_reference_rounding(case):
    job = survey.Job.read(bench.SRC.parent / case / "job.zip")
    assert (
        prisms.reference_hash(job.grid.data) == sha256(survey.case.reference(job).data).hexdigest()
    )
    with pytest.raises(ValueError):
        prisms.reference_hash(job.grid.data[:-1])


def test_archive_digest_names_and_origin(tmp_path):
    a, b = (tmp_path / f"{n}.zip" for n in (1, 2))
    for path in (a, b):
        with package.archive(path) as add:
            add("thermal/test.csv", b"x,y\n")
        package.verify_zip(path)
    assert a.read_bytes() == b.read_bytes()
    with pytest.raises(FileExistsError), package.archive(b):
        pass
    for name, data in (
        ("../test.csv", b"data"),
        ("README.md", b"data"),
        ("x", b"/home/example/test"),
        ("x", b"/Users/example/test"),
    ):
        with pytest.raises(ValueError), package.archive(tmp_path / "unsafe.zip") as add:
            add(name, data)
        assert not (tmp_path / "unsafe.zip").exists()
    with ZipFile(a) as original, ZipFile(tmp_path / "bad.zip", "w") as changed:
        for name in original.namelist():
            changed.writestr(name, b"tampered" if name == "LICENSE" else original.read(name))
    with pytest.raises(ValueError, match="Changed archive member"):
        package.verify_zip(tmp_path / "bad.zip")


def test_sweep_requires_every_sample_and_keeps_the_hottest_grid(tmp_path, monkeypatch):
    # Fast ordering/selection test. Full solves of the same 12 boundary cases
    # and the recorded peaks are additionally checked in the browser.
    from types import SimpleNamespace

    d = bench.lib.design("evlift")
    attempted = []

    def mock(pair, key, data, bc):
        n = pair.report["resolution"]
        attempted.append((n, bc.film, bc.dt))
        if len(attempted) == 1:
            peak = 49.00001
        elif n == 32 and bc.film == 20:
            peak = 49.0
        else:
            peak = 26.0
        s = {
            "job": pair.report,
            "peakCellC": peak,
            "peakSolidC": 23.0,
            "peakTimeS": 1.0,
            "maxImbalanceJ": 1e-10,
        }
        return SimpleNamespace(summary=s, trace=[{"cellC": 25.5}])

    monkeypatch.setattr(sizing.transient, "on_pair", mock)
    partial = sizing.select_samples("evlift", d, limit=1)
    assert partial.state == "incomplete"
    assert len(partial.samples) == 1 and partial.summary["selected"] is None
    assert partial.history is None
    attempted.clear()
    solved = sizing.select_samples("evlift", d, limit=2)
    assert solved.state == "ok"
    assert solved.target == 49 and len(attempted) == 13
    assert solved.summary["cases"] == 13
    assert solved.summary["selected"]["resolution"] == 32
    assert solved.summary["selected"]["film"] == 20
    assert solved.history.summary["job"]["resolution"] == 32
    assert solved.rows[0]["cells"] < solved.rows[1]["cells"]
    assert [
        tuple(x[k] for k in ("resolution", "film", "maxStepS", "contactScale"))
        for x in solved.samples[-12:]
    ] == sizing.ORDER
    with pytest.raises(ValueError, match="warmest"):
        sizing.save(tmp_path / "wrong", sizing.paired.generate(d, 24), solved)
    with pytest.raises(ValueError, match="reference contact"):
        sizing.select_samples("evlift", d, placement=sizing.transient.Boundary(film=50))


def test_public_sweep_stops_after_the_first_real_rejection():
    first = sizing.select_samples("w57163251", bench.lib.design("w57163251"), limit=1)
    assert first.state == "incomplete" and len(first.samples) == 1
    assert first.samples[0]["peakCellC"] == pytest.approx(53.77781705, abs=1e-6)
    assert first.samples[0]["contactScale"] == 0.5
