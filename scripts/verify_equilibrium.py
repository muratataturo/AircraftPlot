"""Check a moving Euler/TET4 interface using only the exported fields.

Accepts bonded-skin cases from scripts.benchmark_equilibrium. No CFD or FEM
kernel is used here. The calculation checks the exported discrete solution,
not the constitutive assumptions, the mesh resolution or physical accuracy.
"""

import argparse
import json
import struct
from hashlib import sha256
from pathlib import Path

import meshio
import numpy as np

from .verify_relief import read, verify

HEADER = struct.Struct("<8s4I5d32s")


def compare(a, b, limit=1e-10):
    np.testing.assert_allclose(a, b, atol=limit, rtol=limit, equal_nan=False)


def geometry(source, moved, audit):
    """Recover connectivity and check the exact moving grid and signed volumes."""
    raw = Path(source).read_bytes()
    magic, n, m, w, nfar, area, length, *rest = HEADER.unpack_from(raw)
    if (
        magic != b"AEROEUL1"
        or len(raw) != HEADER.size + 24 * n + 16 * m + 12 * w + 4 * nfar
        or min(n, m, w, nfar) < 1
        or len(raw) > 16 * 1024**2
        or area <= 0
        or length <= 0
        or sha256(raw).hexdigest() != audit["inputs"]["gridSHA256"]
    ):
        raise ValueError("Original grid differs from the recorded coupling")
    x0 = np.frombuffer(raw, "<f8", 3 * n, offset=HEADER.size).reshape(n, 3)
    indices = np.frombuffer(raw, "<u4", offset=HEADER.size + 24 * n)
    if indices.max() >= n or moved.shape != x0.shape or not np.isfinite(moved).all():
        raise ValueError("Invalid moving grid")
    cells = indices[: 4 * m].reshape(m, 4)
    faces = indices[4 * m : -nfar].reshape(w, 3)
    far = indices[-nfar:]
    np.testing.assert_array_equal(x0[far], moved[far])
    digest = sha256(raw[: HEADER.size] + moved.astype("<f8").tobytes() + indices.tobytes())
    end = audit["steps"][-1]
    if end["gridSHA256"] != digest.hexdigest():
        raise ValueError("Incorrect final fluid coordinates")

    def six_volume(y):
        p, q, r = (y[:, 1:] - y[:, :1]).transpose(1, 0, 2)
        return np.einsum("ij,ij->i", p, np.cross(q, r))

    lo, hi = np.inf, 0
    for i in range(0, len(cells), 32768):
        ids = cells[i : i + 32768]
        base = six_volume(x0[ids])
        if np.any(base <= 0):
            raise ValueError("Nonpositive original volume")
        ratio = six_volume(moved[ids]) / base
        if not np.isfinite(ratio).all() or ratio.min() < 0.2 or ratio.max() > 5:
            raise ValueError("Invalid deformed volume")
        lo = min(lo, ratio.min())
        hi = max(hi, ratio.max())
    compare([lo, hi], [end["minFluidJ"], end["maxFluidJ"]])
    return x0, cells, faces, area, length, np.array(rest[:3]), rest[3]


def check(folder, grid):
    """Integrate the pressure at actual wall coordinates and check the FEM."""
    folder = Path(folder)
    a = read(folder / "coupling.json")
    out = folder / "final"
    q = read(out / "report.json")
    data = read(out / "loads.json")
    pressure = data["pressure"]
    flow = meshio.read(out / "flow.vtk")
    skin = meshio.read(out / "skin.vtk")
    xyz = np.load(out / "xyz.npy", allow_pickle=False)
    base, cells, faces, area, length, pole, stl = geometry(grid, xyz, a)
    s = q["stats"]
    end = a["steps"][-1]
    if (
        not a["settled"]
        or not end["settled"]
        or not s["settled"]
        or sha256((out / "loads.stl").read_bytes()).digest() != stl
        or data["geometry"]["sha256"] != stl.hex()
        or sha256((out / "loads.tet").read_bytes()).hexdigest() != data["tetraSha256"]
        or q["inputs"]["gridSHA256"] != end["gridSHA256"]
        or s["cells"] != len(cells)
        or s["faces"] != len(faces)
    ):
        raise ValueError("Mismatched or incomplete solution")
    for key in ("method", "angle", "mach", "sideslip", "staticPa", "kernelSHA256"):
        if q["inputs"][key] != a["inputs"][key]:
            raise ValueError("Flight conditions changed between iterations")
    for key in ("angle", "mach", "sideslip"):
        if a["inputs"][key] != pressure[key]:
            raise ValueError("Pressure record uses another case")
    np.testing.assert_array_equal(flow.cells_dict["tetra"], cells)
    np.testing.assert_array_equal(flow.points, xyz.astype("f4"))
    nodes = flow.point_data
    density = nodes["Density_ratio"].ravel().astype(float)
    mach = a["inputs"]["mach"]
    cp = nodes["Cp"].ravel().astype(float)
    ratio = 1 + 0.7 * mach**2 * cp
    compare(0.7 * a["inputs"]["staticPa"] * mach**2, pressure["dynamicPa"])
    if np.min(density) <= 0 or np.min(ratio) <= 0:
        raise ValueError("Nonpositive thermodynamic state")
    speed = np.linalg.norm(nodes["Velocity_over_a_inf"].astype(float), axis=1)
    difference = float(np.max(np.abs(nodes["Mach"].ravel() - speed * np.sqrt(density / ratio))))
    if not difference < 2e-6:
        raise ValueError("Mach, pressure, velocity and density disagree")
    flat = faces.ravel()
    wall, first = np.unique(flat, return_index=True)
    current = xyz[flat]
    np.testing.assert_array_equal(skin.points, base[flat].astype("f4"))
    compare(skin.points + skin.point_data["CFD_wall_displacement_m"], current)
    motions = np.array(pressure["motionM"]).reshape(-1, 3)
    compare(skin.point_data["CFD_wall_displacement_m"][np.sort(first)], motions)
    applied = xyz[wall] - base[wall]
    displacement = skin.point_data["bonded_displacement_m"][first]
    gap = displacement - applied
    gap_mm = np.max(np.linalg.norm(gap, axis=1)) * 1000
    relative = np.linalg.norm(gap) / max(1e-14, np.linalg.norm(displacement))
    compare([gap_mm, relative], [end["gapMm"], end["relativeL2"]])
    if gap_mm > 0.05 or relative > 1e-4:
        raise ValueError("Unsettled fluid-structure interface")
    cp = skin.point_data["external_Cp"].ravel()
    np.testing.assert_array_equal(nodes["Wall_Cp"].ravel()[flat], cp.astype("f4"))
    np.testing.assert_array_equal(pressure["cp"], cp)
    x, y, z = xyz[faces].transpose(1, 0, 2)
    # Nodes of the same face may have different discrete wall pressures.
    normal = -np.cross(y - x, z - x) / (6 * area)
    force = cp[:, None] * np.repeat(normal, 3, axis=0)
    load = force.sum(axis=0)
    moment = np.cross(current - pole, force).sum(axis=0) / length
    alpha, beta = np.deg2rad([pressure["angle"], pressure["sideslip"]])
    axial = load[0] * np.cos(alpha) + load[2] * np.sin(alpha)
    cl = load[2] * np.cos(alpha) - load[0] * np.sin(alpha)
    cd = axial * np.cos(beta) + load[1] * np.sin(beta)
    cs = load[1] * np.cos(beta) - axial * np.sin(beta)
    rebuilt = np.r_[load, moment, cl, cd, cs]
    reported = np.array(
        [s[k] for k in ("forceX", "forceY", "forceZ", "cmx", "cmy", "cmz", "cl", "cd", "cs")]
    )
    compare(rebuilt, reported)
    compare([cl, cd, moment[1]], [end["cl"], end["cd"], end["cmy"]])
    for key in ("cl", "cd", "cmy"):
        change = abs(end[key] - a["steps"][-2][key])
        if change > 1e-5:
            raise ValueError("Final force or moment drift exceeds limit")
    return {
        "coefficientError": float(abs(rebuilt - reported).max()),
        "machError": difference,
        "gapMm": float(gap_mm),
        "relativeL2": float(relative),
        **verify(out),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("grid", type=Path)
    print(json.dumps(check(**vars(parser.parse_args())), indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
