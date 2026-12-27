"""Axis, sign, clamping and archive tests for the full-span TET10 examples."""

import itertools
import json
from copy import copy

import numpy as np
import pytest

from scripts import airframe_web as web
from scripts import benchmark_airframes as bench
from scripts.verify_airframes import verify

q, sec = bench.q, bench.b.sec


def test_axis_ratio_retains_small_terms_in_either_order():
    """Python 3.11's sequential float sum loses two unit terms after 2**53."""

    def row(value, denominator):
        data = {"external": {"FzN": denominator}, "planeDifference": {"FzN": value}}
        return {"axis": "y", "tet10": data}

    large = float(2**53)
    for swap in (True, False):
        rows = [
            row(*((b, a) if swap else (a, b))) for a, b in [(large, large), (1.0, 0.0), (1.0, 0.0)]
        ]
        expected = 100 * large / (large + 2) if swap else 100 * (large + 2) / large
        for sample in (rows, rows[::-1]):
            assert web.score(sample, "tet10", "y", "FzN") == expected


def cube(k, side):
    x = np.array([[i % 2, i // 2 % 2, i // 4] for i in range(8)], dtype=float)
    cells = np.array([[0, i, i + j, 7] for i, j, _ in itertools.permutations([1, 2, 4])])
    for row in cells:
        if np.linalg.det(x[row[1:]]) < 0:
            row[1], row[2] = row[2], row[1]
    end = int(side == 1)
    nodes = np.flatnonzero(x[:, k] == end)
    sp = q.Space(x, cells, x[:, k] == 1 - end)
    return sp, nodes[[[0, 1, 3], [0, 2, 3]]]


@pytest.mark.parametrize("axis", list("xyz"))
@pytest.mark.parametrize("side", [-1, 1])
@pytest.mark.parametrize("linear_space", [False, True])
def test_finite_uniaxial_stretch_and_mapped_normal(axis, side, linear_space):
    k = "xyz".index(axis)
    sp, ids = cube(k, side)
    young = 2e8
    strain = 0.12
    stretch = 1 + strain
    pressure = 0.5 * young * (stretch - 1 / stretch)
    f = np.zeros((2, 3, 3))
    f[:, :, k] = side * pressure / 6
    surface = sec.Surface(sp, ids, f)
    u = sp.zeros()
    u[: sp.n, k] = strain * (sp.xyz[:, k] - int(side < 0))
    model = sec.SectionModel(
        surface,
        u[: sp.n] if linear_space else u,
        linear_space=linear_space,
        young_pa=young,
        poisson=0,
    )
    for pos in (0.13, 0.5, 0.91):
        s = model.section(axis, pos, side, samples=True)
        assert s["mappedAreaM2"] == pytest.approx(1)
        assert s["originM"][k] == pytest.approx(pos + strain * (pos - int(side < 0)))
        np.testing.assert_allclose(s["samples"]["J"], stretch, rtol=1e-12)
        expected = np.zeros(6)
        expected[k] = pressure * side
        for part in ("external", "fromPlane", "externalAtNodes", "fromNodes"):
            np.testing.assert_allclose(list(s[part].values()), expected, atol=1e-6, rtol=1e-12)
        if k == 1:
            assert model.cut(pos, side)["fromPlane"] == s["fromPlane"]
        with pytest.raises(ValueError, match="support"):
            model.section(axis, pos, -side)
    for axis_bad, at in (("u", 0.2), ("x", np.nan), (axis, side * 2)):
        with pytest.raises(ValueError):
            model.section(axis_bad, at, side)


@pytest.mark.parametrize("k,j", list(itertools.permutations(range(3), 2)))
@pytest.mark.parametrize("side", [-1, 1])
def test_pure_bending_all_six_axis_pairs_and_both_sides(k, j, side):
    sp, ids = cube(k, side)
    young, curvature = 2e8, 0.004
    f = np.zeros((2, 3, 3))
    f[:, :, k] = -young * curvature * side * (sp.xyz[ids, j] - 0.5)
    surface = sec.Surface(sp, ids, (f + f.sum(1, keepdims=True)) / 24)
    sol = q.solve(sp, surface.forces, young_pa=young, poisson=0, large=False, tolerance=1e-10)
    model = sec.SectionModel(surface, sol.coefficients, young_pa=young, poisson=0, large=False)
    expected = -side * young * curvature / 12 * np.cross(np.eye(3)[j], np.eye(3)[k])
    for at in (0.25, 0.5, 0.7):
        s = model.section("xyz"[k], at, side)
        for part in ("external", "fromPlane", "externalAtNodes", "fromNodes"):
            np.testing.assert_allclose(
                list(s[part].values()), np.r_[np.zeros(3), expected], atol=1e-5
            )


def test_reanalysis_preserves_work_and_produces_verifiable_physical_fields(tmp_path):
    base, task = bench.problem("tube24")
    for key, bad in (
        ("support", "inertia"),
        ("law", "finiteJ2"),
        ("thermalLoad", "uniform"),
        ("skinThicknessMm", 1),
    ):
        other = copy(base)
        other.inputs = {**base.inputs, key: bad}
        with pytest.raises(ValueError, match="clamps"):
            q.Reanalysis(other)
    for key, bad in (("solidState", "off"), ("heatState", "prescribed"), ("loadFactor", 0.5)):
        other = copy(base)
        other.stats = {**base.stats, key: bad}
        with pytest.raises(ValueError, match="clamps"):
            q.Reanalysis(other)
    main, high = bench.both(task)
    out = tmp_path / "case"
    record = bench.write("tube24", base, task, main, high, out, tmp_path / "fields")
    check = verify(tmp_path / "fields/tube24", "tube24", out)
    assert check["tet10"]["peakMm"] == pytest.approx(0.07677345554, rel=1e-6)
    assert record["fourteen"]["maxDifferenceUm"] < 0.001
    assert len(record["rows"]) == 28
    record["rows"][0]["tet10"]["fromPlane"]["MxNm"] += 100
    (out / "tube24.json").write_text(json.dumps(record))
    with pytest.raises(ValueError, match="Inconsistent balance"):
        web.check_case(out, "tube24")


def test_all_models_and_uncorrected_results(tmp_path):
    dest = tmp_path / "public"
    web.publish(web.OUT, dest, tmp_path)
    rows = web.read(tmp_path / "airframe-index.json")["cases"]
    assert [r["id"] for r in rows] == list(web.CASES)
    assert sum(r["count"] for r in rows) == 302
    assert len((dest / "sections.csv").read_bytes().splitlines()) == 907
    d = {r["id"]: r for r in rows}
    assert max(r["gapUm"] for r in rows) < 0.034
    assert d["fin"]["nodes"] == 189653
    assert d["fin"]["peak10"] == pytest.approx(54.98015, abs=1e-5)
    assert d["fin"]["mx"] == pytest.approx([53.07514, 0.25091], abs=1e-4)
    assert d["box24"]["fz"][1] > d["box24"]["fz"][0] > 100
    assert d["box24"]["mx"][1] > 30
    assert d["bwb32"]["mx"][1] < 2
