"""One-way transfer from a half- or full-span viscous grid to a full closed structural skin."""

from hashlib import sha256
from pathlib import Path

import numpy as np

from ..settings import SCHEMA
from ..su2 import dump
from ..surface import MODEL_SCHEMA, TRACTION_SCHEMA, VISCOUS_SCHEMA, Surface
from . import grid
from .projection import nodal, project
from .restart import earlier
from .solution import as_dict, components, options, stats, status, wall


def split(xyz, q):
    """For display only, choose the diagonal with the better minimum triangle quality."""
    a = q[:, [[0, 1, 2], [2, 3, 0]]]
    b = q[:, [[1, 2, 3], [3, 0, 1]]]

    def quality(t):
        v = xyz[t]
        e = np.roll(v, -1, axis=2) - v
        return (
            np.linalg.norm(np.cross(e[:, :, 0], e[:, :, 1]), axis=-1) / np.sum(e**2, axis=(2, 3))
        ).min(axis=1)

    return np.where((quality(a) > quality(b))[:, None, None], a, b).reshape(-1, 3)


def reflect(x, q, p, t, scalars):
    """Two contributions on the symmetry plane sum to twice the axial/vertical vector."""
    sign = [1, -1, 1]
    outer = x[:, 1] > 0
    mirror = np.arange(len(x))
    mirror[outer] = np.arange(outer.sum()) + len(x)
    both = np.vstack([x, x[outer] * sign])
    tri = split(x, q)
    faces = np.vstack([tri, mirror[tri[:, [0, 2, 1]]]])

    def symmetric(f):
        a = np.vstack([f, f[outer] * sign])
        seam = np.flatnonzero(~outer)
        a[seam] += f[seam] * sign
        return a

    return both, faces, symmetric(p), symmetric(t), np.vstack([scalars, scalars[outer]])


def transfer(solution, triangles, angle, audit, sideslip=None):
    """Scalar interpolation is separate from force and moment preserving transfer."""
    if sideslip is None:
        x, tri, p, t, scalars = reflect(*solution)
    else:
        x, quad, p, t, scalars = solution[:5]
        tri = split(x, quad)
    vertices, first, faces = np.unique(
        triangles.reshape(-1, 3), axis=0, return_index=True, return_inverse=True
    )
    faces = faces.reshape(-1, 3)
    rows, weights, gap = project(x, vertices[faces])
    to_skin, bary, distances = project(vertices, x[tri])
    if gap.max() > 0.05 or distances.max() > 0.10:
        raise ValueError("The DPW5 and structural skins are too far apart")
    display = np.einsum("ijk,ij->ik", scalars[tri[to_skin]], bary)
    audit["projection"] = {
        "wallToSolidGapM": stats(gap),
        "solidToWallGapM": stats(distances),
        "wallVertices": len(x),
        "solidVertices": len(vertices),
    }
    mapped = []
    parts = [("pressure", p), ("shear", t)]
    if len(solution) == 6:
        parts.append(("normalViscous", solution[5]))
    for field, forces in parts:
        f, correction = nodal(x, forces, vertices, faces, rows, weights)
        before = components(x, forces, angle, sideslip=sideslip)
        after = components(vertices, f, angle, sideslip=sideslip)
        if not np.allclose(before, after, rtol=0, atol=2e-12):
            raise ValueError("Full-body load transfer failed its global balance check")
        audit["projection"][field] = {
            "relativeCouple": correction,
            "full": as_dict(after),
            "maxCoefficientError": float(np.max(np.abs(before - after))),
        }
        mapped.append(f)
    order = first.argsort()
    # Exactly one record per unique vertex. Do not count the same force per incident face.
    vectors = np.column_stack((first, *mapped[:2], display[:, 1:].round(10)))[order]
    cp = display[:, 0].round(10)[faces].ravel()
    result = cp.tolist(), vectors.ravel().tolist()
    return (*result, mapped[2][order].ravel().tolist()) if len(mapped) == 3 else result


def inspect_wall(source, directory, *, normal_stress=False):
    """Reconcile a converged CFD solution with SU2 before any structural projection."""
    d = Path(directory)
    cfg = options(d)
    chain, names = earlier(d, cfg)
    audit = status(d / "history.csv")
    audit["stages"] = chain
    audit["lastStageIterations"] = audit["iterations"]
    audit["iterations"] += sum(s["result"]["iterations"] for s in chain)
    if not audit["settled"]:
        raise ValueError("RANS residuals or the last 100 coefficients are not settled")
    g = grid.read(source, level=cfg["level"])
    angle, mach = cfg["angle"], cfg["mach"]
    beta = cfg.get("sideslip")
    solution = wall(g, d, mach, angle, audit, beta, normal_stress=normal_stress)
    scales = grid.scales(mach, cfg["temperature"], cfg["reynolds"])
    q = scales["dynamicPa"]
    if not 0.01 <= q <= 100000:
        raise ValueError("Dynamic pressure out of range")
    audit.update(
        configuration=cfg,
        scales=scales,
        source=grid.SOURCE,
        gridSHA256=grid.UGRID,
        refAreaM2=grid.AREA,
        refLengthM=grid.CHORD,
        momentCenterM=list(grid.ORIGIN),
        halfDomain=not g.full,
        wallLoad=(
            "pressure + tangential shear + normal viscous stress"
            if normal_stress
            else "pressure + tangential shear only"
        ),
        sourceSHA256={
            f: sha256((d / f).read_bytes()).hexdigest()
            for f in (
                "history.csv",
                "wing.cfg",
                "surface.csv",
                "surface.vtu",
                "forces_breakdown.dat",
                *(("restart.dat",) if normal_stress else ()),
                *names,
            )
        },
    )
    return audit, solution, len(g.hexes)


def collect(source, directory, structure, destination, *, normal_stress=False):
    """Check one converged result. Require the adjacent STL and TET to match."""
    audit, solution, cells = inspect_wall(source, directory, normal_stress=normal_stress)
    cfg = audit["configuration"]
    q = audit["scales"]["dynamicPa"]
    angle, mach, beta = cfg["angle"], cfg["mach"], cfg.get("sideslip")
    full = not audit["halfDomain"]
    structure, dest = Path(structure), Path(destination)
    stl = (structure / "loads.stl").read_bytes()
    tet = (structure / "loads.tet").read_bytes()
    skin = Surface.load(stl, area_m2=grid.AREA)
    triangles = np.asarray(skin.triangles).reshape(-1, 10)[:, :9].reshape(-1, 3, 3)
    cp, vectors, *normal = transfer(solution, triangles, angle, audit, beta)
    profile = {
        "schema": VISCOUS_SCHEMA if normal_stress else TRACTION_SCHEMA,
        **({"normalViscous": normal[0]} if normal_stress else {}),
        "solver": "SU2 RANS",
        "method": "jst-sa",
        "cells": cells,
        "mach": mach,
        "angle": angle,
        "sideslip": cfg.get("sideslip", 0),
        **({"domain": "full"} if full else {}),
        "reynolds": cfg["reynolds"],
        "dynamicPa": q,
        "iterations": audit["iterations"],
        "logRho": audit["logRho"],
        "logNu": audit["logNu"],
        "cp": cp,
        "vectors": vectors,
    }
    body = Surface.load(stl, area_m2=grid.AREA, expected=skin.digest, pressure=profile, tetra=tet)
    sha = sha256(tet).hexdigest()
    record = {
        "schema": MODEL_SCHEMA,
        "geometry": body.metadata(),
        "tetraSha256": sha,
        "pressure": profile,
        "volume": {
            "schema": SCHEMA,
            "settings": {
                "mode": "coupled",
                "pressurePa": q,
                "angle": angle,
                "sideslip": cfg.get("sideslip", 0),
                "wallLoad": "total",
                "pressureGrid": "tet4",
                "steps": 1,
            },
        },
    }
    # Keep the established key order in reproducible half-domain audit files.
    tail = {
        name: audit.pop(name)
        for name in (
            "refAreaM2",
            "refLengthM",
            "momentCenterM",
            "halfDomain",
            "wallLoad",
            "sourceSHA256",
        )
    }
    common = {name: audit.pop(name) for name in ("configuration", "scales", "source", "gridSHA256")}
    audit.update(**common, stlSHA256=skin.digest, tetraSHA256=sha, **tail)
    dest.mkdir(parents=True, exist_ok=False)
    (dest / "loads.stl").write_bytes(stl)
    (dest / "loads.tet").write_bytes(tet)
    dump(dest / "loads.json", record)
    dump(dest / "audit.json", audit)
    return audit
