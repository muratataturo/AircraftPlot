"""Portable S10 reports and unstructured-grid VTK data without a VTK dependency."""

import json
from hashlib import sha256
from pathlib import Path

import numpy as np

from .equilibrium import factor
from .spar import extrema, recover, stations
from .structure import BASE_MM, DATA, DIGEST, PAPER, SOURCE, SPAR
from .study import measurements

ATTRIBUTION = {
    "source": SOURCE,
    "study": PAPER,
    "credit": "Bar Revivo and Daniella Raveh (Technion), Experimental Data for the 10 Degree Swept Pazy Wing (S10), 2026.",
    "license": "https://creativecommons.org/licenses/by/4.0/",
    "changes": "Derived fields, case statistics and comparisons. See the accompanying data notice.",
    "modelSHA256": DIGEST,
}


def dump(path, result):
    path.write_text(
        json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2) + "\n", encoding="utf-8"
    )


def vtk(path, xyz, groups, *, point=None, cell=None):
    """Write big-endian binary VTK. Each group has a single topology."""

    def line(s):
        stream.write((s + "\n").encode("ascii"))

    def values(a, dtype):
        data = np.ascontiguousarray(a, dtype)
        if not np.isfinite(data).all():
            raise ValueError("VTK field is not finite")
        stream.write(data.tobytes())
        line("")

    def fields(association, items, size):
        if not items:
            return
        line(f"{association}_DATA {size}")
        for tag, data in items.items():
            if data.shape == (size, 3):
                line(f"VECTORS {tag} double")
                values(data, ">f8")
            elif data.shape == (size,):
                integer = data.dtype.kind in "iu"
                kind = "int" if integer else "double"
                line(f"SCALARS {tag} {kind} 1")
                line("LOOKUP_TABLE default")
                values(data, ">i4" if integer else ">f8")
            else:
                raise ValueError(f"Inconsistent VTK field {tag}")

    with path.open("wb") as stream:
        line("# vtk DataFile Version 3.0")
        line("S10 | Revivo & Raveh (2026) doi:10.5281/zenodo.19114860 | CC BY 4.0 | derived")
        line("BINARY")
        line("DATASET UNSTRUCTURED_GRID")
        line(f"POINTS {len(xyz)} double")
        values(xyz, ">f8")
        total = sum(map(len, groups))
        line(f"CELLS {total} {sum(a.size for a in groups) + total}")
        types = {2: 3, 3: 5, 4: 9}
        values(
            np.concatenate(
                [np.column_stack((np.full(len(g), g.shape[1]), g)).ravel() for g in groups]
            ),
            ">i4",
        )
        line(f"CELL_TYPES {total}")
        values(np.concatenate([np.full(len(g), types[g.shape[1]]) for g in groups]), ">i4")
        fields("POINT", point, len(xyz))
        fields("CELL", cell, total)


def grid(path, deck, fields):
    vtk(
        path,
        deck.x,
        [g.nodes for g in deck.elements],
        point={"GRID": deck.ids, **fields},
        cell={
            "EID": np.concatenate([g.eid for g in deck.elements]),
            "PID": np.concatenate([g.prop for g in deck.elements]),
        },
    )


def publication(folder, report):
    (folder / "DATA.txt").write_bytes((DATA / "DATA.txt").read_bytes())
    files = {
        p.name: sha256(p.read_bytes()).hexdigest()
        for p in sorted(folder.iterdir())
        if p.is_file() and p.name != "report.json"
    }
    dump(
        folder / "report.json",
        {"schema": "s10/1", "attribution": ATTRIBUTION, **report, "files": files},
    )


def ground_files(folder, wing, report, modes):
    folder = Path(folder)
    folder.mkdir(parents=True)
    np.savez_compressed(folder / "modes.npz", hz=report["hz"], massNormalized=modes)
    grid(
        folder / "modes.vtk",
        wing.solid,
        {f"mode_{i + 1}": modes[i, :, :3] * report["markerScale"][i] for i in range(3)},
    )
    z = np.column_stack(
        (
            report["markerId"],
            report["xyzM"],
            report["distanceM"],
            np.array(report["measuredZ"]).T,
            np.array(report["predictedZ"]).T,
        )
    )
    np.savetxt(
        folder / "markers.csv",
        z,
        delimiter=",",
        fmt="%.11g",
        comments="",
        header="nearest_id,x_m,y_m,z_m,distance_m,test_1,test_2,test_3,predicted_1,predicted_2,predicted_3",
    )
    publication(folder, {"kind": "ground", "gvt": report, "baseline": wing.spar_mm == BASE_MM})


def wind_files(folder, wing, row, coarse, fine, intermediate, linear, frequency=None):
    folder = Path(folder)
    folder.mkdir(parents=True)
    f = fine.flow
    fields = recover(wing, fine.u)
    ref = measurements()
    sweep = row.get("id")
    measured = sweep not in (None, "custom") and wing.spar_mm == BASE_MM and wing.key == "TE"
    np.savez_compressed(
        folder / "equilibrium.npz",
        q=fine.q,
        coarse=coarse.q,
        u=fine.u,
        F=fine.forces,
        panelForceN=f.f * row["qPa"],
        mesh=f.mesh,
        circulation=f.circulation,
        cp=f.cp,
        axialMicro=fields.axial,
        misesMPa=fields.mises,
    )
    grid(
        folder / "structure.vtk",
        wing.solid,
        {
            "displacement_m": fine.u[:, :3],
            "rotation_rad": fine.u[:, 3:],
            "force_N": fine.forces[:, :3],
            "generalized_moment_Nm": fine.forces[:, 3:],
        },
    )
    grid_id = np.arange(f.mesh.size // 3).reshape(f.mesh.shape[:2])
    quad = np.stack(
        (grid_id[:-1, :-1], grid_id[:-1, 1:], grid_id[1:, 1:], grid_id[1:, :-1]), axis=-1
    )
    vtk(
        folder / "aero.vtk",
        f.mesh.reshape(-1, 3),
        [quad.reshape(-1, 4)],
        cell={
            "delta_cp": f.cp,
            "pressure_jump_Pa": f.cp * row["qPa"],
            "panel_force_N": f.f * row["qPa"],
            "quarter_chord_m": f.x,
        },
    )
    vtk(
        folder / "spar.vtk",
        wing.solid.x + fine.u[:, :3],
        [p.nodes[p.prop == SPAR] for p in wing.solid.elements[:2]],
        cell={
            "EID": fields.eid,
            "lower_microstrain": fields.axial[:, 0],
            "upper_microstrain": fields.axial[:, 1],
            "lower_proxy_MPa": fields.mises[:, 0],
            "upper_proxy_MPa": fields.mises[:, 1],
        },
    )
    a = np.column_stack((fields.eid, fields.centers, fields.axial, fields.mises))
    np.savetxt(
        folder / "spar.csv",
        a,
        delimiter=",",
        fmt="%.11g",
        comments="",
        header="eid,X_m,Y_m,Z_m,lower_microstrain,upper_microstrain,lower_proxy_MPa,upper_proxy_MPa",
    )
    dump(
        folder / "steps.json",
        {"coarse": coarse.history, "fine": fine.history, "substeps": intermediate},
    )
    report = {
        "kind": "wind",
        "configuration": wing.key,
        "sparMm": wing.spar_mm,
        "baseline": measured,
        "input": {k: row[k] for k in ("id", "alphaDeg", "qPa", "speedMps") if k in row},
        "coarse": coarse.summary,
        "fine": fine.summary,
        "rigidLoadLinear": linear,
        "spar": extrema(fields),
    }
    if measured:
        report.update(
            observations=row,
            sensorYM=ref["sensorYM"],
            axialStripMicro=stations(fields, ref["sensorYM"]),
            spectrumDB=ref["spectrum"]["relativeDB"][sweep],
            spectrumStartHz=2.0,
            spectrumStepHz=0.125,
        )
    if frequency is not None:
        report["response"] = frequency
    publication(folder, report)


class FixedLoads:
    """One-way small-deflection reference. Rigid lattice, no feedback."""

    def __init__(self, system):
        z = system.links
        self.system = system
        self.u, self.T, _, K, _ = z.evaluate(system.model, np.zeros(z.reduced))
        self.inv, count, _ = factor(K)
        if count:
            raise ValueError("Initial tangent is not positive")

    def displacements(self, row, chord=10):
        aero = self.system.grid(chord)
        F, flow = aero.wind(self.u, row["qPa"], row["alphaDeg"])
        q = self.inv(self.T.T @ F.ravel())
        return (self.T @ q).reshape(-1, 6), flow

    def solve(self, row, chord=10):
        aero = self.system.grid(chord)
        state, flow = self.displacements(row, chord)
        u = state[aero.points]
        d = u[:, :3] + np.cross(u[:, 3:], aero.arm)
        tip = aero.H[-(chord + 1) :] @ d
        return {
            "tipRatio": float(tip[:, 2].mean() / aero.mesh[-1, 0, 1]),
            "cl": flow.cl,
            "linearTwistDeg": float(np.rad2deg((tip[0, 2] - tip[-1, 2]) / 0.1)),
        }
