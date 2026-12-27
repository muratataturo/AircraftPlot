"""Airframe-coordinate fields and tables for the actuator-disk examples."""

from __future__ import annotations

import csv
import json
from pathlib import Path

import numpy as np

from .mac import average, centered, divergence


def save(path, item):
    Path(path).write_text(
        json.dumps(item, ensure_ascii=False, allow_nan=False, indent=2) + "\n",
        encoding="utf-8",
    )


def table(path, rows):
    with Path(path).open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def describe(field):
    h = field.mesh.h
    d = divergence(field.velocity, h)
    num = den = 0.0
    for a, b in zip(field.velocity, field.last, strict=True):
        num += float(np.sum((a - b) ** 2))
        den += float(np.sum(b**2))
    return {
        **field.summary,
        "pressureCells": int(np.prod(field.mesh.shape)),
        "copies": field.mesh.copies,
        "shape": list(field.mesh.shape),
        "meanDivMax": float(np.max(np.abs(d))),
        "endMeanRelativeL2": (num / max(1e-30, den)) ** 0.5,
        "sampleStepMin": min(r["dt"] for r in field.history),
        "sampleStepMax": max(r["dt"] for r in field.history),
    }


def full(q, quarter, odd=None):
    """Expand a cell-centered scalar or signed velocity and put z upward."""
    if quarter:
        for i in (0, 1):
            q = np.concatenate((np.flip(q, axis=i) * (-1 if odd == i else 1), q), axis=i)
    return q[:, :, ::-1]


def volume(path, field, *, length, speed, rho, origin=(0, 0, 0), body=None):
    """Legacy VTK with samples at the pressure centers, in SI units.

    The signed forces here act on the fluid. The structural files contain
    their respective reactions. Half-cell dual volumes have zero applied
    force at the outside boundaries, so averaging preserves force totals.
    """
    m = field.mesh
    lo = np.asarray(m.origin)
    n = np.array(m.shape)
    if m.quarter:
        lo[:2] = -n[:2] * m.h
        n[:2] *= 2
    lo[2] = -lo[2] - n[2] * m.h
    start = np.array(origin) + (lo + 0.5 * m.h) * length
    nx, ny, nz = n
    pitch = length * m.h
    pscale = rho * speed**2
    with Path(path).open("wb") as f:

        def line(text):
            f.write((text + "\n").encode("ascii"))

        def put(data):
            np.ascontiguousarray(data, dtype=">f4").tofile(f)
            f.write(b"\n")

        def scalar(name, data):
            line(f"SCALARS {name} float 1\nLOOKUP_TABLE default")
            put(full(data, m.quarter).T)

        def vector(name, uvw, scale):
            line(f"VECTORS {name} float")
            cols = [
                full(q, m.quarter, i).T * (scale if i != 2 else -scale) for i, q in enumerate(uvw)
            ]
            put(np.stack(cols, axis=-1))

        line("# vtk DataFile Version 3.0")
        line("Mean velocity and pressure, x aft, y starboard, z up")
        line("BINARY\nDATASET STRUCTURED_POINTS")
        line(f"DIMENSIONS {nx} {ny} {nz}")
        line(f"ORIGIN {start[0]} {start[1]} {start[2]}")
        line(f"SPACING {pitch} {pitch} {pitch}")
        line(f"POINT_DATA {nx * ny * nz}")
        vector("velocity_m_s", centered(field.velocity), speed)
        scalar("gauge_Pa", field.pressure * pscale)
        scalar("actuator_down_N_m3", average(field.source, 2) * (pscale / length))
        if body is not None:
            drag = m.zeros()
            body.force(field.velocity, drag)
            vector("frame_on_fluid_N_m3", centered(drag), pscale / length)
