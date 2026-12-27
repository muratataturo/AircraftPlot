"""Export verified TET10 solids, deformed section samples and wall data."""

import argparse
from pathlib import Path

import meshio
import numpy as np

from . import benchmark_quadratic as study
from .package_prisms import archive
from .quadratic_web import check

NOTICE = """# Nonlinear full-span CRM wing–body

Open fields/comparison.vtm in ParaView. Select one block at a time.
Apply Warp By Vector to displacement_m, with a scale of 1 for true
deformation or e.g. 80 for a clearer illustration. Use the unwarped
blocks to compare stresses in reference coordinates.

The TET4 baseline and both TET10 solutions share identical tetrahedral
geometry and three-dimensional aerodynamic loading. The TET10 stress
tensor is a reference-volume quadrature average. Peak von Mises stress
and minimum det F are sampled across the indicated rule within each
element. Sections carry direct triangle-average Cauchy stress and the
resultant traction in N on each reference triangle, positive from the
inboard body toward the selected tip. Sum the force vectors by station.
Moment totals in sections.csv use full integration, including changes
in lever arm across each triangle. Use the CSV for moments.

The wall.npy array has shape (wall points, 2, 3). Its second axis holds
the original SU2 point position in m and the corresponding pressure plus
viscous load in N. It allows a direct transfer sensitivity check. The
underlying CFD and NASA geometry retain their source attributions.
See methods.md for assumptions, sources and reproduction steps.
Verify SHA256SUMS from the extracted directory. LICENSE covers project software.
"""

BLOCKS = """<?xml version="1.0"?>
<VTKFile type="vtkMultiBlockDataSet" version="1.0" byte_order="LittleEndian">
  <vtkMultiBlockDataSet>
    <DataSet index="0" name="Linear basis TET4" file="tet4.vtk"/>
    <DataSet index="1" name="Quadratic basis TET10 Q4" file="tet10.vtu"/>
    <DataSet index="2" name="Quadratic basis TET10 Q14" file="tet10-q14.vtu"/>
    <DataSet index="3" name="Reference sections TET10 Q4" file="sections.vtu"/>
  </vtkMultiBlockDataSet>
</VTKFile>
"""


def stress_data(model):
    sp = model.space
    positions, weights = model.quad
    count = len(sp.cells)
    avg = np.empty((count, 9))
    peak = np.empty(count)
    det = np.empty(count)
    for rows in np.array_split(np.arange(count), max(1, count // 768)):
        _, stress, _, _, J = study.sec.field(
            sp.xyz[sp.tets[rows]],
            model.u[sp.cells[rows]],
            positions[None],
            *model.material,
        )
        avg[rows] = np.einsum("eqij,q->eij", stress, weights).reshape(-1, 9) * 1e-6
        dev = stress - np.eye(3) * np.trace(stress, axis1=-2, axis2=-1)[..., None, None] / 3
        peak[rows] = np.sqrt(1.5 * (dev * dev).sum((-1, -2))).max(1) * 1e-6
        det[rows] = J.min(1)
    return {"mean_cauchy_MPa": [avg], "peak_mises_MPa": [peak], "min_det_F": [det]}


def solid(model, solution):
    sp = model.space
    reactions = solution.internal - model.surface.forces
    reactions[~sp.fixed] = 0
    point_data = {
        "displacement_m": sp.lagrange(solution.coefficients),
        "reaction_N": sp.physical_forces(reactions),
        "applied_N": sp.physical_forces(model.surface.forces),
        "clamped": sp.fixed.astype("u1"),
    }
    return meshio.Mesh(
        np.vstack([sp.xyz, sp.midpoints()]),
        [("tetra10", sp.cells)],
        point_data=point_data,
        cell_data=stress_data(model),
    )


def planes(model):
    sp = model.space
    points, moves, stations, side_id, mean, traction, ids = [], [], [], [], [], [], []
    for eta, wbl, _ in study.layout:
        for side in (-1, 1):
            res = model.cut(wbl * 0.0254 * side, side, samples=True)["samples"]
            index = res["cell"]
            tri = res["triangles"]
            r = sp.xyz[sp.tets[index]]
            xi = (tri - r[:, :1]) @ np.linalg.inv(r[:, 1:] - r[:, :1])
            L = np.concatenate([1 - xi.sum(2, keepdims=True), xi], axis=2)
            displacement = study.sec.basis(L, study.q.EDGES) @ model.u[sp.cells[index]]
            weights = res["weightsM2"]
            s = (weights[..., None, None] * res["cauchyPa"]).sum(1) / weights.sum(1)[:, None, None]
            points.append(tri.reshape(-1, 3))
            moves.append(displacement.reshape(-1, 3))
            stations.append(np.full(len(index), eta))
            side_id.append(np.full(len(index), side, dtype="i4"))
            mean.append(1e-6 * s.reshape(-1, 9))
            traction.append(res["tractionN"].sum(1))
            ids.append(index)
    x = np.concatenate(points)
    return meshio.Mesh(
        x,
        [("triangle", np.arange(len(x), dtype="i4").reshape(-1, 3))],
        point_data={"displacement_m": np.concatenate(moves)},
        cell_data={
            "eta": [np.concatenate(stations)],
            "side": [np.concatenate(side_id)],
            "source_tetrahedron": [np.concatenate(ids)],
            "mean_cauchy_MPa": [np.concatenate(mean)],
            "force_N": [np.concatenate(traction)],
        },
    )


def fields(root, b, face, main, high, wall):
    root.mkdir(parents=True, exist_ok=False)
    (root / "tet4.vtk").write_bytes(b.vtk("solid"))
    (root / "comparison.vtm").write_text(BLOCKS, encoding="utf-8")
    if wall is not None:
        np.save(root / "wall.npy", wall, allow_pickle=False)
    model = study.sec.SectionModel(face, main.coefficients)
    solid(model, main).write(root / "tet10.vtu")
    planes(model).write(root / "sections.vtu")
    stronger = study.sec.SectionModel(face, high.coefficients, rule=14)
    solid(stronger, high).write(root / "tet10-q14.vtu")


def package(directory, out, root=study.DATA / "prisms/quadratic"):
    from .verify_quadratic import verify

    data = study.read(root / "comparison.json")
    check(data, root)
    verify(directory, root)
    if (directory / "comparison.vtm").read_text() != BLOCKS:
        raise ValueError("Unexpected multiblock references")
    with archive(out, notice=NOTICE) as add:
        add("methods.md", root / "README.md")
        for name in ("comparison.json", "sections.csv"):
            add(name, root / name)
        for name in (
            "tet4.vtk",
            "tet10.vtu",
            "tet10-q14.vtu",
            "sections.vtu",
            "wall.npy",
            "comparison.vtm",
        ):
            add("fields/" + name, directory / name)
        for name in ("audit.json", "grid.json", "wing.cfg"):
            add("input/" + name, study.SOURCE / name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fields", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    package(args.fields, args.output)


if __name__ == "__main__":
    main()
