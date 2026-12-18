"""Read an uncompressed, serial SU2 VTU by element type for data exchange."""

import struct
from xml.etree import ElementTree


def fields(path, vtk_type=10):
    """Use the byte count prefix of each array. Raw streams can contain newlines."""
    import numpy as np

    if vtk_type not in (9, 10, 12) or path.stat().st_size > 320 * 1024**2:
        raise ValueError("Unexpected SU2 cell type or VTU size")
    width = {9: 4, 10: 4, 12: 8}[vtk_type]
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
        and result["connectivity"].shape == (width * e,)
        and np.min(result["connectivity"]) >= 0
        and np.max(result["connectivity"]) < n
        and np.array_equal(result["offsets"], width * np.arange(1, e + 1))
        and result["types"].shape == (e,)
        and np.all(result["types"] == vtk_type)
    ):
        raise ValueError("Unexpected SU2 connectivity or element type")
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
