"""Self-contained color glTF 2.0 output for Creative Mode, in metres.

The renderer supplies flat normals when NORMAL is absent. A transform on
the root converts Z-up to Y-up without modifying the indexed coordinates.
"""

import json
import math
import struct
import sys
from array import array

from . import validate
from .loft import surfaces

COLORS = {
    "shell": "edf3fc",
    "metal": "a7b8ce",
    "wing": "c4d0df",
    "dark": "24344d",
    "glass": "14273f",
    "signal": "ff7845",
    "rim": "dce7f3",
}
PAINTS = {
    "blue": ("164fde", "6ac2ff"),
    "teal": ("007d7c", "56dac9"),
    "orange": ("e45419", "ffb746"),
    "rose": ("bd204e", "f69eb5"),
    "slate": ("273851", "7b9abf"),
}


def _linear(value):
    x = value / 255
    return x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4


def _chunk(label, data):
    return struct.pack("<I4s", len(data), label) + data


def glb(design, paint="blue", name="AircraftPlot concept", source=""):
    """Return an indexed GLB with semantically named parts and no external URIs."""
    validate(design)
    if paint not in PAINTS:
        raise ValueError("Unknown color scheme")
    accent, stripe = PAINTS[paint]
    colors = {**COLORS, "accent": accent, "stripe": stripe}
    materials = []
    groups = {}
    accessors = []
    views = []
    binary = bytearray()

    def attribute(items, vertex):
        data = array("f" if vertex else "H", items)
        if sys.byteorder != "little":
            data.byteswap()
        index = len(views)
        n = len(data) // 3 if vertex else len(data)
        count = len(data) * data.itemsize
        views.append(
            {
                "buffer": 0,
                "byteOffset": len(binary),
                "byteLength": count,
                "target": 34962 if vertex else 34963,
            }
        )
        binary.extend(data.tobytes())
        binary.extend(bytes((-count) % 4))
        a = {
            "bufferView": index,
            "componentType": 5126 if vertex else 5123,
            "count": n,
            "type": "VEC3" if vertex else "SCALAR",
        }
        if vertex:
            if sys.byteorder != "little":
                data.byteswap()
            a["min"] = [min(data[i::3]) for i in range(3)]
            a["max"] = [max(data[i::3]) for i in range(3)]
        accessors.append(a)
        return index

    for group, material, side, points, triangles in surfaces(design):
        if material not in materials:
            materials.append(material)
        if (
            len(points) % 3
            or len(triangles) % 3
            or min(triangles) < 0
            or max(triangles) >= len(points) // 3
        ):
            raise ValueError("Invalid surface indices")
        groups.setdefault(group, []).append(
            {
                "attributes": {"POSITION": attribute(points, True)},
                "indices": attribute(triangles, False),
                "material": materials.index(material),
                "extras": {"side": side},
            }
        )
    table = []
    for key in materials:
        rgb = [_linear(c) for c in bytes.fromhex(colors[key])]
        table.append(
            {
                "name": key,
                "doubleSided": True,
                "pbrMetallicRoughness": {
                    "baseColorFactor": [*rgb, 1.0],
                    "metallicFactor": 0.06,
                    "roughnessFactor": 0.55,
                },
            }
        )
    rot = math.sqrt(0.5)
    root = {
        "name": name,
        "rotation": [-rot, 0, 0, rot],
        "children": list(range(1, len(groups) + 1)),
        "extras": {
            "source": source,
            "description": "Illustrative geometry. Not for manufacture or operations.",
        },
    }
    model = {
        "asset": {"version": "2.0", "generator": "AircraftPlot Creative Mode"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [root, *[{"name": k, "mesh": index} for index, k in enumerate(groups)]],
        "meshes": [{"name": k, "primitives": v} for k, v in groups.items()],
        "materials": table,
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(binary)}],
    }
    encoded = json.dumps(model, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
    encoded += b" " * ((-len(encoded)) % 4)
    payload = _chunk(b"JSON", encoded) + _chunk(b"BIN\0", binary)
    return struct.pack("<4sII", b"glTF", 2, len(payload) + 12) + payload
