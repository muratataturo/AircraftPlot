"""An original watertight swept lifting body for the local STL workflow.

The input coordinates are in millimetres to exercise unit conversion.
Rebuild with python -m scripts.example_surface.
"""

import itertools
import json
import math
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def lifting_body():
    sections = 40
    per_ring = 36
    span = 12
    chords = []
    rings = []
    for i in range(sections + 1):
        y = span * (i / sections - 0.5)
        t = abs(y) * 2 / span
        blend = math.exp(-12 * t * t)
        chord = 2.2 - 1.6 * t + 3.4 * blend
        chords.append(chord)
        nose = 1.85 + 2.75 * t - 1.85 * blend
        ring = []
        for j in range(per_ring):
            angle = j * math.tau / per_ring
            x = 0.5 - 0.5 * math.cos(angle)
            z = 0.46 * t * t + chord * (0.045 + 0.068 * blend) * math.sin(angle) * (1.23 - 0.46 * x)
            ring.append((1000 * (nose + x * chord), 1000 * y, 1000 * z))
        rings.append(ring)
    faces = []
    for low, high in itertools.pairwise(rings):
        for a in range(per_ring):
            b = (a + 1) % per_ring
            faces.extend([(low[a], low[b], high[b]), (low[a], high[b], high[a])])
    for i in (0, sections):
        tip = rings[i]
        center = tuple(sum(p[j] for p in tip) / per_ring for j in range(3))
        for a in range(per_ring):
            b = (a + 1) % per_ring
            faces.append((center, tip[a], tip[b]) if i else (center, tip[b], tip[a]))
    data = bytearray(b"Creative Mode - swept lifting body / example only / mm".ljust(80, b" "))
    data.extend(struct.pack("<I", len(faces)))
    for p, q, r in faces:
        v = [b - a for a, b in zip(p, q, strict=True)]
        w = [b - a for a, b in zip(p, r, strict=True)]
        n = [v[i] * w[(i + 1) % 3] - v[(i + 1) % 3] * w[i] for i in (1, 2, 0)]
        length = math.hypot(*n)
        data.extend(struct.pack("<12fH", *(x / length for x in n), *p, *q, *r, 0))
    area = sum((c + d) * 0.5 * span / sections for c, d in itertools.pairwise(chords))
    return bytes(data), round(area, 6)


def main():
    from hashlib import sha256

    data, area = lifting_body()
    base = ROOT / "examples/volume"
    (base / "lifting-body.stl").write_bytes(data)
    inputs = {
        "schema": "aero-surface/1",
        "geometry": {
            "unit": "mm",
            "areaM2": area,
            "massKg": 1700,
            "sha256": sha256(data).hexdigest(),
        },
        "volume": {
            "schema": "aero-volume/1",
            "settings": {
                "mode": "coupled",
                "resolution": 32,
                "angle": 6,
                "sideslip": 3,
                "pressurePa": 450,
            },
        },
    }
    (base / "lifting-body.json").write_text(json.dumps(inputs, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
