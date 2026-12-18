"""Convert the SU2 8.6 serial, appended raw VTU to one portable legacy VTK.

Only for the supplied local case layout. Retain the actual tetrahedra and nodal
solution so the browser can intersect the volume at arbitrary plane positions.
The web builds unpack the compressed file with the Python standard library.
"""

import argparse
import gzip
import importlib
import json
import struct
from hashlib import sha256
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
su2 = importlib.import_module(PACKAGE + ".creative.volume.su2")


def fields(path):
    """Use the byte count prefix of each array. Raw streams can contain newlines."""
    import numpy as np

    blob = path.read_bytes()
    opening = b'<AppendedData encoding="raw">'
    head, sep, payload = blob.partition(opening)
    if not sep or b"<!DOCTYPE" in head or not payload.lstrip().startswith(b"_"):
        raise ValueError("Expected uncompressed SU2 serial VTU with raw appended arrays")
    raw = memoryview(payload)[payload.index(b"_") + 1 :]
    xml = ElementTree.fromstring(head + b"</VTKFile>")
    if xml.get("byte_order") != "LittleEndian" or xml.get("header_type") != "UInt64":
        raise ValueError("Check the VTU byte order and header type")
    result = {}
    piece = xml.find("./UnstructuredGrid/Piece")
    if piece is None or xml.get("compressor"):
        raise ValueError("Expected an uncompressed unstructured volume")
    n, e = int(piece.get("NumberOfPoints")), int(piece.get("NumberOfCells"))
    if n < 4 or e < 1:
        raise ValueError("Empty mesh")
    for item in piece.iter("DataArray"):
        offset = int(item.get("offset"))
        if offset < 0 or offset + 8 > len(raw) or item.get("format") != "appended":
            raise ValueError("Truncated or unsupported VTU data")
        (size,) = struct.unpack_from("<Q", raw, offset)
        offset += 8
        dtype = {"Int32": "<i4", "Float32": "<f4", "UInt8": "u1"}[item.get("type")]
        dim = int(item.get("NumberOfComponents", "1"))
        if offset + size > len(raw) or size % np.dtype(dtype).itemsize:
            raise ValueError("Truncated VTU array")
        data = np.frombuffer(raw[offset : offset + size], dtype=dtype)
        result[item.get("Name") or "Points"] = data if dim == 1 else data.reshape(-1, dim)
    if not (
        result["Points"].shape == (n, 3)
        and np.isfinite(result["Points"]).all()
        and result["connectivity"].shape == (4 * e,)
        and np.min(result["connectivity"]) >= 0
        and np.max(result["connectivity"]) < n
        and np.array_equal(result["offsets"], 4 * np.arange(1, e + 1))
        and result["types"].shape == (e,)
        and np.all(result["types"] == 10)
    ):
        raise ValueError("Expected only tetrahedra")
    for key in (
        "Velocity",
        "Momentum",
        "Mach",
        "Pressure_Coefficient",
        "Density",
        "Temperature",
        "Pressure",
        "Energy",
    ):
        a = result[key]
        if (
            a.shape != ((n, 3) if key in ("Velocity", "Momentum") else (n,))
            or not np.isfinite(a).all()
        ):
            raise ValueError(f"Invalid array {key}")
    return result


def convert(case, output):
    import numpy as np

    data = fields(case / "flow.vtu")
    points, faces, ne = su2.read_mesh(case / "fluid.su2")
    faces, _ = su2.oriented(points, faces)
    with (case / "fluid.su2").open(encoding="ascii") as stream:
        for line in stream:
            if line.startswith("NELEM="):
                break
        elements = np.loadtxt(stream, dtype=np.int32, usecols=(0, 1, 2, 3, 4), max_rows=ne, ndmin=2)
    if (
        elements.shape != (ne, 5)
        or not np.all(elements[:, 0] == 10)
        or not np.array_equal(elements[:, 1:].ravel(), data["connectivity"])
    ):
        raise ValueError("VTU connectivity differs from the SU2 tetrahedra")
    record = json.loads((case / "loads.json").read_text(encoding="utf-8"))
    p = record["pressure"]
    if (
        not np.array_equal(points.astype("<f4"), data["Points"])
        or p["cells"] != ne
        or len(data["types"]) != ne
    ):
        raise ValueError("Flow field belongs to another grid")
    np.testing.assert_allclose(
        data["Momentum"], data["Velocity"] * data["Density"][:, None], rtol=4e-6, atol=1e-5
    )
    cp = data["Pressure_Coefficient"]
    np.testing.assert_allclose(cp[faces].ravel(), p["cp"], rtol=1e-5, atol=2e-6)
    cfg = su2.parameters(case)
    np.testing.assert_allclose(
        data["Pressure"],
        float(cfg["FREESTREAM_PRESSURE"]) + cp * p["dynamicPa"],
        rtol=1e-6,
        atol=0.04,
    )
    n = len(points)
    vtk = bytearray()
    offsets = {}

    def line(text):
        vtk.extend((text + "\n").encode("ascii"))

    def array(name, a, t=">f4"):
        offsets[name] = len(vtk)
        vtk.extend(a.astype(t).tobytes())
        vtk.extend(b"\n")

    line("# vtk DataFile Version 3.0")
    line("Creative Mode - external SU2 Euler volume - illustrative only")
    line("BINARY\nDATASET UNSTRUCTURED_GRID")
    line(f"POINTS {n} float")
    array("points", data["Points"])
    line(f"CELLS {ne} {5 * ne}")
    conn = np.empty((ne, 5), dtype=int)
    conn[:, 0] = 4
    conn[:, 1:] = data["connectivity"].reshape(-1, 4)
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
    ):
        if data[key].ndim == 2:
            line(f"VECTORS {key} float")
        else:
            line(f"SCALARS {key} float 1\nLOOKUP_TABLE default")
        array(key, data[key])
    ext = points[faces.ravel()]
    meta = {
        "sha256": sha256(vtk).hexdigest(),
        "recipeSHA256": sha256((case / "loads.json").read_bytes()).hexdigest(),
        "source": sha256((case / "flow.vtu").read_bytes()).hexdigest(),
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
    output.parent.mkdir(parents=True, exist_ok=True)
    output.with_suffix(".vtk.gz").write_bytes(gzip.compress(vtk, compresslevel=6, mtime=0))
    output.with_suffix(".fields.json").write_text(
        json.dumps(meta, allow_nan=False, indent=2) + "\n", encoding="utf-8"
    )
    return meta


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("case", type=Path)
    p.add_argument("output", type=Path, help="File prefix, writes .vtk.gz and .fields.json")
    a = p.parse_args()
    print(convert(a.case, a.output))


if __name__ == "__main__":
    main()
