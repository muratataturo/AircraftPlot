"""Post-process co-rotated small-strain resultants and write legacy VTK."""

import csv
import json
from hashlib import sha256
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

from .deck import DIGEST, GROUPS, SOURCE


def membrane(x, f, thickness):
    """Through-thickness mean in-plane stress from affine virtual extensions.

    The local nodal work for u=x, v=0 gives area times Nxx. The symmetric
    engineering shear mode uses u=y/2 and v=x/2, without a drill rotation.
    Neither face bending stress nor transverse shear is included.
    """
    area = 0.5 * abs(np.sum(x[:, 0] * np.roll(x[:, 1], -1) - x[:, 1] * np.roll(x[:, 0], -1)))
    if not area > 0 or not thickness > 0:
        raise ValueError("Invalid projected shell area or thickness")
    a = (x[:, :2].T @ f[:, :2]) / (area * thickness)
    sx, sy, tau = a[0, 0], a[1, 1], 0.5 * (a[0, 1] + a[1, 0])
    return np.sqrt(sx * sx + sy * sy - sx * sy + 3 * tau * tau)


def recover(model, result, large):
    """One field per structural element in quad, triangle and beam order."""
    u = result.u
    if large:
        state, _ = model.state(u)
    else:
        alias = u[model.ends].copy()
        alias[:, :, :3] += np.cross(alias[:, :, 3:], model.w)
        state = np.r_[u.ravel(), alias.ravel()]
        zero = np.zeros_like(state)
    rows = []
    for group in model.elements:
        for w in group:
            if large:
                _, d = w.kinematics(state)
                if d is None:
                    raise ValueError("Undefined local frame")
                f = w.Ke @ d
                energy = 0.5 * d @ f
                local = f.reshape(-1, 6)[:, :3]
            else:
                d = state[w.dofs]
                _, km, kg = w.evaluate(zero)
                f = (km + kg) @ d
                energy = 0.5 * d @ f
                local = f.reshape(-1, 6)[:, :3] @ w.T0
            if w.nn == 2:
                axial = 0.5 * (local[1, 0] - local[0, 0]) / w.prop.A
                rows.append((energy, 0.0, axial * 1e-6))
            else:
                vm = membrane(w.xtilde, local, w.prop.h)
                rows.append((energy, vm * 1e-6, 0.0))
    data = np.array(rows)
    if not np.isfinite(data).all() or data[:, 0].min() < -1e-5:
        raise ValueError("Invalid element energy or stress")
    energy = float(data[:, 0].sum())
    if not large and not np.isclose(result.report["strainEnergyJ"], energy, atol=1e-6, rtol=2e-6):
        raise ValueError("Element energy and external work disagree")
    categories = np.concatenate([g.category for g in model.deck.elements])
    totals = np.bincount(categories, data[:, 0], minlength=len(GROUPS))
    report = result.report
    report.update(
        strainEnergyJ=energy,
        energyByComponentJ=dict(zip(GROUPS, totals.tolist(), strict=True)),
        shellMembranePeakMPa=float(data[:, 1].max()),
        beamAxialMinMPa=float(data[:, 2].min()),
        beamAxialMaxMPa=float(data[:, 2].max()),
    )
    return data


def write_vtk(path, model, result, data, large):
    """Retain original node IDs and draw eccentric beams on their own axes."""
    deck = model.deck
    n = len(deck.x)
    x = model.x.reshape(-1, 3)
    owner = np.r_[np.arange(n), model.ends.ravel()]
    d = result.u[owner].copy()
    r = d[n:, 3:]
    w = model.w.reshape(-1, 3)
    d[n:, :3] += Rotation.from_rotvec(r).apply(w) - w if large else np.cross(r, w)

    def forces(a):
        return np.vstack((a[:, :3], np.zeros((len(x) - n, 3))))

    with path.open("wb") as h:

        def line(text):
            h.write((text + "\n").encode("ascii"))

        def emit(a, dtype=">f8"):
            h.write(np.asarray(a, dtype=dtype).tobytes())
            h.write(b"\n")

        def integers(name, values):
            line(f"SCALARS {name} int 1\nLOOKUP_TABLE default")
            emit(values, ">i4")

        line(
            "# vtk DataFile Version 3.0\nV15 wingbox - independent static study\nBINARY\nDATASET UNSTRUCTURED_GRID"
        )
        line(f"POINTS {len(x)} double")
        emit(x)
        connectivity = [deck.elements[0].nodes, deck.elements[1].nodes, model.beam_indices]
        line(f"CELLS {len(data)} {sum(a.size + len(a) for a in connectivity)}")
        emit(
            np.concatenate(
                [np.column_stack((np.full(len(a), a.shape[1]), a)).ravel() for a in connectivity]
            ),
            ">i4",
        )
        line(f"CELL_TYPES {len(data)}")
        emit(np.repeat([9, 5, 3], [len(g) for g in connectivity]), ">i4")
        line(f"POINT_DATA {len(x)}")
        integers("grid", deck.ids[owner])
        integers("beam_offset", np.arange(len(x)) >= n)
        integers("held_xyz", np.r_[deck.held[:, :3] @ np.array([1, 2, 4]), np.zeros(len(x) - n)])
        for name, value in (
            ("displacement_m", d[:, :3]),
            ("rotation_rad", d[:, 3:]),
            ("applied_N", forces(result.load)),
            ("reaction_N", forces(result.reaction)),
        ):
            line(f"VECTORS {name} double")
            emit(value)
        line(f"CELL_DATA {len(data)}")
        for attr in ("eid", "prop", "category"):
            integers(attr, np.concatenate([getattr(g, attr) for g in deck.elements]))
        for j, name in enumerate(
            ("energy_J", "shell_mean_membrane_equivalent_MPa", "beam_axial_MPa")
        ):
            line(f"SCALARS {name} double 1\nLOOKUP_TABLE default")
            emit(data[:, j])


def write(folder, model, states, settings, provenance):
    import pyfe3d
    import scipy

    path = Path(folder)
    path.mkdir(parents=True, exist_ok=False)
    d = model.deck
    reports = {}
    hashes = {}
    for name, result in states.items():
        large = name != "linear"
        data = recover(model, result, large)
        target = path / (name + ".vtk")
        write_vtk(target, model, result, data, large)
        hashes[target.name] = sha256(target.read_bytes()).hexdigest()
        reports[name] = result.report
        table = path / (name + "-nodes.csv")
        with table.open("w", encoding="utf-8", newline="") as h:
            writer = csv.writer(h, lineterminator="\n")
            writer.writerow(
                [
                    "grid",
                    "x_m",
                    "y_m",
                    "z_m",
                    "ux_m",
                    "uy_m",
                    "uz_m",
                    "rx_rad",
                    "ry_rad",
                    "rz_rad",
                    "fx_N",
                    "fy_N",
                    "fz_N",
                    "reaction_x_N",
                    "reaction_y_N",
                    "reaction_z_N",
                ]
            )
            for i, key in enumerate(d.ids):
                writer.writerow(
                    [int(key), *d.x[i], *result.u[i], *result.load[i, :3], *result.reaction[i, :3]]
                )
        hashes[table.name] = sha256(table.read_bytes()).hexdigest()
    report = {
        "source": SOURCE,
        "memberSHA256": DIGEST,
        "settings": settings,
        "loading": provenance,
        "software": {
            "pyfe3d": pyfe3d.__version__,
            "numpy": np.__version__,
            "scipy": scipy.__version__,
        },
        "nodes": len(d.x),
        "dofs": int(d.force.size),
        "fixed": int(d.held.sum()),
        "counts": [len(g.eid) for g in d.elements],
        "offsetBars": len(model.moved),
        "maxWarpRatio": float(model.warp),
        "warnings": dict(model.warnings),
        "results": reports,
        "files": hashes,
    }
    (path / "report.json").write_text(
        json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="ascii"
    )
    return report
