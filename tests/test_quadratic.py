"""Analytical, work-conjugacy and data-replay tests for both solid interpolation orders."""

import itertools
import math
from copy import deepcopy

import numpy as np
import pytest

from scripts import benchmark_quadratic as bench
from scripts import quadratic_web as web

sec, q = bench.sec, bench.q
TOP = np.array([[2, 3, 7], [2, 6, 7]])
ROOT = web.DIR / "quadratic"


def block():
    p = np.array([[i % 2, (i // 2) % 2, i // 4] for i in range(8)], dtype=float)
    t = np.array([[0, i, i + j, 7] for i, j, _ in itertools.permutations([1, 2, 4])])
    for e in t:
        if np.linalg.det(p[e[1:]]) < 0:
            e[1], e[2] = e[2], e[1]
    return q.Space(p, t, p[:, 1] == 0)


def corner(traction):
    return 0.5 * (traction + traction.sum(1, keepdims=True)) / 12


@pytest.mark.parametrize(("dim", "order", "count"), [(2, 4, 6), (3, 2, 4), (3, 5, 14)])
def test_positive_rules_integrate_every_monomial(dim, order, count):
    L, w = sec.triangle_rule() if dim == 2 else sec.solid_rule(count)
    assert len(w) == count and w.min() > 0 and L.min() > 0
    np.testing.assert_allclose(L.sum(1), 1, rtol=0, atol=2e-15)
    for degree in itertools.product(range(order + 1), repeat=dim + 1):
        if sum(degree) > order:
            continue
        exact = (
            math.factorial(dim)
            * math.prod(map(math.factorial, degree))
            / math.factorial(dim + sum(degree))
        )
        assert abs(w @ np.prod(L**degree, axis=1) - exact) < 3e-15


@pytest.mark.parametrize("rule", [4, 14])
@pytest.mark.parametrize("large", [False, True])
def test_uniaxial_finite_stretch(rule, large):
    sp = block()
    E = 1e6
    p = 8e4
    load = np.zeros((2, 3, 3))
    load[:, :, 1] = p / 6
    face = sec.Surface(sp, TOP, load)
    sol = q.solve(
        sp, face.forces, young_pa=E, poisson=0, large=large, rule=rule, tolerance=1e-10, batch=1
    )
    X = np.vstack([sp.xyz, sp.midpoints()])
    strain = p / E + (math.sqrt(1 + (p / E) ** 2) - 1 if large else 0)
    expected = np.zeros_like(X)
    expected[:, 1] = X[:, 1] * strain
    np.testing.assert_allclose(sp.lagrange(sol.coefficients), expected, atol=5e-11, rtol=0)
    m = sec.SectionModel(face, sol.coefficients, young_pa=E, poisson=0, large=large, rule=rule)
    for y in (0.15, 0.5, 0.77):
        check = m.cut(y, samples=True)
        assert check["areaM2"] == pytest.approx(1)
        assert check["fromPlane"]["FyN"] == pytest.approx(p)
        assert check["external"]["FyN"] == pytest.approx(p)
        assert check["meanDisplacementM"][1] == pytest.approx(y * strain)
        assert max(map(abs, check["nodeDifference"].values())) < 5e-5
        assert max(map(abs, check["planeDifference"].values())) < 5e-5
    assert sol.history[-1] == sol.stats and sol.stats["relative"] < 1e-10


@pytest.mark.parametrize("rule", [4, 14])
def test_pure_bending_exact_quadratic_field_and_normal_force_moment(rule):
    E, k = 2e8, 0.004
    sp = block()
    traction = np.zeros((2, 3, 3))
    traction[:, :, 1] = -E * k * (sp.xyz[TOP, 2] - 0.5)
    face = sec.Surface(sp, TOP, corner(traction))
    s = q.solve(sp, face.forces, young_pa=E, poisson=0, large=False, rule=rule, tolerance=1e-10)
    r = np.vstack([sp.xyz, sp.midpoints()])
    u = np.zeros_like(r)
    u[:, 1] = -k * r[:, 1] * (r[:, 2] - 0.5)
    u[:, 2] = 0.5 * k * r[:, 1] ** 2
    np.testing.assert_allclose(sp.lagrange(s.coefficients), u, atol=1e-13, rtol=0)
    assert s.stats["strainEnergyJ"] == pytest.approx(E * k * k / 24, rel=1e-10)
    model = sec.SectionModel(face, s.coefficients, young_pa=E, poisson=0, large=False, rule=rule)
    for y in (0.1, 0.4, 0.5, 0.66, 0.8):
        cut = model.cut(y)
        for key in ("external", "fromPlane", "fromNodes", "externalAtNodes"):
            assert cut[key]["MxNm"] == pytest.approx(E * k / 12, rel=1e-10)
            assert abs(cut[key]["FyN"]) < 1e-7


def test_surface_recovery_independent_of_face_storage_and_work_invariance():
    sp = block()
    x = sp.xyz[TOP]
    traction = 1000 * x + [5, -10, 20]
    face = sec.Surface(sp, TOP, corner(traction))
    nodal = face.forces[: sp.n]
    for ids in (TOP, TOP[::-1], TOP[::-1, ::-1]):
        from_vertices = sec.Surface.from_nodal(sp, ids, nodal)
        np.testing.assert_allclose(from_vertices.forces, face.forces, atol=1e-11)
    u = np.random.default_rng(116).normal(size=face.forces.shape)
    f = sp.physical_forces(face.forces)
    np.testing.assert_allclose((f * sp.lagrange(u)).sum(), (face.forces * u).sum(), rtol=1e-13)
    np.testing.assert_allclose(f.sum(0), nodal.sum(0), atol=1e-11)
    np.testing.assert_allclose(
        np.cross(np.vstack([sp.xyz, sp.midpoints()]), f).sum(0),
        np.cross(sp.xyz, nodal).sum(0),
        atol=1e-11,
    )


def test_signed_clipping_conserves_a_linear_traction_with_quadratic_lever_arm():
    sp = block()
    faces = np.array([[0, 2, 6], [0, 4, 6]])
    tr = np.zeros((2, 3, 3))
    tr[:, :, 2] = 100 * (1 + sp.xyz[faces, 1])
    surf = sec.Surface(sp, faces, corner(tr))
    # x displacement y^2. The projected moment about y is -∫ y² t_z.
    u = sp.zeros()
    u[: sp.n, 0] = sp.xyz[:, 1] ** 2
    u[sp.n :, 0] = sp.midpoints()[:, 1] ** 2 - u[sp.edge, 0].mean(1)
    for y in (0, 0.01, 0.25, 0.49, 0.5, 0.95, 1):
        a = surf.applied(y, 1, np.zeros(3), u)
        b = surf.applied(y, -1, np.zeros(3), u)
        assert abs(a[2] - 100 * (1.5 - y - y * y / 2)) < 1e-10
        assert abs(a[4] + 100 * ((1 - y**3) / 3 + (1 - y**4) / 4)) < 1e-10
        np.testing.assert_allclose(
            a + b, [0, 0, 150, 100 * (1 / 2 + 1 / 3), -100 * (1 / 3 + 1 / 4), 0], atol=1e-9
        )


def test_reject_unphysical_inputs_and_unresolved_iterations():
    sp = block()
    f = sp.zeros()
    with pytest.raises(q.SolverError):
        q.solve(sp, f)
    f[7, 0] = 12345
    with pytest.raises(q.SolverError):
        q.solve(sp, f, limit=1)
    with pytest.raises(ValueError):
        q.solve(sp, f, rule=1)
    with pytest.raises(ValueError):
        q.solve(sp, f, poisson=0.5)
    with pytest.raises(ValueError):
        q.solve(sp, f, initial=np.ones_like(f))
    with pytest.raises(ValueError):
        sec.Surface.from_nodal(sp, TOP, np.ones((sp.n, 3)))
    with pytest.raises(ValueError):
        sec.Surface.from_nodal(sp, np.array([[0, 0, 1]]), f[: sp.n])


def test_archive_and_public_inputs_verified_before_publication(tmp_path):
    data = web.read(ROOT / "comparison.json")
    web.publish(ROOT, tmp_path / "public", tmp_path / "index")
    assert data["tet10"]["stats"]["freeNodes"] == 116802
    for key, expected in (("tet4", 0.4569608), ("tet10", 0.0009920)):
        x = [r[key] for r in data["rows"]]
        den = sum(abs(r["external"]["MxNm"]) for r in x)
        num = sum(abs(r["planeDifference"]["MxNm"]) for r in x)
        assert num / den == pytest.approx(expected, abs=1e-7)
    bad = deepcopy(data)
    bad["direct"]["maxDifferenceUm"] = 2
    with pytest.raises(ValueError):
        web.check(bad, ROOT)
