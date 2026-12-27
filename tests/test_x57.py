"""The tabulated load, not the abstract estimate, defines this exercise."""

import csv
import importlib

import pytest

pytest.importorskip("numpy")
pytest.importorskip("scipy")
pytest.importorskip("meshio")
bench = importlib.import_module("scripts.benchmark_x57")


def test_schedule_and_references():
    d = bench.API.design("x57")
    cfg = bench.X.scenario(0)
    result = bench.ENG.run(d, cfg, modules=["mission", "battery"])
    m = result["mission"]
    assert len(m["legs"]) == len(bench.X.LOAD) == 14
    assert m["minutes"] * 60 == pytest.approx(3400)
    assert m["energyKwh"] == pytest.approx(50.7471644444)
    assert m["peakKw"] == pytest.approx(131.8912)
    assert sum(r["powerKw"] == 0 for r in m["legs"]) == 4
    reference = bench.mission.battery(d, cfg, arrangement=(128, 40))
    p = reference["pack"]
    assert p["cells"] == bench.X.CELLS == 5120
    assert p["nominalKwh"] == pytest.approx(55.296)
    assert p["endSoc"] == pytest.approx(6.4077705)
    assert p["nominalKwh"] * (1 - p["endSoc"] / 100) == pytest.approx(m["energyKwh"] + p["lossKwh"])
    assert bench.mission.battery(d, bench.X.scenario(20), arrangement=(128, 40))["state"] != "ok"
    for counts in ((1.2, 40), (128, False), (129, 40), (1, 101), (128,)):
        with pytest.raises(ValueError):
            bench.mission.battery(d, cfg, arrangement=counts)


@pytest.mark.parametrize(
    "reserve,objective", [(5, "mass"), (10, "mass"), (15, "mass"), (20, "mass"), (20, "loss")]
)
def test_compare_integer_grid_and_cached_history(reserve, objective):
    cfg = bench.X.scenario(reserve, objective=objective)
    d = bench.API.design("x57")
    result = bench.ENG.run(d, cfg, modules=["mission", "battery"])
    expected = bench.enumeration(result["settings"], result["mission"]["legs"])
    pack = result["battery"]["best"]
    assert [
        result["battery"]["feasible"],
        pack["series"],
        pack["parallel"],
        pack["endSoc"],
        pack["lossKwh"],
    ] == pytest.approx(expected)
    with (bench.DEST / "comparison.csv").open(encoding="utf-8", newline="") as stream:
        row = next(
            r
            for r in csv.DictReader(stream)
            if r["selection"] == objective and int(r["reservePct"]) == reserve
        )
    for key in ("series", "parallel", "kg", "endSoc", "lossKwh"):
        assert pack[key] == pytest.approx(float(row[key]))
    assert float(row["cellErrorK"]) < 0.001 and float(row["solidErrorK"]) < 0.02
    if reserve == 20 and objective == "mass":
        m = bench.mission.battery(d, cfg)
        heat = bench.T.on_pair(bench.paired.generate(d, 24), "x57", m)
        assert heat.summary["steps"] == 680
        assert heat.summary["peakCellC"] == pytest.approx(float(row["peakCellC"]), abs=1e-8)
        assert len(heat.frames) == 15
