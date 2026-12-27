"""Read the archived files, verify p-k equations and the exported complex fields.

This does not use the solver's interpolation or root-finding code. An optional
input archive also permits reconstructing the complete symmetric pressure
solution via the upstream all-panel kernel.
"""

import argparse
import csv
import json
from hashlib import sha256
from pathlib import Path

import meshio
import numpy as np
from scipy.interpolate import make_interp_spline


def verify(folder, source=None):
    path = folder / "reference"
    record = json.loads((path / "result.json").read_bytes())
    for name, digest in record["sha256"].items():
        if Path(name).name != name or sha256((path / name).read_bytes()).hexdigest() != digest:
            raise ValueError("Modified archive member")
    with (path / "tracks.csv").open(encoding="ascii") as f:
        rows = list(csv.DictReader(f))
    columns = {k: np.array([float(r[k]) for r in rows]) for k in rows[0]}
    with np.load(path / "table.npz", allow_pickle=False) as t:
        modes, om, k, values = t["modes"], t["omega"], t["k"], t["force"]
    with np.load(path / "coefficients.npz", allow_pickle=False) as z:
        u = z["coefficients"]
    with np.load(path / "neutral-1.npz", allow_pickle=False) as z:
        movement, jump, coord, panels = (
            z[name] for name in ("movement", "jump", "coordinates", "corners")
        )
    header = record["model"]
    angular = header["velocityMps"] * 2 / header["chordM"]
    interp = make_interp_spline(k, values, k=3)
    f = 2 * np.pi * columns["frequencyHz"]
    s = columns["growthPerS"] + 1j * f
    q = columns["pressurePa"]
    residual = []
    for start in range(0, len(s), 200):
        j = slice(start, start + 200)
        matrix = interp(f[j] / angular)
        effective = matrix.real + (s[j] / f[j])[:, None, None] * matrix.imag
        a = (om**2 + s[j, None] ** 2) * u[j]
        b = q[j, None] * np.einsum("ijk,ik->ij", effective, u[j])
        norm = np.linalg.norm((om**2 + abs(s[j, None]) ** 2) * u[j], axis=1)
        residual.extend(np.linalg.norm(a - b, axis=1) / norm)
    trajectory = np.max(residual)
    peak = np.linalg.norm(movement, axis=1)
    amplitude = np.sqrt((peak**2 + abs((movement * movement).sum(axis=1))) / 2).max()
    reconstruction = np.linalg.norm((modes @ coord).reshape(-1, 6)[:, :3] - movement)
    mesh = meshio.read(path / "neutral-1-structure.vtk")
    aero = meshio.read(path / "neutral-1-pressure.vtk")
    visible = mesh.point_data["U_real_m"] + 1j * mesh.point_data["U_imag_m"]
    jump_pa = (
        aero.cell_data["deltaP_real_Pa"][0].ravel()
        + 1j * aero.cell_data["deltaP_imag_Pa"][0].ravel()
    )
    field = record["direct"][0]
    if not (
        len(rows) == len(u) == sum(record["analysis"]["lengths"])
        and trajectory < 1e-7
        and reconstruction < 1e-11
        and abs(amplitude - 0.001) < 1e-13
        and np.array_equal(visible, movement)
        and [len(block.data) for block in mesh.cells] == header["elements"]
        and np.array_equal(aero.points.reshape(-1, 4, 3), panels)
        and np.allclose(jump_pa, jump * field["pressurePa"], rtol=1e-12, atol=1e-13)
    ):
        raise ValueError("Flutter history or VTK verification failed")
    checks = {
        "points": len(rows),
        "maxRelativeResidual": float(trajectory),
        "reconstructionM": float(reconstruction),
        "peakM": float(amplitude),
    }
    if source is not None:
        from panelaero import DLM

        from .benchmark_flutter import aero as api
        from .benchmark_flutter import study

        wing = study.source.load(source)
        grid = api.lattice(wing.panels)
        mode = api.transfer(wing, grid, modes)
        frequency = 2 * field["k"] / header["chordM"]
        full = DLM.calc_Qjj(api.reflect(grid.grid), Ma=header["mach"], k=frequency)
        normal = (mode.slope + 1j * frequency * mode.control) @ coord
        cp = -full @ np.tile(normal, 2)
        difference = np.linalg.norm(cp - np.tile(jump, 2)) / np.linalg.norm(cp)
        force = mode.load.T @ (grid.grid["A"] * cp[: len(jump)])
        mass = (om**2 - (field["k"] * angular) ** 2) * coord
        eq = np.linalg.norm(mass - field["pressurePa"] * force) / np.linalg.norm(mass)
        if not (difference < 1e-10 and eq < 1e-8):
            raise ValueError("Dense neutral solution does not balance")
        checks.update(fullPanelRelative=float(difference), harmonicRelative=float(eq))
    return checks


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    print(json.dumps(verify(args.folder, args.source), indent=2))
