"""Check the physical VTK nodes and integrate forces in a Lagrange basis.

This check reads no WebAssembly arrays. It uses the geometry, actual nodal
fields and isotropic elastic constants to recover the individual element
forces in the current frame from Cauchy stresses and spatial gradients.
"""

import argparse
import json
from pathlib import Path

import meshio
import numpy as np

from .benchmark_quadratic import DATA, read, sec

PAIRS = np.array([[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]])


def recover(mesh, rule, young=70e9, poisson=0.3):
    """Evaluate the conventional ten shape functions without an edge excess."""
    points = mesh.points
    cells = mesh.cells_dict["tetra10"]
    fields = mesh.point_data
    disp = fields["displacement_m"]
    clamp = fields["clamped"].ravel().astype(bool)
    force = fields["applied_N"]
    support = fields["reaction_N"]
    if (
        np.any(disp[clamp])
        or np.any(support[~clamp])
        or not all(np.isfinite(x).all() for x in (points, disp, force, support))
    ):
        raise ValueError("Invalid or nonfinite nodal fields")
    coef = young / (1 + poisson)
    shear = 0.5 * coef
    lam = coef * poisson / (1 - 2 * poisson)
    L, w = sec.solid_rule(rule)
    recovered = np.zeros_like(points)
    worst = 0.0
    smallest = 1e20
    for idx in np.array_split(np.arange(len(cells)), max(1, len(cells) // 720)):
        ids = cells[idx]
        X = points[ids]
        expected = X[:, PAIRS].mean(axis=2)
        np.testing.assert_allclose(X[:, 4:], expected, atol=1e-13, rtol=0)
        reference = X[:, 1:4] - X[:, :1]
        base = np.linalg.inv(reference).transpose(0, 2, 1)
        g = np.concatenate([-base.sum(1, keepdims=True), base], axis=1)
        V = np.linalg.det(reference) / 6
        if (V <= 0).any():
            raise ValueError("Inverted tetrahedron")
        first = (4 * L[None, :, :, None] - 1) * g[:, None, :, :]
        mids = np.stack(
            [
                4 * (L[None, :, a, None] * g[:, None, b] + L[None, :, b, None] * g[:, None, a])
                for a, b in PAIRS
            ],
            axis=2,
        )
        grad = np.concatenate([first, mids], axis=2)
        deformed = np.eye(3) + disp[ids].transpose(0, 2, 1)[:, None] @ grad
        J = np.linalg.det(deformed)
        if not (J > 0).all():
            raise ValueError("Deformation inverted")
        smallest = min(smallest, float(J.min()))
        B = deformed @ deformed.swapaxes(-1, -2)
        tau = shear * (B - np.eye(3)) + lam * np.log(J)[..., None, None] * np.eye(3)
        stress = tau / J[..., None, None]
        spatial = grad @ np.linalg.inv(deformed)
        loads = spatial @ stress.swapaxes(-1, -2)
        inner = (loads * (J * w * V[:, None])[..., None, None]).sum(1)
        np.add.at(recovered, ids, inner)
        if "mean_cauchy_MPa" in mesh.cell_data_dict:
            saved = mesh.cell_data_dict["mean_cauchy_MPa"]["tetra10"][idx].reshape(-1, 3, 3)
            avg = (stress * w[None, :, None, None]).sum(1) * 1e-6
            worst = max(worst, float(np.max(abs(saved - avg))))
            np.testing.assert_allclose(
                J.min(1),
                mesh.cell_data_dict["min_det_F"]["tetra10"][idx].ravel(),
                atol=1e-10,
                rtol=0,
            )
    rel = np.linalg.norm(recovered - force - support) / np.linalg.norm(force[~clamp])
    applied = force + support
    balance = np.linalg.norm(applied.sum(0))
    moment = np.linalg.norm(np.cross(points + disp, applied).sum(0))
    if not (rel < 1e-6 and balance < 0.01 and moment < 0.2 and worst < 1e-6):
        raise ValueError(f"Force or stress recovery failed {rel} {balance} {moment} {worst}")
    return {
        "relative": float(rel),
        "netN": float(balance),
        "momentNm": float(moment),
        "minJ": smallest,
        "stressMPa": worst,
        "peakMm": float(np.linalg.norm(disp, axis=1).max() * 1000),
    }


def verify(directory, root=DATA / "prisms/quadratic"):
    summary = read(root / "comparison.json")
    base = meshio.read(directory / "tet4.vtk")
    original = base.point_data["applied_N"]
    wall = np.load(directory / "wall.npy", allow_pickle=False)
    if wall.shape != (summary["direct"]["points"], 2, 3) or not np.isfinite(wall).all():
        raise ValueError("Invalid CFD wall array")
    np.testing.assert_allclose(wall[:, 1].sum(0), original.sum(0), atol=2e-7, rtol=1e-12)
    np.testing.assert_allclose(
        np.cross(wall[:, 0], wall[:, 1]).sum(0),
        np.cross(base.points, original).sum(0),
        atol=1e-5,
        rtol=1e-12,
    )
    results = {}
    for name, file, rule in (
        ("tet10", "tet10.vtu", 4),
        ("fourteen", "tet10-q14.vtu", 14),
    ):
        mesh = meshio.read(directory / file)
        np.testing.assert_array_equal(base.cells_dict["tetra"], mesh.cells_dict["tetra10"][:, :4])
        np.testing.assert_array_equal(base.points, mesh.points[: len(base.points)])
        np.testing.assert_allclose(
            mesh.point_data["applied_N"].sum(0), original.sum(0), atol=2e-7, rtol=1e-12
        )
        np.testing.assert_allclose(
            np.cross(mesh.points, mesh.point_data["applied_N"]).sum(0),
            np.cross(base.points, original).sum(0),
            atol=1e-5,
            rtol=1e-12,
        )
        if len(mesh.points) != summary["mesh"]["nodes"]:
            raise ValueError("Missing quadratic nodes")
        results[name] = check = recover(mesh, rule)
        if abs(check["peakMm"] - summary[name]["peakMm"]) > 1e-7:
            raise ValueError("Unexpected displacement")
    cuts = meshio.read(directory / "sections.vtu")
    fields = cuts.cell_data_dict
    forces = fields["force_N"]["triangle"]
    eta = fields["eta"]["triangle"].ravel()
    side = fields["side"]["triangle"].ravel()
    for row in summary["rows"]:
        chosen = (eta == row["eta"]) & (side == row["side"])
        if chosen.sum() != row["triangles"]:
            raise ValueError("Missing section triangles")
        np.testing.assert_allclose(
            forces[chosen].sum(0),
            [row["tet10"]["fromPlane"][k] for k in ("FxN", "FyN", "FzN")],
            rtol=0,
            atol=1e-5,
        )
    return results


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("fields", type=Path)
    print(json.dumps(verify(p.parse_args().fields), indent=2))


if __name__ == "__main__":
    main()
