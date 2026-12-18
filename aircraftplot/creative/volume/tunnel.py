"""Static twist of the DPW8 equivalent beam under independent CRM pressures.

Use NASA's original January 2025 input. All dimensions for this small tunnel
model are inches. Generalized forces are in lbf and lbf inches.
"""

from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path

import numpy as np

URL = "https://dpw.larc.nasa.gov/DPW8/Static_Deformation/Test_Case_2/FEM_Models/NASA_CRM_HALFSPAN_FEM.REV00/equivalent_beam_january_2025.bdf"
SOURCE = "2f33a7d32b4d942b7f4e27d910f06b40fb1e72632eebfe6c0f5067675ba45e3d"
STATIONS = (0.0, 0.4286, 0.5546, 0.6773, 0.7954, 0.9150)
MODEL_IN = 0.027 / 0.0254
HALFSPAN = 62.46 / 2


@dataclass
class Beam:
    points: np.ndarray
    offsets: np.ndarray
    rigidity: np.ndarray
    leading: np.ndarray
    trailing: np.ndarray


def read(path):
    """Read only the published deck, including shear-center offsets (GGG)."""
    with Path(path).open("rb") as stream:
        raw = stream.read(32768)
    if sha256(raw).hexdigest() != SOURCE:
        raise ValueError("Require the original DPW8 equivalent_beam_january_2025.bdf")
    grid, prop, offsets = {}, [], []
    rows = [
        [line[j : j + 8].strip() for j in range(0, 72, 8)]
        for line in raw.decode("ascii").splitlines()
    ]
    for k, row in enumerate(rows):
        name = row[0]
        if name == "GRID":
            grid[int(row[1])] = list(map(float, row[3:6]))
        elif name == "CBEAM":
            offsets.append(list(map(float, rows[k + 1][3:9])))
        elif name == "PBEAM":
            # MAT1 uses E=G=1. The numbers already include the moduli.
            prop.append(list(map(float, [*row[3:6], row[7]])))
    nodes = np.array([grid[i] for i in range(1, 18)])
    return Beam(
        nodes,
        np.array(offsets).reshape(16, 2, 3),
        np.array(prop),
        np.array([grid[100 + i] for i in range(2, 18)]),
        np.array([grid[200 + i] for i in range(2, 18)]),
    )


def frame(a, b):
    tangent = b - a
    length = np.linalg.norm(tangent)
    ex = tangent / length
    ez = np.cross(ex, [0.0, 0.0, 1.0])
    if np.linalg.norm(ez) < 1e-10 or not np.isfinite(length) or length <= 0:
        raise ValueError("Invalid beam axis")
    ez /= np.linalg.norm(ez)
    return length, np.stack([ex, np.cross(ez, ex), ez])


def skew(r):
    x, y, z = r
    return np.array([[0.0, -z, y], [z, 0.0, -x], [-y, x, 0.0]])


def stiffness(x, w, p):
    """Constant Timoshenko member with full shear area and rigid end offsets."""
    length, rotation = frame(*(x + w))
    ea, ei1, ei2, gj = p
    a = np.zeros((12, 12))
    for idx, k in [(0, ea), (3, gj)]:
        a[idx, idx] = a[idx + 6, idx + 6] = k / length
        a[idx, idx + 6] = a[idx + 6, idx] = -k / length
    for j, ei, sign in ((1, ei1, 1.0), (2, ei2, -1.0)):
        ph = 12 * ei / (ea * length**2)
        t = 6 * sign * length
        u, v = (4 + ph) * length**2, (2 - ph) * length**2
        indices = [j, 6 - j, 6 + j, 12 - j]
        a[np.ix_(indices, indices)] = (
            np.array([[12, t, -12, t], [t, u, -t, v], [-12, -t, 12, -t], [t, v, -t, u]])
            * ei
            / ((1 + ph) * length**3)
        )
    T = np.kron(np.eye(4), rotation)
    for i, offset in zip((0, 6), w, strict=True):
        T[i : i + 3, i + 3 : i + 6] = -rotation @ skew(offset)
    return T.T @ a @ T


def work(beam, loads):
    """Independent force-method work integral for a statically determinate cantilever."""
    energy = 0.0
    for i, (w, p) in enumerate(zip(beam.offsets, beam.rigidity, strict=True)):
        a, b = beam.points[i : i + 2] + w
        length, rotation = frame(a, b)
        d = loads[i + 1 :]
        f = rotation @ d[:, :3].sum(0)
        ea, ei1, ei2, gj = p
        # Two Gauss points integrate linear bending moments squared exactly.
        for t in (0.5 - 0.5 / np.sqrt(3), 0.5 + 0.5 / np.sqrt(3)):
            r = beam.points[i + 1 :] - (a + t * (b - a))
            m = rotation @ (d[:, 3:] + np.cross(r, d[:, :3])).sum(0)
            energy += length / 4 * (f @ f / ea + m[0] ** 2 / gj + m[1] ** 2 / ei2 + m[2] ** 2 / ei1)
    return float(energy)


def solve(beam, loads):
    n = len(beam.points)
    if loads.shape != (n, 6) or not np.isfinite(loads).all():
        raise ValueError("Expected a finite force and couple at each station")
    K = np.zeros((6 * n, 6 * n))
    for i, (w, p) in enumerate(zip(beam.offsets, beam.rigidity, strict=True)):
        j = slice(6 * i, 6 * i + 12)
        K[j, j] += stiffness(beam.points[i : i + 2], w, p)
    u = np.zeros_like(loads, dtype=float)
    u[1:] = np.linalg.solve(K[6:, 6:], loads.ravel()[6:]).reshape(-1, 6)
    internal = (K @ u.ravel()).reshape(-1, 6)
    norm = np.linalg.norm((internal - loads)[1:]) / max(1, np.linalg.norm(loads[1:]))
    energy = 0.5 * np.vdot(u, loads)
    check = work(beam, loads)
    err = abs(check - energy) / max(1e-14, check)
    root = np.r_[
        loads[:, :3].sum(0),
        (loads[:, 3:] + np.cross(beam.points - beam.points[0], loads[:, :3])).sum(0),
    ]
    if (
        not norm < 1e-7
        or not err < 1e-7
        or not np.allclose(root, loads[0] - internal[0], atol=1e-6, rtol=1e-7)
    ):
        raise ValueError("Equivalent beam equilibrium or energy check failed")
    return u, {"freeResidual": float(norm), "energyLbfIn": float(energy), "energyError": float(err)}


def movement(beam, u):
    """Small change of incidence between rigid leading and trailing edge markers."""
    chord = beam.trailing - beam.leading
    d = np.cross(u[1:, 3:], chord)
    angle = (chord[:, 2] * d[:, 0] - chord[:, 0] * d[:, 2]) / (chord[:, 0] ** 2 + chord[:, 2] ** 2)
    return np.r_[0.0, np.rad2deg(angle)]


def distribute(beam, xyz, force):
    """Use a linear span partition and local couples to preserve force and moment."""
    y = beam.points[:, 1]
    if (
        len(xyz) == 0
        or xyz.ndim != 2
        or xyz.shape[1] != 3
        or xyz.shape != force.shape
        or not np.isfinite(force).all()
        or not np.isfinite(xyz).all()
        or min(xyz[:, 1]) < y[0]
        or max(xyz[:, 1]) > y[-1] + 0.001
    ):
        raise ValueError("Invalid model-scale wall loads")
    j = np.clip(np.searchsorted(y, xyz[:, 1]), 1, len(y) - 1)
    w = np.clip((xyz[:, 1] - y[j - 1]) / (y[j] - y[j - 1]), 0.0, 1.0)
    load = np.zeros((len(y), 6))
    for index, weight in ((j - 1, 1 - w), (j, w)):
        f = weight[:, None] * force
        np.add.at(load[:, :3], index, f)
        np.add.at(load[:, 3:], index, np.cross(xyz - beam.points[index], f))
    gap = np.r_[
        force.sum(0) - load[:, :3].sum(0),
        np.cross(xyz, force).sum(0) - (load[:, 3:] + np.cross(beam.points, load[:, :3])).sum(0),
    ]
    if max(abs(gap)) > 1e-7:
        raise ValueError("Unbalanced model-scale transfer")
    return load, float(max(abs(gap[:3]))), float(max(abs(gap[3:])))


def project(beam, xyz, cp, *, dynamic_psf, inside=3.4):
    """Use the right wing of the full-scale WBT outer mold line. Inputs in m."""
    if (
        xyz.shape != (len(cp), 3, 3)
        or cp.shape != (len(xyz), 3)
        or not 0 < dynamic_psf < 10000
        or not 3.3 <= inside <= 5
        or not np.isfinite(cp).all()
        or not np.isfinite(xyz).all()
    ):
        raise ValueError("Invalid WBT pressure field or model scale")
    x = xyz * MODEL_IN
    a = np.cross(x[:, 1] - x[:, 0], x[:, 2] - x[:, 0])
    f = -cp[:, :, None] * a[:, None, :] * (dynamic_psf / 144 / 6)
    center = xyz.mean(1)
    wing = (center[:, 1] >= inside) & (center[:, 0] < 53.0)
    return distribute(beam, x[wing].reshape(-1, 3), f[wing].reshape(-1, 3))


def sample(beam, u):
    """Interpolate angles to the six non-dimensional NTF 197 stations."""
    return np.interp(np.multiply(STATIONS, HALFSPAN), beam.points[:, 1], movement(beam, u))


def scaled(beam, *, bending=1.0, torsion=1.0):
    from dataclasses import replace

    if not (0.5 <= bending <= 2 and 0.5 <= torsion <= 2):
        raise ValueError("Equivalent beam stiffness scales must be between 0.5 and 2")
    return replace(beam, rigidity=beam.rigidity * [1.0, bending, bending, torsion])


def compliance(beam, loads):
    """Separate the influence of bending and torsion for this statically determinate beam."""
    state, report = solve(beam, loads)
    angle = sample(beam, state)

    def response(b, t):
        return sample(beam, solve(scaled(beam, bending=b, torsion=t), loads)[0])

    bending = 2 * (angle - response(2, 1))
    torsion = 2 * (angle - response(1, 2))
    gap = max(abs(angle + bending * (1 / 0.8 - 1) + torsion * (1 / 1.2 - 1) - response(0.8, 1.2)))
    if not gap < 1e-7:
        raise ValueError("Static compliance decomposition failed")
    report["complianceErrorDeg"] = float(gap)
    return angle, bending, torsion, report


def nodal_loads(path, label):
    """Read a complete row of forces and couples for each station, in beam units."""
    import csv

    fields = ["Fx_lbf", "Fy_lbf", "Fz_lbf", "Mx_lbf_in", "My_lbf_in", "Mz_lbf_in"]
    loads = np.zeros((17, 6))
    seen = set()
    with Path(path).open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if reader.fieldnames != ["case", "grid", *fields]:
            raise ValueError("Expected the resultants.csv header in lbf and lbf inches")
        for row in reader:
            if row["case"] != label:
                continue
            j = int(row["grid"])
            if j < 1 or j > 17 or j in seen or None in row or None in row.values():
                raise ValueError("Expected a single load row per beam node")
            seen.add(j)
            loads[j - 1] = [float(row[k]) for k in fields]
    if len(seen) != 17 or not np.isfinite(loads).all():
        raise ValueError("Choose a complete load case for nodes 1..17")
    return loads


def run(beam_path, table, label, bending=1.0, torsion=1.0):
    """Solve a supplied static load and retain a complete nodal state in SI units."""
    b = scaled(read(beam_path), bending=bending, torsion=torsion)
    forces = nodal_loads(table, label)
    u, checks = solve(b, forces)
    return {
        "case": label,
        "deckSHA256": SOURCE,
        "tableSHA256": sha256(Path(table).read_bytes()).hexdigest(),
        "bendingScale": bending,
        "torsionScale": torsion,
        "checks": checks,
        "stations": list(STATIONS),
        "twistDeg": sample(b, u).tolist(),
        "grid": list(range(1, len(u) + 1)),
        "pointsM": (b.points * 0.0254).tolist(),
        "displacementM": (u[:, :3] * 0.0254).tolist(),
        "rotationRad": u[:, 3:].tolist(),
    }


def main():
    import argparse
    import csv
    import json

    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("beam", type=Path, help="Original NASA January 2025 BDF file")
    p.add_argument("resultants", type=Path, help="Nodal forces and moments CSV in beam units")
    p.add_argument("--case", default="tail85", help="Row group in the load table")
    p.add_argument(
        "--bending", type=float, default=1.0, help="Uniform multiplier of both EI (0.5..2)"
    )
    p.add_argument("--torsion", type=float, default=1.0, help="Uniform multiplier of GJ (0.5..2)")
    p.add_argument("--save", type=Path, help="New file for station angles and all nodal states")
    args = p.parse_args()
    try:
        state = run(args.beam, args.resultants, args.case, args.bending, args.torsion)
        if args.save:
            with args.save.open("x", encoding="utf-8") as stream:
                json.dump(state, stream, allow_nan=False, indent=2)
                stream.write("\n")
        for pos, angle in zip(state["stations"], state["twistDeg"], strict=True):
            print(f"{pos:.4f} span · twist {angle:.6f} deg")
    except (OSError, ValueError, csv.Error, np.linalg.LinAlgError) as exc:
        p.error(str(exc))


if __name__ == "__main__":
    main()
