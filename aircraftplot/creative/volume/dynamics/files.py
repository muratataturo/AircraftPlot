"""Portable files for plotting, independent replay and postprocessing."""

import csv
import io
import json
from dataclasses import asdict
from hashlib import sha256

import numpy as np

from .loads import geometry


def encode(report):
    return (json.dumps(report, indent=2, allow_nan=False) + "\n").encode()


def table(rows):
    f = io.StringIO()
    out = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
    out.writeheader()
    out.writerows(rows)
    return f.getvalue().encode()


def modal_rows(solution, count=None, probe=None):
    size = len(solution.omega) if count is None else count
    metrics = solution.metrics(size)
    if probe is not None:
        metrics["probeZM"] = solution.q[:, :size] @ solution.basis[:size, 3 * probe + 2]
    return [
        {
            "step": i,
            "timeS": t,
            "load": load,
            **{key: values[i] for key, values in metrics.items()},
            **{f"q{j + 1}M": v for j, v in enumerate(solution.q[i, :size])},
            **{f"v{j + 1}Mps": v for j, v in enumerate(solution.velocity[i, :size])},
        }
        for i, (t, load) in enumerate(zip(solution.pulse.times, solution.pulse.load, strict=True))
    ]


def vtk(mesh, vectors, scalars=None, stress=None):
    xyz, cells, _ = geometry(mesh)
    n, ne = len(xyz), len(cells)
    data = bytearray(b"# vtk DataFile Version 3.0\nStructural response [SI]\n")
    data.extend(b"BINARY\nDATASET UNSTRUCTURED_GRID\n")

    def put(label, a, kind=">f8"):
        data.extend((label + "\n").encode("ascii"))
        data.extend(np.asarray(a, dtype=kind).tobytes())
        data.extend(b"\n")

    put(f"POINTS {n} double", xyz)
    put(f"CELLS {ne} {ne * 5}", np.column_stack((np.full(ne, 4), cells)), ">i4")
    put(f"CELL_TYPES {ne}", np.full(ne, 10), ">i4")
    data.extend(f"POINT_DATA {n}\n".encode())
    for key, value in vectors.items():
        put("VECTORS " + key + " double", np.asarray(value).reshape(n, 3))
    if scalars or stress is not None:
        data.extend(f"CELL_DATA {ne}\n".encode())
        for key, value in (scalars or {}).items():
            put(f"SCALARS {key} double 1\nLOOKUP_TABLE default", np.asarray(value).reshape(ne))
        if stress is not None:
            put("TENSORS cauchy_Pa double", stress.reshape(ne, 3, 3))
    return bytes(data)


def frame_vtk(mesh, body, frame):
    return vtk(
        mesh,
        {
            "displacement_m": frame.u,
            "velocity_m_per_s": frame.velocity,
            "acceleration_m_per_s2": frame.acceleration,
            "balanced_load_N": frame.row["load"] * body.load,
            "internal_force_N": frame.state.force,
        },
        {
            "von_mises_Pa": frame.state.equivalent(),
            "J": frame.state.determinant,
        },
        frame.state.stress,
    )


def write(path, mesh, modes, force, response, source, direct=None):
    """Write only the fields at each peak. The CSV retains all sample times."""
    pulse = response.pulse
    probe = int(np.argmax(geometry(mesh)[0][:, 1]))
    history = modal_rows(response, probe=probe)
    peak = max(history, key=lambda row: row["rmsM"])
    u, v = response.state(peak["step"])
    records = {
        "schema": "aero-pulse/1",
        "input": source,
        "pulse": asdict(pulse),
        "alphaPerS": float(2 * pulse.damping * response.omega[0]),
        "probeNode": probe,
        "modes": modes.summary,
        "generalizedN": response.generalized.tolist(),
        "maxRms": peak,
        "samplesPerFastestPeriod": float(2 * np.pi / response.omega[-1] / pulse.dt),
        "direct": None,
    }
    files = {}

    def save(name, data):
        (path / name).write_bytes(data)
        files[name] = sha256(data).hexdigest()

    save("modal.csv", table(history))
    save("loads.tet", mesh)
    save("modes.vtk", modes.vtk(mesh))
    save(
        "modal-peak.vtk",
        vtk(
            mesh,
            {
                "displacement_m": u,
                "velocity_m_per_s": v,
                "reference_force_N": force,
            },
        ),
    )
    if direct is not None:
        records["direct"] = direct.summary()
        save("direct.csv", table(direct.history))
        for name, frame in direct.peaks.items():
            save("peak-" + name + ".vtk", frame_vtk(mesh, direct.body, frame))
    records["sha256"] = files.copy()
    save("response.json", encode(records))
    return records
