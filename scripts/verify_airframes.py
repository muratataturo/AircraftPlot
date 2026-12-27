"""Verify a downloaded airframe with physical Lagrange fields and section sums."""

import argparse
import json
from pathlib import Path

import meshio
import numpy as np

from .airframe_web import CASES, COMPONENTS, OUT, check_case
from .verify_quadratic import PAIRS, recover


def interpolation(base, mesh):
    """Restrict all applied quadratic nodal forces to each original linear DOF."""
    nv = len(base.points)
    t = base.cells_dict["tetra"]
    q = mesh.cells_dict["tetra10"]
    np.testing.assert_array_equal(t, q[:, :4])
    np.testing.assert_array_equal(base.points, mesh.points[:nv])
    fixed = base.point_data["clamped"].ravel().astype(bool)
    held = mesh.point_data["clamped"].ravel().astype(bool)
    np.testing.assert_array_equal(fixed, held[:nv])
    unique, first = np.unique(q[:, 4:].ravel(), return_index=True)
    np.testing.assert_array_equal(unique, np.arange(nv, len(mesh.points)))
    edges = t[:, PAIRS].reshape(-1, 2)
    ends = edges[first]
    np.testing.assert_array_equal(
        np.sort(ends[q[:, 4:].ravel() - nv], axis=1), np.sort(edges, axis=1)
    )
    np.testing.assert_array_equal(mesh.points[nv:], base.points[ends].mean(1))
    np.testing.assert_array_equal(held[nv:], fixed[ends].all(1))
    f = mesh.point_data["applied_N"]
    work = f[:nv].copy()
    for col in (0, 1):
        np.add.at(work, ends[:, col], 0.5 * f[nv:])
    np.testing.assert_allclose(base.point_data["applied_N"], work, atol=1e-8, rtol=1e-10)


def sections(base, cuts, data):
    fields = {k: values["triangle"] for k, values in cuts.cell_data_dict.items()}
    ij = fields["section_id"].ravel()
    xyz = cuts.points[cuts.cells_dict["triangle"]]
    parent = fields["parent"].ravel()
    if (
        len(ij) != data["preview"]["triangles"]
        or parent.min() < 0
        or parent.max() >= data["mesh"]["tetrahedra"]
    ):
        raise ValueError("Missing or invalid section parent")
    t = base.points[base.cells_dict["tetra"][parent]]
    l = (xyz - t[:, :1]) @ np.linalg.inv(t[:, 1:] - t[:, :1])
    if not (l.min() >= -1e-7 and l.sum(2).max() <= 1 + 1e-7):
        raise ValueError("Section vertices lie outside their parent cells")
    areas = np.linalg.norm(np.cross(xyz[:, 1] - xyz[:, 0], xyz[:, 2] - xyz[:, 0]), axis=1) * 0.5
    for i, row in enumerate(data["rows"]):
        sel = ij == i
        k = "xyz".index(row["axis"])
        if (
            sel.sum() != row["triangles"]
            or not (fields["axis"].ravel()[sel] == k).all()
            or not (fields["side"].ravel()[sel] == row["side"]).all()
        ):
            raise ValueError("Changed section indices")
        np.testing.assert_allclose(xyz[sel, :, k], row["stationM"], rtol=0, atol=1e-10)
        np.testing.assert_allclose(areas[sel].sum(), row["tet10"]["areaM2"], rtol=1e-10)
        totals = np.concatenate([fields[n][sel].sum(0) for n in ("force_N", "moment_Nm")])
        target = [row["tet10"]["fromPlane"][c] for c in COMPONENTS]
        np.testing.assert_allclose(totals, target, rtol=1e-10, atol=1e-5)


def verify(directory, name, root=OUT):
    return verify_fields(directory, check_case(root, name))


def verify_fields(directory, d):
    base = meshio.read(directory / "tet4.vtk")
    peak = np.linalg.norm(base.point_data["displacement_m"], axis=1).max() * 1000
    np.testing.assert_allclose(peak, d["tet4"]["peakMm"], atol=1e-8)
    results = {}
    first = None
    for key, filename, rule in (
        ("tet10", "tet10.vtu", 4),
        ("fourteen", "tet10-q14.vtu", 14),
    ):
        mesh = meshio.read(directory / filename)
        if len(mesh.points) != d["mesh"]["nodes"]:
            raise ValueError("Different node count")
        interpolation(base, mesh)
        checked = recover(mesh, rule, young=d["youngGPa"] * 1e9, poisson=d["poisson"])
        np.testing.assert_allclose(checked["peakMm"], d[key]["peakMm"], rtol=0, atol=1e-7)
        np.testing.assert_allclose(checked["minJ"], d[key]["stats"]["minJ"], rtol=0, atol=1e-9)
        results[key] = checked
        move = mesh.point_data["displacement_m"]
        if first is not None:
            gap = np.linalg.norm(move - first, axis=1).max() * 1e6
            np.testing.assert_allclose(gap, d["fourteen"]["maxDifferenceUm"], rtol=0, atol=1e-7)
        first = move
    sections(base, meshio.read(directory / "sections.vtu"), d)
    return results


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("fields", type=Path)
    p.add_argument("--case", choices=CASES)
    p.add_argument("--data", type=Path, default=OUT)
    args = p.parse_args()
    for name in [args.case] if args.case else CASES:
        print(name, json.dumps(verify(args.fields / name, name, args.data)), flush=True)


if __name__ == "__main__":
    main()
