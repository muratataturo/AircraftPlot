"""Cross-check chordwise sampling with an inverse map on the original quads."""


def inverse(xyz, conn, values, targets):
    """Find both faces hit by each z-line and evaluate bilinear shape functions.

    Work from the Cartesian target coordinates. This does not walk the section
    topology, interpolate edge hits or assume a particular connectivity order.
    """
    import numpy as np

    panels = xyz[conn]
    mins = panels[:, :, :2].min(axis=1)
    maxs = panels[:, :, :2].max(axis=1)
    # Filter in the span direction first to avoid a targets × mesh array.
    indexes = []
    for marker, (x, y, _) in enumerate(targets):
        active = np.flatnonzero(
            (mins[:, 1] <= y) & (maxs[:, 1] >= y) & (mins[:, 0] <= x) & (maxs[:, 0] >= x)
        )
        indexes.extend((marker, h) for h in active)
    if not indexes:
        raise ValueError("No surface under the requested taps")
    ix, iq = np.asarray(indexes, dtype=int).T
    target = np.array([r[:2] for r in targets], float)[ix]
    vertices = panels[iq]
    base = vertices[:, 0, :2]
    a = vertices[:, 1, :2] - base
    b = vertices[:, 3, :2] - base
    twist = vertices[:, 2, :2] - base - a - b
    u = np.full((len(ix), 1), 0.5)
    v = np.full((len(ix), 1), 0.5)

    def det(p, q):
        return p[:, :1] * q[:, 1:2] - q[:, :1] * p[:, 1:2]

    with np.errstate(invalid="ignore", divide="ignore", over="ignore"):
        for _ in range(14):
            delta = target - (base + a * u + b * v + twist * u * v)
            du = a + twist * v
            dv = b + twist * u
            jac = det(du, dv)
            u, v = u + det(delta, dv) / jac, v + det(du, delta) / jac
        weights = np.hstack(((1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v))
        pos = np.einsum("ri,rij->rj", weights, vertices)
        residual = np.max(np.abs(pos[:, :2] - target), axis=1)
        ok = (weights.min(axis=1) >= -1e-9) & (residual <= 1e-10)
        cp = np.einsum("ri,ri->r", weights[ok], values[conn[iq[ok]]])
    hits = [[] for _ in targets]
    for i, z, p in zip(ix[ok], pos[ok, 2], cp, strict=True):
        if not np.isfinite(p):
            raise ValueError("Nonfinite CFD pressure")
        if not any(abs(z - t[0]) < 1e-9 and abs(p - t[1]) < 1e-7 for t in hits[i]):
            hits[i].append((z, p))
    if any(len(h) != 2 or abs(h[0][0] - h[1][0]) < 1e-7 for h in hits):
        raise ValueError("Expected one upper and one lower surface")
    return [
        float((max(h) if side == "upper" else min(h))[1])
        for h, (_, _, side) in zip(hits, targets, strict=True)
    ], float(residual[ok].max())


def alt_sample(layout, sections, x, faces, cp):
    targets = []
    for station, trace in zip(layout, sections, strict=True):
        for tap in station["taps"]:
            if 0 < tap["x"] < 1:
                targets.append((trace["le"] + trace["chord"] * tap["x"], station["y"], tap["side"]))
    values, error = inverse(x, faces, cp, targets)
    it = iter(values)
    return [next(it) if 0 < t["x"] < 1 else None for s in layout for t in s["taps"]], error
