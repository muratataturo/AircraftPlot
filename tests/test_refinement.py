"""Check the nested displacement and load spaces independently of saved cases."""

import csv
import json
from itertools import combinations

import numpy as np
import pytest

from scripts import benchmark_refinement as bench
from scripts import refinement_web as web
from scripts.verify_refinement import verify

ref = bench.refine
q, sec = ref.q, ref.sec


def loaded():
    x = np.array([[0.0, 0, 0], [1, 0, 0], [0, 1.2, 0], [0.25, 0.1, 1], [-0.1, 0.25, -0.75]])
    cells = np.array([[0, 1, 2, 3], [0, 2, 1, 4]])
    sp = q.Space(x, cells, np.zeros(len(x), bool))
    tris = np.array([[0, 1, 3], [0, 2, 3], [1, 2, 3], [0, 1, 4], [0, 2, 4], [1, 2, 4]])
    f = np.random.default_rng(61392).normal(size=(len(tris), 3, 3))
    return sec.Surface(sp, tris, f)


def evaluate(x):
    a, b, c = x.T
    return np.stack(
        (
            4 * a * b + c * c - a,
            2 * b * c + 7 * a * a + 2 * a,
            c * a - b * b + 2 * c + 1,
        ),
        axis=1,
    )


@pytest.mark.parametrize("mode", ["short", "middle", "long"])
def test_exact_transfer_and_conforming_faces(mode):
    source = loaded()
    old = source.space
    model = ref.Refinement(source, mode=mode)
    fine = model.space
    assert fine.n == old.count
    assert len(fine.tets) == 16
    values = evaluate(np.vstack([old.xyz, old.midpoints()]))
    u = values.copy()
    u[old.n :] -= values[old.edge].mean(1)
    v = model.prolong(u)
    exact = evaluate(np.vstack([fine.xyz, fine.midpoints()]))
    np.testing.assert_allclose(fine.lagrange(v), exact, rtol=0, atol=3e-14)
    f = np.random.default_rng(230).normal(size=v.shape)
    assert np.vdot(model.restrict(f), u) == pytest.approx(np.vdot(f, v), abs=1e-12)
    np.testing.assert_allclose(model.restrict(model.surface.forces), source.forces, atol=1e-13)
    out = ref.verify_transfer(model, u)
    assert out["maxVolumeRatioError"] < 1e-13
    faces = np.vstack([fine.tets[:, loc] for loc in combinations(range(4), 3)])
    unique, count = np.unique(np.sort(faces, axis=1), axis=0, return_counts=True)
    assert count.max() == 2
    skin = np.unique(np.sort(model.surface.faces, axis=1), axis=0)
    np.testing.assert_array_equal(unique[count == 1], skin)
    assert len(skin) == 24
    error = ref.difference(fine, v, 2 * v)
    assert error["relativeL2"] == pytest.approx(0.5, abs=1e-12)
    assert error["peakChangeMm"] == pytest.approx(1e3 * np.linalg.norm(exact, axis=1).max())


@pytest.mark.parametrize("order", [4, 10])
def test_uniform_uniaxial_patch_solution(order):
    # A single affine stretch has an exact nonlinear solution at nu=0.
    x = np.array([[i % 2, i // 2 % 2, i // 4] for i in range(8)], dtype=float)
    cells = np.array(
        [
            [0, 1, 3, 7],
            [0, 3, 2, 7],
            [0, 2, 6, 7],
            [0, 6, 4, 7],
            [0, 4, 5, 7],
            [0, 5, 1, 7],
        ]
    )
    sp = q.Space(x, cells, x[:, 0] == 0)
    young = 1e8
    stretch = 1.075
    f = np.zeros((2, 3, 3))
    f[:, :, 0] = 0.5 * young * (stretch - 1 / stretch) / 6
    surface = sec.Surface(sp, np.array([[1, 3, 7], [1, 5, 7]]), f)
    fine = ref.Refinement(surface)
    s = fine.space
    opts = {"young_pa": young, "poisson": 0.0, "tolerance": 2e-8}
    if order == 4:
        result = ref.linear(fine.surface, **opts)
        exact = np.zeros_like(s.xyz)
    else:
        result = q.solve(s, fine.surface.forces, **opts)
        exact = s.zeros()
    exact[: s.n, 0] = (stretch - 1) * s.xyz[:, 0]
    np.testing.assert_allclose(result.coefficients, exact, atol=2e-9, rtol=2e-8)
    assert result.stats["minJ"] == pytest.approx(stretch, abs=1e-7)
    wrong = sp.zeros()
    wrong[0, 0] = 0.1
    with pytest.raises(ValueError, match="clamped"):
        fine.prolong(wrong)


def test_bad_fields_and_budget():
    old = loaded()
    with pytest.raises(ValueError, match="diagonal"):
        ref.Refinement(old, mode="tall")
    mesh = ref.Refinement(old)
    with pytest.raises(ValueError, match="fine-grid"):
        mesh.restrict(old.forces)
    a = mesh.space.zeros()
    with pytest.raises(ValueError, match="unloaded"):
        ref.difference(mesh.space, a, a)
    a[1, 1] = np.nan
    with pytest.raises(ValueError, match="finite"):
        ref.difference(mesh.space, a, a)
    old.space.count = 55001
    with pytest.raises(ValueError, match="budget"):
        ref.Refinement(old)


def test_public_pairs_and_station_identity(tmp_path):
    dest = tmp_path / "site"
    web.publish(web.OUT, dest, tmp_path)
    with (dest / "comparison.csv").open() as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 32
    assert len((dest / "sections.csv").read_bytes().splitlines()) == 655
    assert {r["case"] for r in rows} == set(web.CASES)
    for old, fine in zip(rows[::2], rows[1::2], strict=True):
        assert old["mesh"] == "original" and fine["mesh"] == "refined"
        assert old["nodes_per_tet"] == fine["nodes_per_tet"]
        assert old["case"] == fine["case"]
        assert int(fine["elements"]) == 8 * int(old["elements"])
        assert float(fine["max_force_restriction_gap_N"]) < 1e-9
        assert 0 < float(fine["L2_change_vs_fine_pct"]) < 100
    assert float(rows[2]["Fz_gap_pct"]) > 135
    assert float(rows[3]["Fz_gap_pct"]) == pytest.approx(33.553, abs=0.001)
    assert float(rows[3]["L2_change_vs_fine_pct"]) == pytest.approx(14.374, abs=0.001)
    assert float(rows[3]["peak_mm"]) == pytest.approx(16.36478, abs=1e-5)


def test_roundtrip_and_reject_changed_load(tmp_path):
    name = "tube24"
    base, task = bench.a.problem(name)
    mesh = ref.Refinement(task.surface)
    record = bench.write(
        name, base, task, mesh, *bench.solve(task, mesh), tmp_path, tmp_path / "fields"
    )
    checks = verify(tmp_path / "fields" / name, name, tmp_path)
    assert len(checks) == 4
    assert all(x["relative"] < 1e-6 for x in checks.values())
    row = record["rows"][0]
    row["tet10"]["external"]["FzN"] += 0.5
    (tmp_path / (name + ".json")).write_text(json.dumps(record))
    with pytest.raises(ValueError, match="Clipped surface"):
        web.check_case(tmp_path, name)
