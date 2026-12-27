"""Export pressure continuation, complex modal data and VTK fields in SI units."""

import csv
import json
from hashlib import sha256
from io import BytesIO, StringIO
from pathlib import Path

import numpy as np

from . import direct, modes, study
from .roots import mac


def encode(value):
    return (json.dumps(value, indent=2, allow_nan=False) + "\n").encode()


def packed(**arrays):
    buf = BytesIO()
    np.savez_compressed(buf, **arrays)
    return buf.getvalue()


def table_bytes(table):
    return packed(
        omega=table.basis.omega,
        modes=table.basis.vectors,
        info=np.asarray(json.dumps(table.basis.summary, allow_nan=False)),
        k=table.k,
        force=table.force,
        panels=table.panels,
        lift_slope=table.lift_slope,
    )


def read_table(path):
    with np.load(path, allow_pickle=False) as obj:
        basis = modes.Basis(obj["omega"], obj["modes"], json.loads(str(obj["info"])))
        return study.Table(
            basis, obj["k"], obj["force"], int(obj["panels"]), float(obj["lift_slope"])
        )


def rows(pressure, traces):
    buf = StringIO()
    out = csv.writer(buf, lineterminator="\n")
    out.writerow(
        [
            "branch",
            "step",
            "pressurePa",
            "frequencyHz",
            "growthPerS",
            "decayRatio",
            "stepMAC",
            "residual",
            "iterations",
        ]
    )
    for i, path in enumerate(traces):
        for j, p in enumerate(path):
            out.writerow(
                [
                    i + 1,
                    j,
                    pressure[j],
                    p.hz,
                    float(p.s.real),
                    float(-p.s.real / abs(p.s)),
                    float(mac(p.u, path[j - 1].u)) if j else 1.0,
                    p.relative,
                    p.steps,
                ]
            )
    return buf.getvalue().encode("ascii")


def coordinates(traces):
    """Align adjacent complex vectors so the animation phase stays continuous."""
    out = []
    for path in traces:
        for j, p in enumerate(path):
            u = p.u.copy()
            if j:
                u *= np.exp(-1j * np.angle(np.vdot(out[-1], u)))
            out.append(u)
    return np.asarray(out)


def vtk(points, blocks, *, point_data=None, cell_data=None):
    data = bytearray(b"# vtk DataFile Version 3.0\nHarmonic fields in SI at 1 mm excursion\n")
    data.extend(b"BINARY\nDATASET UNSTRUCTURED_GRID\n")

    def put(name, array, dtype=">f8"):
        data.extend((name + "\n").encode("ascii"))
        data.extend(np.asarray(array, dtype=dtype).tobytes())
        data.extend(b"\n")

    put(f"POINTS {len(points)} double", points)
    cells = np.concatenate(
        [np.column_stack((np.full(len(b), b.shape[1]), b)).ravel() for _, b in blocks]
    )
    types = np.concatenate([np.full(len(b), typ) for typ, b in blocks])
    put(f"CELLS {len(types)} {len(cells)}", cells, ">i4")
    put(f"CELL_TYPES {len(types)}", types, ">i4")
    for group, fields, n in (
        ("POINT_DATA", point_data, len(points)),
        ("CELL_DATA", cell_data, len(types)),
    ):
        if fields:
            data.extend(f"{group} {n}\n".encode())
            for key, val in fields.items():
                a = np.asarray(val)
                if a.shape == (n, 3):
                    put(f"VECTORS {key} double", a)
                elif a.shape == (n,):
                    put(f"SCALARS {key} double 1\nLOOKUP_TABLE default", a)
                else:
                    raise ValueError("Unexpected VTK dimension")
    return bytes(data)


def surface(wing, field):
    d = wing.solid
    blocks = [(typ, e.nodes) for typ, e in zip((9, 5, 3), d.elements, strict=True)]
    return vtk(
        d.x,
        blocks,
        point_data={
            "U_real_m": field.movement.real,
            "U_imag_m": field.movement.imag,
            "node": d.ids,
        },
        cell_data={
            "property": np.concatenate([e.prop for e in d.elements]),
            "element": np.concatenate([e.eid for e in d.elements]),
        },
    )


def pressure(field):
    pts = field.corners.reshape(-1, 3)
    blocks = [(9, np.arange(len(pts)).reshape(-1, 4))]
    pa = field.jump * field.summary["pressurePa"]
    return vtk(
        pts,
        blocks,
        cell_data={
            "deltaCp_real": field.jump.real,
            "deltaCp_imag": field.jump.imag,
            "deltaP_real_Pa": pa.real,
            "deltaP_imag_Pa": pa.imag,
        },
    )


def field_bytes(field):
    return packed(
        coordinates=field.coordinates,
        movement=field.movement,
        corners=field.corners,
        jump=field.jump,
        info=np.asarray(json.dumps(field.summary, allow_nan=False)),
    )


def read_field(path):
    with np.load(path, allow_pickle=False) as f:
        return direct.Field(
            json.loads(str(f["info"])), f["coordinates"], f["movement"], f["corners"], f["jump"]
        )


def solution(wing, table, result, traces, fields):
    """Return a portable result, including the M-normalized elastic basis."""
    header = study.header(wing)
    content = {
        "table.npz": table_bytes(table),
        "tracks.csv": rows(header["pressurePa"], traces),
        "coefficients.npz": packed(coefficients=coordinates(traces)),
    }
    for i, field in enumerate(fields):
        content[f"neutral-{i + 1}.npz"] = field_bytes(field)
        content[f"neutral-{i + 1}-structure.vtk"] = surface(wing, field)
        content[f"neutral-{i + 1}-pressure.vtk"] = pressure(field)
    report = {
        "schema": "crm-flutter/1",
        "model": header,
        "structure": table.basis.summary,
        "analysis": result,
        "direct": [field.summary for field in fields],
        "sha256": {name: sha256(b).hexdigest() for name, b in content.items()},
    }
    content["result.json"] = encode(report)
    return content


def write(path, content):
    path = Path(path)
    path.mkdir(exist_ok=False, parents=True)
    for key, data in content.items():
        (path / key).write_bytes(data)
