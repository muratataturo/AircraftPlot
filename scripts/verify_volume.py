"""Independent cross-checks and mesh/time sensitivity runs for the 3D lab.

Only the optional matrix cross-checks require NumPy and SciPy.
"""

import argparse
import csv
import importlib
import math
import os
from array import array
from itertools import product
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
creative = importlib.import_module(PACKAGE + ".creative")
volume = importlib.import_module(creative.__name__ + ".volume")
engine = importlib.import_module(volume.__name__ + ".engine")


def write(path, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as out:
        table = None
        for row in rows:
            if table is None:
                table = csv.DictWriter(out, fieldnames=list(row), lineterminator="\n")
                table.writeheader()
            table.writerow(row)
            out.flush()
            print(*list(row.values())[:5], flush=True)


def sensitivity():
    """Vary just one grid, domain or duration setting within each comparison."""
    for key in ("box", "bwb"):
        configs = [(n, 0.375, lengths) for n in (24, 32, 40, 48, 64) for lengths in (2.5, 5)]
        configs.extend((32, margin, 5) for margin in (0.25, 0.5, 0.75, 1))
        for n, margin, lengths in configs:
            args = {"mode": "coupled", "resolution": n, "margin": margin, "lengths": lengths}
            r = volume.solve(creative.design(key), args, fields=False)
            names = ["h", "solidCells", "gridCells", "nodes", "blockage", "maxMach", "maxDensityChange", "stepFlow", "samples", "flowResidual", "flowState", "meanLift", "meanDrag", "meanSide", "meanCpLift", "meanCpDrag", "maxDispMm", "maxMisesMPa", "minJ", "relative", "solidState"]
            yield {
                "id": key,
                "N": n,
                "margin": margin,
                "lengths": lengths,
                **{k: r.stats[k] for k in names},
            }


def sphere_surface(n=64):
    data = array("d")

    def point(i, j):
        theta = math.pi * i / n
        phi = math.pi * j / n
        return (
            0.5 * math.cos(theta),
            0.5 * math.sin(theta) * math.cos(phi),
            0.5 * math.sin(theta) * math.sin(phi),
        )

    for i in range(n):
        for j in range(2 * n):
            a, b, c, d = point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)
            if i < n - 1:
                data.extend((*a, *b, *c, 1))
            if i:
                data.extend((*a, *c, *d, 1))
    return data


def sphere():
    """Compare to the Schiller–Naumann value quoted by DOE MFIX-Exa at Re=100.

    This deliberately uses the aircraft solver's smaller finite domain.
    The discrepancy reflects both the domain and the stair-step mask.
    """
    surface = sphere_surface()
    speed = 0.075
    reference = 1.0917
    for n, border in ((12, 0.375), (12, 1), (12, 1.5), (16, 1.5), (20, 1.5), (24, 1.5)):
        m = engine.Kernel(512)
        m.mesh(surface, n, border)
        steps = 16 * math.ceil(6 * n / (speed * 16))
        m.call("flow_init", 1, 0, 0, speed, 100, math.pi / 4, steps, steps // 8)
        while m.call("flow_next", 16):
            pass
        a = m.info()
        yield {
            "N": n,
            "margin": border,
            "CD": a["meanDrag"],
            "reference": reference,
            "difference_pct": 100 * (a["meanDrag"] / reference - 1),
            **{
                k: a[k]
                for k in (
                    "meanLift",
                    "meanSide",
                    "blockage",
                    "meshVolume",
                    "frontArea",
                    "flowResidual",
                    "flowTime",
                    "maxMach",
                    "maxDensityChange",
                    "gridCells",
                )
            },
        }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--refine", type=Path, help="Save the two-airframe resolution study")
    p.add_argument("--sphere", type=Path, help="Save drag checks at Re 100")
    p.add_argument(
        "--fitted",
        type=Path,
        help="Check matching loads.stl, loads.json and loads.tet against SciPy",
    )
    p.add_argument(
        "--matrix",
        action="store_true",
        help="Check with independent NumPy and SciPy implementations",
    )
    args = p.parse_args()
    if hasattr(os, "nice"):
        try:
            os.nice(8)
        except OSError:
            pass
    if args.refine:
        write(args.refine, sensitivity())
    if args.sphere:
        write(args.sphere, sphere())
    if args.fitted:
        fitted_check(args.fitted)
    if args.matrix or not (args.sphere or args.refine or args.fitted):
        matrix_check()


def shape_data(f):
    """Differentiate shape functions in natural coordinates then transform by J."""
    import numpy as np

    coords = np.array(f["Points"]).reshape(-1, 3)
    ids = np.array(f["Hex"]).reshape(-1, 8)
    first = coords[ids[0]]
    signs = np.sign(first - first.mean(axis=0))
    for x in product([-1 / math.sqrt(3), 1 / math.sqrt(3)], repeat=3):
        shape = signs * x + 1
        grad = signs * shape.prod(axis=1)[:, None] / shape / 8
        jacobian = first.T @ grad
        yield ids, grad @ np.linalg.inv(jacobian), np.linalg.det(jacobian)


def linear_check(key):
    import numpy as np
    from scipy.sparse import coo_matrix
    from scipy.sparse.linalg import spsolve

    r = volume.solve(
        creative.design(key), {"law": "linear", "resolution": 28, "steps": 1, "biasPct": 42.5}
    )
    f = r.fields
    nu = r.inputs["poisson"]
    e = r.inputs["youngGpa"] * 1e9
    elastic = np.eye(6) * (0.5 - nu)
    elastic[:3, :3] = np.eye(3) * (1 - 2 * nu) + nu
    elastic *= e / ((1 + nu) * (1 - 2 * nu))
    ke = np.zeros((24, 24))
    for ids, grad, weight in shape_data(f):
        strain = np.zeros((6, 24))
        for j, (gx, gy, gz) in enumerate(grad):
            strain[:, 3 * j : 3 * j + 3] = [
                [gx, 0, 0],
                [0, gy, 0],
                [0, 0, gz],
                [gy, gx, 0],
                [0, gz, gy],
                [gz, 0, gx],
            ]
        ke += strain.T @ elastic @ strain * weight
    dofs = (ids[:, :, None] * 3 + np.arange(3)).reshape(-1, 24)
    rows = np.repeat(dofs, 24, axis=1).ravel()
    cols = np.tile(dofs, 24).ravel()
    stiffness = coo_matrix((np.tile(ke.ravel(), len(ids)), (rows, cols))).tocsc()
    free = np.repeat(np.array(f["Held"]) == 0, 3)
    expected = spsolve(stiffness[free, :][:, free], np.array(f["Load"])[free])
    delta = expected - np.array(f["Disp"])[free]
    err = np.linalg.norm(delta) / np.linalg.norm(expected)
    print(key, len(expected), "DOF · linear relative L2", err)
    if not err < 5e-10:
        raise ValueError("Linear equilibrium check failed")


def nonlinear_check(key, params):
    """Reconstruct physical forces and stress tensors from exported displacements."""
    import numpy as np

    r = volume.solve(creative.design(key), params)
    f = r.fields
    u = np.array(f["Disp"]).reshape(-1, 3)
    force = np.zeros_like(u)
    nu = r.inputs["poisson"]
    e = r.inputs["youngGpa"] * 1e9
    mu = 0.5 * e / (1 + nu)
    lam = 2 * mu * nu / (1 - 2 * nu)
    stretch = 1
    if "Temperature" in f:
        delta = np.array(f["Temperature"]) - r.inputs["ambientC"]
        stretch = (1 + delta * r.inputs["alphaMicro"] * 1e-6).reshape(-1, 1, 1)
    stress = 0
    for ids, grad, weight in shape_data(f):
        F = np.eye(3) + u[ids].transpose(0, 2, 1) @ grad
        elastic = F / stretch
        J = np.linalg.det(elastic)[:, None, None]
        P = (
            mu * elastic + (lam * np.log(J) - mu) * np.linalg.inv(elastic.transpose(0, 2, 1))
        ) / stretch
        stress += P @ F.transpose(0, 2, 1) / (np.linalg.det(F)[:, None, None] * 8e6)
        np.add.at(force, ids, weight * (grad @ P.transpose(0, 2, 1)))
    exact = np.array(f["Load"]) + np.array(f["Reaction"])
    imbalance = np.linalg.norm(force.ravel() - exact) / np.linalg.norm(exact)
    expected = stress[:, [0, 1, 2, 0, 1, 2], [0, 1, 2, 1, 2, 0]]
    delta = expected - np.array(f["Stress"]).reshape(-1, 6)
    err = np.linalg.norm(delta) / np.linalg.norm(expected)
    print(key, "nonlinear equilibrium / stress L2", imbalance, err)
    if not (err < 1e-8 and imbalance < 2e-6):
        raise ValueError("Nonlinear equilibrium check failed")


def conduction_check():
    import numpy as np
    from scipy.sparse import coo_matrix
    from scipy.sparse.linalg import spsolve

    r = volume.solve(
        creative.design("evlift"),
        {"mode": "heat", "source": "motor", "heatKw": 6, "heatApply": "temperature"},
    )
    f, a, s = r.fields, r.stats, r.inputs
    idx = {q: i for i, q in enumerate(f["Occupied"])}
    nx, ny, h = int(a["nx"]), int(a["ny"]), a["h"]
    boundary = h * h / (1 / s["film"] + h / (2 * s["conductivity"]))
    g = h * s["conductivity"]
    rows, cols, vals = [], [], []
    for q, i in idx.items():
        neigh = [idx[q + off] for off in (1, -1, nx, -nx, nx * ny, -nx * ny) if q + off in idx]
        rows.extend([i] * (1 + len(neigh)))
        cols.extend([i, *neigh])
        vals.extend([len(neigh) * g + (6 - len(neigh)) * boundary, *([-g] * len(neigh))])
    target = spsolve(coo_matrix((vals, (rows, cols))).tocsc(), np.array(f["HeatSource"]))
    error = abs(target + s["ambientC"] - np.array(f["Temperature"])).max()
    print("evlift · maximum temperature error [K]", error)
    if not error < 1e-6:
        raise ValueError("Temperature comparison failed")


def fitted_check(base):
    """Reassemble TET4 stiffness, forces, and finite-strain stress with SciPy and NumPy."""
    import json

    import numpy as np
    from scipy.sparse import coo_matrix
    from scipy.sparse.linalg import spsolve

    case = json.loads((base / "loads.json").read_text(encoding="utf-8"))
    g = case["geometry"]
    body = volume.Surface.load(
        base / "loads.stl",
        mass_kg=g["massKg"],
        area_m2=g["areaM2"],
        expected=g["sha256"],
        pressure=case["pressure"],
        tetra=base / "loads.tet",
    )
    settings = dict(case["volume"]["settings"], pressureGrid="tet4", steps=1, law="linear")
    r = volume.solve(body, settings)
    f = r.fields
    coords = np.array(f["Points"]).reshape(-1, 3)
    ids = np.array(f["Tets"]).reshape(-1, 4)
    x = coords[ids]
    tet_volume = np.linalg.det(x[:, 1:] - x[:, :1]) / 6
    np.testing.assert_allclose(tet_volume, np.array(f["Volumes"]), rtol=2e-10)
    N = np.concatenate((np.ones((*x.shape[:2], 1)), x), axis=-1)
    grad = np.linalg.inv(N)[:, 1:, :].transpose(0, 2, 1)
    nu = r.inputs["poisson"]
    e = r.inputs["youngGpa"] * 1e9
    mu = 0.5 * e / (1 + nu)
    lam = 2 * mu * nu / (1 - 2 * nu)
    # Isotropic small-strain elasticity B^T C B in Voigt notation.
    C = np.eye(6) * mu
    C[:3, :3] = np.eye(3) * 2 * mu + lam
    B = np.zeros((len(ids), 6, 12))
    for j in range(4):
        for k in range(3):
            B[:, k, 3 * j + k] = grad[:, j, k]
            B[:, k + 3, 3 * j + k] = grad[:, j, (k + 1) % 3]
            B[:, k + 3, 3 * j + (k + 1) % 3] = grad[:, j, k]
    local = B.transpose(0, 2, 1) @ C @ B * tet_volume[:, None, None]
    dofs = (3 * ids[:, :, None] + np.arange(3)).reshape(-1, 12)
    row = np.repeat(dofs, 12, axis=1).ravel()
    col = np.tile(dofs, 12).ravel()
    stiffness = coo_matrix((local.ravel(), (row, col))).tocsc()
    held = np.repeat(np.asarray(f["Held"], bool), 3)
    ref_u = spsolve(
        stiffness[~held, :][:, ~held], np.array(f["Load"])[~held], permc_spec="MMD_AT_PLUS_A"
    )
    err = np.linalg.norm(ref_u - np.array(f["Disp"])[~held]) / np.linalg.norm(ref_u)
    print("TET4 · linear relative L2", err, flush=True)
    if err > 1e-8:
        raise ValueError("TET4 displacement mismatch")
    del B, local, stiffness, row, col
    r = volume.solve(body, dict(settings, law="neo"))
    u = np.array(r.fields["Disp"]).reshape(-1, 3)
    F = np.eye(3) + u[ids].transpose(0, 2, 1) @ grad
    J = np.linalg.det(F)[:, None, None]
    P = mu * F + (lam * np.log(J) - mu) * np.linalg.inv(F.transpose(0, 2, 1))
    forces = np.zeros_like(u)
    np.add.at(forces, ids, tet_volume[:, None, None] * (grad @ P.transpose(0, 2, 1)))
    sigma = P @ F.transpose(0, 2, 1) / (J * 1e6)
    exact = sigma[:, [0, 1, 2, 0, 1, 2], [0, 1, 2, 1, 2, 0]]
    serr = np.linalg.norm(exact - np.asarray(r.fields["Stress"]).reshape(-1, 6)) / np.linalg.norm(
        exact
    )
    balance = np.asarray(r.fields["Load"]) + np.asarray(r.fields["Reaction"])
    ferr = np.linalg.norm(forces.ravel() - balance) / np.linalg.norm(balance)
    print("TET4 · finite-strain stress and equilibrium L2", serr, ferr, flush=True)
    if not (ferr < 2e-6 and serr < 1e-8):
        raise ValueError("TET4 equilibrium mismatch")


def matrix_check():
    for key in ("bwb", "solar", "evlift", "box", "freya", "oa-a320"):
        linear_check(key)
    nonlinear_check("box", {"youngGpa": 0.2, "biasPct": 35, "steps": 4})
    nonlinear_check("evlift", {"mode": "heat", "source": "motor", "heatKw": 6})
    conduction_check()


if __name__ == "__main__":
    main()
