"""Closest triangle with an enclosing-sphere broad phase, and a force/moment preserving nodal transfer."""

import numpy as np
from scipy.spatial import cKDTree


def dot(a, b):
    return np.einsum("ij,ij->i", a, b)


def weights(x, tri):
    """Barycentric coordinates of the closest point in each triangle, including its rim."""
    a, b, c = tri.transpose(1, 0, 2)
    u = b - a
    v = c - a
    n = np.cross(u, v)
    denom = dot(n, n)
    if denom.min() <= 0:
        raise ValueError("Collapsed surface")
    d = x - a
    j = dot(np.cross(d, v), n) / denom
    k = dot(np.cross(u, d), n) / denom
    w = np.column_stack([1 - j - k, j, k])
    edge = w.min(1) < 0
    if not edge.any():
        return w
    # Orthogonal projection outside the face. Try each clamped line segment.
    t = tri[edge]
    f = np.roll(t, -1, axis=1) - t
    g = x[edge, None, :] - t
    mu = np.clip((g * f).sum(2) / (f * f).sum(2), 0.0, 1.0)
    gap = g - mu[:, :, None] * f
    i = (gap * gap).sum(2).argmin(1)
    l = np.flatnonzero(edge)
    r = mu[np.arange(len(i)), i]
    w[l] = 0
    w[l, i] = 1 - r
    w[l, (i + 1) % 3] = r
    return w


def project(x, surface):
    """Find the nearest face. Every omitted triangle is farther than the closest vertex."""
    c = surface.mean(1)
    radius = np.linalg.norm(surface - c[:, None, :], axis=2).max(1)
    closest = cKDTree(surface.reshape(-1, 3)).query(x)[0] + 1e-9
    best = np.full(len(x), np.inf)
    index = np.full(len(x), -1)
    w = np.zeros((len(x), 3))
    for group in np.unique(np.frexp(radius)[1]):
        tri = np.flatnonzero(np.frexp(radius)[1] == group)
        r = radius[tri].max()
        tree = cKDTree(c[tri])
        for start in range(0, len(x), 512):
            end = min(start + 512, len(x))
            ids = tree.query_ball_point(x[start:end], closest[start:end] + r, return_sorted=True)
            counts = np.array([len(a) for a in ids])
            if not counts.sum():
                continue
            a = np.repeat(np.arange(start, end), counts)
            b = tri[np.concatenate(ids, dtype=np.int64, casting="unsafe")]
            sub = surface[b]
            v = weights(x[a], sub)
            residual = x[a] - np.einsum("ijk,ij->ik", sub, v)
            norm2 = dot(residual, residual)
            order = np.lexsort((norm2, a))
            first = order[np.r_[True, np.diff(a[order]) != 0]]
            keep = first[norm2[first] < best[a[first]]]
            pick = a[keep]
            best[pick] = norm2[keep]
            index[pick] = b[keep]
            w[pick] = v[keep]
    if np.any(index < 0) or w.min() < -1e-12 or not np.allclose(w.sum(1), 1, atol=1e-10, rtol=0):
        raise ValueError("Missing projection")
    return index, w, np.sqrt(best)


def nodal(x, forces, vertices, faces, rows, weights):
    """Local minimum-norm couple closes the residual moment due to the surface gap."""
    idx = faces[rows]
    triangle = vertices[idx]
    center = triangle.mean(1)
    r = triangle - center[:, None, :]
    pp = np.einsum("ij,ijk->ik", weights, triangle)
    couple = np.cross(x - pp, forces)
    cov = r.transpose(0, 2, 1) @ r
    inertia = np.eye(3)[None, :, :] * np.trace(cov, axis1=1, axis2=2)[:, None, None] - cov
    omega = np.linalg.solve(inertia, couple[:, :, None])[:, :, 0]
    rotational = np.cross(omega[:, None, :], r)
    combined = weights[:, :, None] * forces[:, None, :] + rotational
    out = np.zeros_like(vertices)
    for k in range(3):
        np.add.at(out, idx[:, k], combined[:, k])
    relative = np.linalg.norm(rotational) / np.linalg.norm(combined)
    err1 = combined.sum(1) - forces
    err2 = np.cross(triangle - x[:, None, :], combined).sum(1)
    if not np.allclose(err1, 0, atol=1e-10) or not np.allclose(err2, 0, atol=1e-10):
        raise ValueError("Load projection is inconsistent")
    return out, float(relative)
