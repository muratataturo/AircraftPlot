"""Compile indexed meshes and exact affine displacements for the browser.

Layout per material group: float32 XYZ, uint32 triangle indices, then one
float32 XYZ displacement per active coordinate, all little-endian. The
manifest contains lengths, component IDs and material names. A content hash
prevents new manifests from loading stale geometry after a Pages deployment.
"""

import gzip
import hashlib
import json
from collections import defaultdict
from pathlib import Path

import numpy as np

from aircraftplot import PRESETS, creative, defaults, load
from aircraftplot.geometry import assemble
from aircraftplot.mesh import COLORS
from aircraftplot.parameters import coordinates
from scripts.creative_web import build


def batches(model):
    groups = defaultdict(list)
    for s in model.surfaces:
        groups[(s.group, s.material)].append(s)
    for key, parts in groups.items():
        vertices = np.concatenate([s.vertices for s in parts])
        offset = 0
        faces = []
        for s in parts:
            faces.append(s.faces + offset)
            offset += len(s.vertices)
        yield key, (vertices, np.concatenate(faces))


def compile_case(p):
    initial = defaults(p)
    origin = coordinates(p, initial)
    base = dict(batches(assemble(p, origin)))
    # Each independent shape coordinate is affine. For sweep and dihedral
    # the independent coordinate is tip displacement, not angle in degrees.
    variants = {
        key: dict(batches(assemble(p, origin | {key: value + 1}))) for key, value in origin.items()
    }
    meta = []
    payload = bytearray()
    for (group, material), (vertices, faces) in base.items():
        payload.extend(vertices.astype("<f4").tobytes())
        payload.extend(faces.astype("<u4").tobytes())
        active = []
        for key, variant in variants.items():
            moved, indices = variant[group, material]
            if not np.array_equal(indices, faces):
                raise ValueError(f"Topology changed in {group} for {key}")
            delta = moved - vertices
            delta[abs(delta) < 1e-10] = 0
            if delta.any():
                payload.extend(delta.astype("<f4").tobytes())
                active.append(key)
        meta.append(
            {
                "group": group,
                "material": material,
                "vertices": len(vertices),
                "triangles": len(faces),
                "active": active,
            }
        )
    packed = gzip.compress(bytes(payload), compresslevel=7, mtime=0)
    filename = p.name + "-" + hashlib.sha256(packed).hexdigest()[:12] + ".bin"
    return {
        "initial": initial,
        "origin": origin,
        "parts": meta,
        "file": filename,
        "tipChord": getattr(p, "ctip", 0),
    }, packed


def main():
    web = Path(__file__).resolve().parents[1] / "web"
    models = web / "public/models"
    generated = web / "src/generated"
    models.mkdir(parents=True, exist_ok=True)
    generated.mkdir(parents=True, exist_ok=True)
    catalog = {}
    for preset in PRESETS:
        details, packed = compile_case(load(preset))
        catalog[preset] = details
        (models / details["file"]).write_bytes(packed)
        print(f"{preset}: {len(packed) / 1024:.0f} KiB")
    (generated / "catalog.json").write_text(
        json.dumps({"cases": catalog, "colors": COLORS}, indent=2)
    )


if __name__ == "__main__":
    main()
    build(creative)
