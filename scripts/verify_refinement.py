"""Verify refined fields, nested geometry, surface work and force equilibrium."""

import argparse
from pathlib import Path

import meshio
import numpy as np

from . import benchmark_airframes as studies
from .benchmark_refinement import refine
from .refinement_web import CASES, OUT, check_case
from .verify_airframes import verify_fields


def lagrange(pts):
    """Conventional TET10 polynomials with true midpoint displacement DOFs."""
    from .verify_quadratic import PAIRS

    return np.concatenate((pts * (2 * pts - 1), 4 * np.prod(pts[..., PAIRS], axis=-1)), axis=-1)


def verify_changes(refined, coarse, current, expected):
    """Recompute the two norms and applied work from physical nodes only.

    Evaluate Cartesian child coordinates in the parent simplex. This avoids
    calling the hierarchical prolongation and the comparison mass matrix.
    """
    sp = refined.space
    parent = refined.parent.space
    np.testing.assert_array_equal(coarse.points, sp.xyz)
    np.testing.assert_array_equal(coarse.cells_dict["tetra10"], parent.cells)
    np.testing.assert_array_equal(current.cells_dict["tetra10"], sp.cells)
    np.testing.assert_allclose(
        current.points, np.vstack((sp.xyz, sp.midpoints())), atol=1e-13, rtol=0
    )
    np.testing.assert_allclose(
        coarse.point_data["applied_N"],
        parent.physical_forces(refined.parent.forces),
        atol=1e-9,
        rtol=1e-10,
    )
    q, w = studies.b.sec.solid_rule(14)
    n = lagrange(q)
    disp = coarse.point_data["displacement_m"]
    after = current.point_data["displacement_m"]
    difference = current.point_data["change_from_original_m"]
    num = den = 0.0
    for ix in np.array_split(np.arange(len(sp.tets)), max(1, len(sp.tets) // 1000)):
        nodes = sp.cells[ix]
        p = current.points[nodes]
        src = parent.cells[refined.child_of[ix]]
        a = coarse.points[src[:, :4]]
        l = (p - a[:, :1]) @ np.linalg.inv(a[:, 1:] - a[:, :1])
        shape = lagrange(np.concatenate((1 - l.sum(2, keepdims=True), l), axis=2))
        estimate = shape @ disp[src]
        jump = after[nodes] - estimate
        np.testing.assert_allclose(jump, difference[nodes], atol=3e-12, rtol=1e-9)
        v = np.linalg.det(p[:, 1:4] - p[:, :1]) / 6
        num += float(v @ (((n @ jump) ** 2).sum(2) @ w))
        den += float(v @ (((n @ after[nodes]) ** 2).sum(2) @ w))
    ratios = expected["tet10"]
    np.testing.assert_allclose(np.sqrt(num / den), ratios["relativeL2"], atol=1e-9, rtol=1e-8)
    np.testing.assert_allclose(
        np.linalg.norm(difference, axis=1).max() * 1e3,
        ratios["peakChangeMm"],
        atol=1e-8,
        rtol=1e-8,
    )
    for mesh, field, ref in (
        (coarse, disp, "parentWorkJ"),
        (current, after - difference, "restrictedWorkJ"),
    ):
        work = np.vdot(mesh.point_data["applied_N"], field)
        np.testing.assert_allclose(work, expected[ref], atol=1e-8, rtol=1e-9)


def verify(directory, name, root=OUT):
    d = check_case(root, name)
    checks = verify_fields(directory, d)
    _, task = studies.problem(name)
    refined = refine.Refinement(task.surface)
    sp = refined.space
    before = meshio.read(directory / "original-tet4.vtk")
    np.testing.assert_array_equal(before.points, task.space.xyz)
    np.testing.assert_array_equal(before.cells_dict["tetra"], task.space.tets)
    np.testing.assert_allclose(before.point_data["displacement_m"], task.u4, rtol=1e-8, atol=1e-11)
    np.testing.assert_allclose(
        before.point_data["applied_N"],
        task.surface.forces[: task.space.n],
        rtol=1e-9,
        atol=1e-9,
    )
    base = meshio.read(directory / "tet4.vtk")
    np.testing.assert_array_equal(base.points, sp.xyz)
    np.testing.assert_array_equal(base.cells_dict["tetra"], sp.tets)
    np.testing.assert_array_equal(base.point_data["clamped"].ravel().astype(bool), sp.fixed[: sp.n])
    f = base.point_data["applied_N"]
    np.testing.assert_allclose(f, refined.surface.forces[: sp.n], atol=1e-9, rtol=1e-10)
    high = meshio.read(directory / "tet10.vtu")
    from .verify_quadratic import recover

    coarse = meshio.read(directory / "original-tet10.vtu")
    checks["original"] = recover(
        coarse, 4, young=task.material["young_pa"], poisson=task.material["poisson"]
    )
    verify_changes(refined, coarse, high, d["transfer"])
    np.testing.assert_allclose(
        high.point_data["applied_N"],
        sp.physical_forces(refined.surface.forces),
        rtol=1e-10,
        atol=1e-9,
    )
    old = sp.zeros()
    old[: task.space.n] = task.u4
    old[task.space.n : sp.n] = task.u4[task.space.edge].mean(1)
    values = sp.zeros()
    values[: sp.n] = u = base.point_data["displacement_m"]
    np.testing.assert_allclose(
        base.point_data["change_from_original_m"], u - old[: sp.n], atol=1e-12
    )
    p1 = refine.difference(sp, old, values)
    for key, value in p1.items():
        np.testing.assert_allclose(value, d["transfer"]["tet4"][key], atol=1e-8, rtol=1e-7)
    # Recover P1 nodal forces using spatial gradients and the exported
    # Cauchy tensor. This also checks the units and stress component order.
    sigma = base.cell_data_dict["mean_cauchy_MPa"]["tetra"].reshape(-1, 3, 3) * 1e6
    current = base.points + u
    nodal = studies.b.resultants.nodal_forces(current[sp.tets], sigma)
    inner = np.zeros_like(f)
    np.add.at(inner, sp.tets, nodal)
    supports = base.point_data["reaction_N"]
    free = ~sp.fixed[: sp.n]
    relative = float(np.linalg.norm(inner - f - supports) / np.linalg.norm(f[free]))
    if not (relative < 1e-6 and not np.any(u[~free]) and not np.any(supports[free])):
        raise ValueError("Invalid fine TET4 stress, support or force")
    checks["tet4"] = {"relative": relative}
    return checks


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("fields", type=Path)
    p.add_argument("--case", choices=CASES)
    p.add_argument("--data", type=Path, default=OUT)
    options = p.parse_args()
    for name in [options.case] if options.case else CASES:
        checks = verify(options.fields / name, name, options.data)
        print(name, {k: v["relative"] for k, v in checks.items()}, flush=True)


if __name__ == "__main__":
    main()
