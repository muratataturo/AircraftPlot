"""Grow straight triangular prism columns into a matching tetrahedral exterior.

The solid wall is never offset. The *old* wall of the tetrahedra moves to the
outer ends of the columns. Check the Jacobian over the entire continuous sweep,
including the gaps between the discrete layers.
"""

from dataclasses import dataclass
from itertools import combinations

import numpy as np

from .. import paired, su2
from ..aeroelastic import determinants
from ..rans.solution import stats


def dot(a, b):
    return np.sum(a * b, axis=-1)


def normal(p):
    return np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])


def _incidence(tri, n):
    # A directed face is identified modulo cyclic permutation. Sorted triples
    # and permutation parity allow matching even at the 600k tetra limit.
    x, y, z = tri.astype(np.int64).T
    parity = (x > y) ^ (x > z) ^ (y > z)
    a, b, c = np.sort(tri, axis=1).astype(np.int64).T
    if (a == b).any() or (b == c).any():
        raise ValueError("Repeated fluid vertex in a triangle")
    return (a * n + b) * n + c, parity


def validate(g):
    """All outward tetrahedron faces cancel with a neighbour or inward marker."""
    n = len(g.xyz)
    if (
        not np.isfinite(g.origin).all()
        or np.max(np.abs(g.xyz)) > 1e6
        or not np.array_equal(np.unique(g.cells), np.arange(n))
        or not np.array_equal(np.unique(g.far), g.far)
        or np.intersect1d(g.far, g.faces).size
    ):
        raise ValueError("Invalid flow vertices, farfield or pole")
    faces, _ = su2.oriented(g.xyz, g.faces)
    if not np.array_equal(faces, g.faces):
        raise ValueError("Wall normals must point into the air")
    outer = paired._outer(g)[:, [0, 2, 1]]
    surfaces = g.cells[:, [[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]]].reshape(-1, 3)
    keys, sign = _incidence(np.vstack((surfaces, g.faces, outer)), n)
    pos = np.sort(keys[sign])
    if (pos[1:] == pos[:-1]).any() or not np.array_equal(pos, np.sort(keys[~sign])):
        raise ValueError("Nonconforming flow grid or missing wall boundary")
    return outer


def _cone(normal):
    """Maximize the worst face cosine at a crease (one to three active faces)."""
    if len(normal) > 64:
        raise ValueError("Too many faces meet at one wall point")
    options = [normal]
    if len(normal) >= 2:
        a, b = normal[np.array(list(combinations(range(len(normal)), 2)))].transpose(1, 0, 2)
        options.append(a + b)
    if len(normal) >= 3:
        a, b, c = normal[np.array(list(combinations(range(len(normal)), 3)))].transpose(1, 0, 2)
        v = np.cross(b - a, c - a)
        options += [v, -v]
    d = np.vstack(options)
    length = np.linalg.norm(d, axis=1)
    d = d[length > 1e-12] / length[length > 1e-12, None]
    return d[np.argmax((d @ normal.T).min(1))]


def directions(x, f):
    p = x[f]
    area = normal(p)
    mag = np.linalg.norm(area, axis=1)
    if not np.all(mag > 0):
        raise ValueError("Collapsed wall triangle")
    unit = area / mag[:, None]
    # Uniform weights prevent the large triangles at a tip dominating a small face.
    d = np.zeros_like(x)
    for j in range(3):
        np.add.at(d, f[:, j], unit)
    d /= np.maximum(1e-15, np.linalg.norm(d, axis=1))[:, None]
    poor = np.unique(f[dot(d[f], unit[:, None]) < 0.20])
    if len(poor):
        ix = f.ravel().argsort()
        stops = np.r_[0, np.bincount(f.ravel()).cumsum()]
        for i in poor:
            d[i] = _cone(unit[ix[stops[i] : stops[i + 1]] // 3])
    cosine = dot(d[f], unit[:, None])
    if cosine.min() < 0.01:
        raise ValueError("Cannot fit a positive prism in a sharp corner. Refine the wall grid.")
    altitude = mag / np.linalg.norm(np.roll(p, 1, axis=1) - p, axis=2).max(1)
    cap = np.full(len(x), np.inf)
    for j in range(3):
        np.minimum.at(cap, f[:, j], 0.45 * altitude)
    return d, cap, float(cosine.min())


def sweep(x, v):
    """Corner determinants at t=0,1 and their exact minima for 0 <= t <= 1.

    At fixed column fraction t the prism determinant is affine on the
    triangle, so checking the three quadratic minima bounds the whole prism.
    """
    a = normal(x)
    b = normal(x + v)
    mid = normal(x + 0.5 * v)
    c = normal(v)
    f0 = dot(a[:, None], v)
    f1 = dot(b[:, None], v)
    q = dot(c[:, None], v)
    l = f1 - f0 - q
    t = np.clip(-l / (2 * np.where(q > 0, q, 1)), 0, 1)
    floor = np.minimum(np.minimum(f0, f1), f0 + t * (l + t * q))
    volume = dot((a + 4 * mid + b) / 12, v.mean(1))
    return f0, floor, volume


def _smooth(f, height):
    # Change at most by 50% along a surface edge. Reductions only.
    for _ in range(48):
        prev = height.copy()
        target = 1.5 * prev[f].min(1)
        for j in range(3):
            np.minimum.at(height, f[:, j], target)
        if np.array_equal(height, prev):
            return
    raise ValueError("Excessive wall-height variation")


@dataclass(frozen=True)
class Hybrid:
    xyz: np.ndarray
    cells: np.ndarray
    faces: np.ndarray
    farfield: np.ndarray
    columns: np.ndarray
    local: np.ndarray
    report: dict

    @property
    def wall(self):
        return self.columns[0]

    @property
    def nprisms(self):
        return (len(self.columns) - 1) * len(self.faces)

    def prisms(self):
        # SU2 type 13 tests nodes 0,2,1 against 3, opposite to TET4.
        f = self.local[:, [0, 2, 1]]
        for below, above in zip(self.columns[:-1], self.columns[1:], strict=True):
            yield np.column_stack((below[f], above[f]))

    def write(self, path):
        with path.open("w", encoding="ascii", newline="\n") as stream:
            print("NDIME= 3", file=stream)
            print("NELEM=", len(self.cells) + self.nprisms, file=stream)
            np.savetxt(stream, self.cells, fmt="10 %d %d %d %d")
            for p in self.prisms():
                np.savetxt(stream, p, fmt="13 %d %d %d %d %d %d")
            print("NPOIN=", len(self.xyz), file=stream)
            np.savetxt(
                stream, np.c_[self.xyz, np.arange(len(self.xyz))], fmt="%.17g %.17g %.17g %d"
            )
            print("NMARK= 2", file=stream)
            for name, tri in (("body", self.faces), ("farfield", self.farfield)):
                print("MARKER_TAG=", name, file=stream)
                print("MARKER_ELEMS=", len(tri), file=stream)
                np.savetxt(stream, tri, fmt="5 %d %d %d")


def build(g, *, first_m, layers=16, growth=1.48):
    """Dimensionally explicit first layer target. Record actual spacing after clipping."""
    if (
        type(layers) is not int
        or not 2 <= layers <= 32
        or not 1.0 <= growth <= 1.8
        or not 1e-9 <= first_m <= g.length / 50
    ):
        raise ValueError("Check first layer, growth and prism count")
    ids, f = np.unique(g.faces, return_inverse=True)
    f = f.reshape(-1, 3)
    if len(g.xyz) + layers * len(ids) > 1000000 or len(g.cells) + layers * len(f) > 2000000:
        raise ValueError("Reduce the grid or layer count for local SU2")
    far = validate(g)
    x = g.xyz[ids]
    d, cap, min_cos = directions(x, f)
    widths = growth ** np.arange(layers)
    total = first_m * widths.sum()
    height = np.minimum(cap, total)
    baseline = determinants(g.xyz, g.cells)
    if not np.isfinite(baseline).all() or baseline.min() <= 0:
        raise ValueError("Invalid exterior tetrahedron")
    ids_by_point = np.full(len(g.xyz), -1, int)
    ids_by_point[ids] = np.arange(len(x))
    near = (ids_by_point[g.cells] != -1).any(1)
    adjacent = g.cells[near]
    # Shorten only columns which make the core or a prism invalid. Keep
    # connectivity, smooth neighbours and repeat both tests after each change.
    core = g.xyz.copy()
    for _ in range(24):
        _smooth(f, height)
        step = height[:, None] * d
        core[ids] = x + step
        ratio = determinants(core, adjacent) / baseline[near]
        f0, minimum, vol = sweep(x[f], step[f])
        bad = ids_by_point[adjacent[(ratio < 0.35) | (ratio > 3)]].ravel()
        warped = f[(minimum < 0.3 * f0).any(1)].ravel()
        shrink = np.unique(np.r_[bad[bad >= 0], warped])
        if not len(shrink):
            break
        height[shrink] *= 0.6
    else:
        raise ValueError("The prism layer does not fit into the reference mesh")
    first = height / widths.sum()
    err = abs((baseline[near] * (ratio - 1)).sum() / 6 + vol.sum()) / vol.sum()
    if not (minimum.min() > 0 and vol.min() > 0 and err <= 1e-6 and first.min() > 1e-10):
        raise ValueError("Check near-wall Jacobians, spacing and enclosed volume")
    # Retain the original wall ids for direct load and displacement exchange.
    columns = np.vstack((ids, np.arange(layers * len(ids)).reshape(layers, -1) + len(g.xyz)))
    reindex = np.arange(len(g.xyz))
    reindex[ids] = columns[-1]
    coords = [g.xyz]
    for fraction in widths.cumsum() / widths.sum():
        coords.append(x + fraction * step)
    coords[-1] = core[ids]
    xyz = np.vstack(coords)
    report = {
        "nodes": len(xyz),
        "cells": len(g.cells) + layers * len(f),
        "tetrahedra": len(g.cells),
        "prisms": layers * len(f),
        "layers": layers,
        "growth": growth,
        "firstTargetM": first_m,
        "firstLayerM": stats(first),
        "thicknessM": stats(height),
        "clippedNodes": int(np.sum(height < total)),
        "wallNodes": len(ids),
        "wallTriangles": len(g.faces),
        "outerTriangles": len(far),
        "minDirectionCos": min_cos,
        "minSweepJRatio": float((minimum / f0).min()),
        "minCoreJRatio": float(ratio.min()),
        "maxCoreJRatio": float(ratio.max()),
        "shellVolumeM3": float(vol.sum()),
        "volumeError": float(err),
    }
    return Hybrid(xyz, reindex[g.cells], g.faces, far, columns, f, report)
