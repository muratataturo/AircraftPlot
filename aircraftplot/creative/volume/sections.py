"""Area averages and best-fitting rotations on material sections of TET4 solids.

The cut uses the reference y coordinate. For each crossed tetrahedron, linearly
interpolate the displacement to edge intersections, triangulate the convex
section and integrate quadratic moments exactly. Positive rotation about +y
raises the leading edge in the x-aft, y-starboard, z-up convention.
"""

STATIONS = tuple(range(20, 100, 2)) + (99,)


def section(x, u, tets, y):
    """Measure mean vertical displacement and in-plane rigid fit, using SI input."""
    import numpy as np

    rows = x[tets, 1]
    ids = tets[(rows.min(axis=1) <= y) & (rows.max(axis=1) > y)]
    if not len(ids):
        raise ValueError("No volume crosses the requested span station")
    p = x[ids, 1]
    edge = np.array([[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]])
    hits = (p[:, edge[:, 0]] <= y) != (p[:, edge[:, 1]] <= y)
    count = hits.sum(axis=1)
    if not np.all((count == 3) | (count == 4)):
        raise ValueError("Invalid TET4 cut")
    faces = []
    for n in (3, 4):
        keep = count == n
        if not keep.any():
            continue
        cells = ids[keep]
        i, j = edge[np.nonzero(hits[keep])[1]].T
        a = cells[np.arange(len(cells)).repeat(n), i]
        b = cells[np.arange(len(cells)).repeat(n), j]
        t = (y - x[a, 1]) / (x[b, 1] - x[a, 1])

        xy = x[a] + t[:, None] * (x[b] - x[a])
        du = u[a] + t[:, None] * (u[b] - u[a])
        values = np.column_stack((xy[:, [0, 2]], du[:, [0, 2]])).reshape(-1, n, 4)
        if n == 4:
            delta = values[:, :, :2] - values[:, :, :2].mean(axis=1, keepdims=True)
            idx = np.arctan2(delta[:, :, 1], delta[:, :, 0]).argsort(axis=1)
            values = values[np.arange(len(cells))[:, None], idx]
            faces.append(values[:, [0, 2, 3]])
        faces.append(values[:, :3])
    faces = np.vstack(faces)
    e = faces[:, 1:, :2] - faces[:, :1, :2]
    area = np.abs(e[:, 0, 0] * e[:, 1, 1] - e[:, 0, 1] * e[:, 1, 0]) / 2
    total = float(area.sum())
    if not np.isfinite(total) or total <= 0:
        raise ValueError("No positive section area")
    # Symmetric triangle rule, exact through degree two. This includes all
    # products of the original coordinates and linearly interpolated motions.
    basis = np.eye(3) / 2 + np.ones((3, 3)) / 6
    samples = (basis @ faces).reshape(-1, 4)
    weight = area.repeat(3) / (3 * total)
    centre = weight @ samples
    rx, rz, dx, dz = (samples - centre).T
    magnitude = weight @ (rx * rx + rz * rz)
    cosine = magnitude + weight @ (rx * dx + rz * dz)
    sine = weight @ (rz * dx - rx * dz)
    if not np.isfinite(cosine + sine) or np.hypot(cosine, sine) <= 1e-12 * magnitude:
        raise ValueError("Undefined best-fitting rotation")
    angle = np.arctan2(sine, cosine)
    ex = dx + (1 - np.cos(angle)) * rx - np.sin(angle) * rz
    ez = dz + (1 - np.cos(angle)) * rz + np.sin(angle) * rx
    return {
        "yM": float(y),
        "areaM2": total,
        "zMm": float(centre[3] * 1000),
        "twistDeg": float(np.degrees(angle)),
        "fitRmsMm": float(1000 * np.sqrt(weight @ (ex * ex + ez * ez))),
    }


def stations(result, percentages=STATIONS):
    """A left/right pair per station, all lengths in physical reference units.

    These are chordwise x-z rotations about +y. They include local distortion
    and are not elastic-axis twist or the aerodynamic angle of attack.
    """
    import numpy as np

    if (
        not all(k in result.fields for k in ("Points", "Disp", "Tets"))
        or result.stats["solidState"] != "converged"
    ):
        raise ValueError("Use a converged TET4 solution with saved displacements")
    points = np.asarray(result.fields["Points"]).reshape(-1, 3)
    displacement = np.asarray(result.fields["Disp"]).reshape(-1, 3)
    cells = np.asarray(result.fields["Tets"]).reshape(-1, 4)
    lo, hi = float(points[:, 1].min()), float(points[:, 1].max())
    centre = (lo + hi) / 2
    semispan = (hi - lo) / 2
    if not semispan > 0:
        raise ValueError("Expected nonzero span")
    rows = []
    for eta in percentages:
        if not 0 < eta < 100:
            raise ValueError("Use open half-span stations")
        for sign, side in ((-1, "left"), (1, "right")):
            rows.append(
                {
                    "side": side,
                    "etaPct": eta,
                    **section(points, displacement, cells, centre + sign * semispan * eta / 100),
                }
            )
    return rows
