"""Inspect an internal reference section of a TET4 or regular HEX8 solution.

Each polygon has its own vertices. This preserves the discontinuity of the
element output at a shared edge and makes the parent cell index unambiguous.
"""

import csv
import io
import math

TET = ((0, 1), (1, 2), (2, 0), (0, 3), (1, 3), (2, 3))
HEX = (
    (0, 1),
    (1, 2),
    (2, 3),
    (3, 0),
    (4, 5),
    (5, 6),
    (6, 7),
    (7, 4),
    (0, 4),
    (1, 5),
    (2, 6),
    (3, 7),
)
STRESS = ("xx", "yy", "zz", "xy", "yz", "zx")


def parse(value):
    axis, sep, text = value.partition("=")
    if not sep or axis not in ("x", "y", "z") or not math.isfinite(float(text)):
        raise ValueError("Use --cut x=12.5, y=-10 or z=0 with a coordinate in m")
    return axis, float(text)


def intersect(result, axis, metre):
    """A cut through undeformed coordinates. Include the lower side of a cell."""
    import numpy as np

    f = result.fields
    if (
        result.stats["solidState"] != "converged"
        or not all(k in f for k in ("Points", "Disp", "Mises"))
        or not ("Tets" in f or "Hex" in f)
        or axis not in ("x", "y", "z")
        or not math.isfinite(metre)
    ):
        raise ValueError("Supply a complete structural field and a finite reference plane")
    k = "xyz".index(axis)
    i, j = (k + 1) % 3, (k + 2) % 3
    x = np.asarray(f["Points"]).reshape(-1, 3)
    u = np.asarray(f["Disp"]).reshape(-1, 3)
    thermal = "NodeTemp" in f
    if thermal:
        u = np.column_stack((u, f["NodeTemp"]))
    tetra = "Tets" in f
    edges = TET if tetra else HEX
    ids = np.asarray(f["Tets" if tetra else "Hex"]).reshape(-1, 4 if tetra else 8)
    a = x[ids, k]
    hits = np.flatnonzero((a.min(1) <= metre) & (metre < a.max(1)))
    rows = []
    for parent in hits:
        points = []
        for m, n in edges:
            p, q = ids[parent, m], ids[parent, n]
            if (x[p, k] <= metre) == (x[q, k] <= metre):
                continue
            if x[q, k] < x[p, k]:
                p, q = q, p
            t = (metre - x[p, k]) / (x[q, k] - x[p, k])
            v = x[p] + t * (x[q] - x[p])
            v[k] = metre
            if any(np.array_equal(v, pt) for pt, _ in points):
                continue
            points.append((v, u[p] + t * (u[q] - u[p])))
        if len(points) < 3:
            continue
        centre = np.mean([pt for pt, _ in points], axis=0)
        points.sort(key=lambda r: math.atan2(r[0][j] - centre[j], r[0][i] - centre[i]))
        corners = np.asarray([np.concatenate(pair) for pair in points])
        weight = 0.0
        first = np.zeros(7 if thermal else 6)
        p = corners[0]
        for h in range(1, len(corners) - 1):
            q, r = corners[h], corners[h + 1]
            area = abs((q[i] - p[i]) * (r[j] - p[j]) - (q[j] - p[j]) * (r[i] - p[i])) * 0.5
            weight += area
            first += area * (p + q + r) / 3
        if not weight > 0:
            continue
        centre = first / weight
        if not tetra:
            # Regular HEX8 cuts are rectangles. The four-vertex mean integrates
            # bilinear displacement exactly and is independent of the diagonal.
            centre = corners.mean(axis=0)
        item = {
            "cell": int(parent),
            "step": int(result.stats["step"]),
            "factor": result.stats["loadFactor"],
            "area_m2": float(weight),
            **{f"{a}_m": float(centre[b]) for b, a in enumerate("xyz")},
            **{f"u{a}_mm": float(1000 * centre[b + 3]) for b, a in enumerate("xyz")},
            "mises_MPa": float(f["Mises"][parent]),
        }
        if thermal:
            key = "steady_temperature_C" if "HeatSource" in f else "temperature_C"
            item[key] = float(centre[6])
            item.update(
                {f"q{a}_W_m2": float(f["HeatFlux"][3 * parent + d]) for d, a in enumerate("xyz")}
            )
        if "Plastic" in f:
            item["plastic_pct"] = float(f["Plastic"][parent])
        if "Stress" in f:
            item.update(
                {f"s{a}_MPa": float(f["Stress"][6 * parent + d]) for d, a in enumerate(STRESS)}
            )
        rows.append((item, corners))
    if not rows:
        raise ValueError("No solid area on this plane. Choose an interior coordinate in metres.")
    return rows


def csv_data(rows):
    stream = io.StringIO(newline="")
    w = csv.DictWriter(stream, fieldnames=list(rows[0][0]), lineterminator="\n")
    w.writeheader()
    w.writerows(r[0] for r in rows)
    return stream.getvalue().encode("utf-8-sig")


def vtk(rows):
    """Write reference cut polygons with actual displacements, in SI units."""
    import numpy as np

    stream = io.BytesIO()

    def line(s):
        stream.write((s + "\n").encode("ascii"))

    def data(values, dtype=">f8"):
        stream.write(np.asarray(values, dtype=dtype).tobytes())
        stream.write(b"\n")

    vertex = np.concatenate([q for _, q in rows])
    n = len(rows)
    line("# vtk DataFile Version 3.0")
    line("Creative Mode - reference section - element values")
    line("BINARY")
    line("DATASET UNSTRUCTURED_GRID")
    line(f"POINTS {len(vertex)} double")
    data(vertex[:, :3])
    line(f"CELLS {n} {len(vertex) + n}")
    offset = 0
    ids = []
    for _, points in rows:
        size = len(points)
        ids.extend([size, *range(offset, offset + size)])
        offset += size
    data(ids, ">i4")
    line(f"CELL_TYPES {n}")
    data([5 if len(points) == 3 else 9 for _, points in rows], ">i4")
    line(f"POINT_DATA {offset}")
    line("VECTORS displacement_m double")
    data(vertex[:, 3:6])
    if vertex.shape[1] == 7:
        line("SCALARS nodal_temperature_C double 1")
        line("LOOKUP_TABLE default")
        data(vertex[:, 6])
    line(f"CELL_DATA {n}")
    for key in rows[0][0]:
        integer = key in ("cell", "step")
        line(f"SCALARS {key} {'int' if integer else 'double'} 1")
        line("LOOKUP_TABLE default")
        data([r[key] for r, _ in rows], ">i4" if integer else ">f8")
    return stream.getvalue()
