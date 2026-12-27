"""Verify non-dimensional CFD outputs and export a portable, indexed VTK."""

import gzip
import json
from hashlib import sha256


def dimensional(a, cfg, scales):
    """Convert state and transport properties to SI and check their consistency."""
    import numpy as np

    rho, velocity = scales["densityKgM3"], scales["velocityMS"]
    factors = {
        "Density": rho,
        "Velocity": velocity,
        "Momentum": rho * velocity,
        "Energy": rho * velocity**2,
        "Pressure": rho * velocity**2,
        "Temperature": cfg["temperature"],
        "Laminar_Viscosity": rho * velocity,
        "Eddy_Viscosity": rho * velocity,
    }
    for name, factor in factors.items():
        a[name] = a[name] * factor
        if not np.isfinite(a[name]).all():
            raise ValueError(f"Invalid dimensional field {name}")
    np.testing.assert_allclose(
        a["Pressure"],
        scales["staticPa"] + a["Pressure_Coefficient"] * scales["dynamicPa"],
        rtol=2e-6,
        atol=0.01,
    )
    np.testing.assert_allclose(
        a["Momentum"], a["Velocity"] * a["Density"][:, None], rtol=5e-6, atol=1e-6
    )
    np.testing.assert_allclose(
        a["Pressure"], 287.058 * a["Density"] * a["Temperature"], rtol=3e-6, atol=0.01
    )
    np.testing.assert_allclose(
        a["Mach"],
        np.linalg.norm(a["Velocity"], axis=1) / np.sqrt(1.4 * 287.058 * a["Temperature"]),
        rtol=3e-6,
        atol=2e-6,
    )
    return a


def write(case, output, record, data, ext, *, run=None, velocity=None, display=False, mixed=False):
    import numpy as np

    p = record["pressure"]
    cp = data["Pressure_Coefficient"]
    n, ne = len(data["Points"]), len(data["types"])
    width = 8 if run else 4
    vtk = bytearray()
    offsets = {}

    def line(text):
        vtk.extend((text + "\n").encode("ascii"))

    def array(name, a, t=">f4"):
        offsets[name] = len(vtk)
        vtk.extend(a.astype(t).tobytes())
        vtk.extend(b"\n")

    line("# vtk DataFile Version 3.0")
    line("Creative Mode - external " + p["solver"] + " volume - illustrative only")
    line("BINARY\nDATASET UNSTRUCTURED_GRID")
    if mixed:
        # Keep double-precision geometry. Single precision can collapse the
        # first layer where its thickness approaches one coordinate ULP.
        line(f"POINTS {n} double")
        array("points", data["Points"], ">f8")
        nt = int(np.sum(data["types"] == 10))
        cut = nt * 4
        if not (
            0 < nt < ne and np.all(data["types"][:nt] == 10) and np.all(data["types"][nt:] == 13)
        ):
            raise ValueError("Expected TET4 followed by PRISM6")
        conn = np.r_[
            np.c_[np.full(nt, 4), data["connectivity"][:cut].reshape(nt, 4)].ravel(),
            np.c_[np.full(ne - nt, 6), data["connectivity"][cut:].reshape(-1, 6)].ravel(),
        ]
        line(f"CELLS {ne} {len(conn)}")
    else:
        line(f"POINTS {n} float")
        array("points", data["Points"])
        line(f"CELLS {ne} {(width + 1) * ne}")
        conn = np.empty((ne, width + 1), dtype=np.int32)
        conn[:, 0] = width
        conn[:, 1:] = data["connectivity"].reshape(-1, width)
    array("cells", conn, ">i4")
    line(f"CELL_TYPES {ne}")
    array("types", data["types"], ">i4")
    line(f"POINT_DATA {n}")
    for key in (
        "Mach",
        "Pressure_Coefficient",
        "Pressure",
        "Density",
        "Temperature",
        "Energy",
        "Velocity",
        "Momentum",
        *(("Laminar_Viscosity", "Eddy_Viscosity") if run else ()),
    ):
        if display and key not in ("Pressure_Coefficient", "Velocity", "Mach"):
            continue
        if data[key].ndim == 2:
            line(f"VECTORS {key} float")
        else:
            line(f"SCALARS {key} float 1\nLOOKUP_TABLE default")
        array(key, data[key])
    meta = {
        "sha256": sha256(vtk).hexdigest(),
        "recipeSHA256": sha256((case / "loads.json").read_bytes()).hexdigest(),
        "source": sha256(((run or case) / "flow.vtu").read_bytes()).hexdigest(),
        "bytes": len(vtk),
        "offsets": offsets,
        "nodes": n,
        "cells": ne,
        "lower": ext.min(axis=0).tolist(),
        "upper": ext.max(axis=0).tolist(),
        "mach": p["mach"],
        "maxMach": float(data["Mach"].max()),
        "cpMin": float(cp.min()),
        "cpMax": float(cp.max()),
        "surface": record["geometry"]["sha256"],
    }
    if run:
        half = p.get("domain") != "full"
        meta.update(halfDomain=half, velocityMS=velocity, cellType="HEX8")
        if mixed:
            meta.update(cellType="TET4+PRISM6", tetrahedra=nt, prisms=ne - nt, pointType="double")
        if half:
            meta["lower"][1] = -meta["upper"][1]
        if display:
            meta.update(display=True)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.with_suffix(".vtk.gz").write_bytes(gzip.compress(vtk, compresslevel=6, mtime=0))
    output.with_suffix(".fields.json").write_text(
        json.dumps(meta, allow_nan=False, indent=2) + "\n", encoding="utf-8"
    )
    return meta
