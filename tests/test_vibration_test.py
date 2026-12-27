"""NASA Fig. 4 is a sparse cross-orthogonality display, not a frequency ranking."""

import csv
import json

import pytest

from scripts import vibration_test as gvt


def test_replay_distinguishes_figures_and_does_not_impute_scores(tmp_path):
    out = gvt.publish(tmp_path, tmp_path)
    assert json.loads((tmp_path / "gvt.json").read_bytes()) == out
    assert len(out["pairs"]) == 21 and len(out["fem"]) == 18
    assert sum(r["shape"] != r["nearest"] for r in out["pairs"]) == 16
    assert out["pairs"][0]["shapeHz"] == 8.46
    assert out["pairs"][0]["gvtHz"] == 7.83
    assert out["pairs"][0]["shapePct"] == pytest.approx(8.045977)
    assert out["damping"][0] == {"mode": 7, "femHz": 8.44, "zetaPct": 0.57}
    assert out["pairs"][4]["nearestScore"] is None
    assert out["pairs"][10]["score"] == 82
    assert out["pairs"][10]["nearestScore"] == 67
    assert out["pairs"][10]["nearest"] == 14 and out["pairs"][10]["shape"] == 17
    assert out["pairs"][13]["shape"] == out["pairs"][6]["shape"] == 12
    assert out["pairs"][13]["shapePct"] < -29
    rows = list(csv.DictReader((tmp_path / "scores.csv").read_text().splitlines()))
    for r, row in zip(out["pairs"], rows, strict=True):
        assert float(row["gvtHz"]) == r["gvtHz"]
        assert int(row[f"fem{r['shape']}"]) == r["score"]
        assert row[f"fem{r['nearest']}"] == str(r["nearestScore"] or "")


def test_soft_supports_include_unresolved_and_coupled_rows():
    rows = gvt.comparison()["supports"]
    assert len(rows) == 26
    assert [r["test"] for r in rows if r["tiresHz"] is None] == [13, 19, 21, 25]
    assert rows[12]["shiftPct"] is None and rows[12]["coupledWith"] is None
    assert rows[17]["shiftPct"] == pytest.approx(-22.861357)
    assert rows[17]["tiresHz"] == rows[13]["tiresHz"] == 20.92
    assert rows[17]["coupledWith"] == 14
    assert rows[19]["coupledWith"] == 16
    assert rows[15]["coupledWith"] == 20
    assert rows[5]["shiftPct"] == 0
