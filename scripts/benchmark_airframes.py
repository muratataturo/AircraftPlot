"""Rerun full-span TET4, then solve the same load with quadratic tetrahedra.

All CFD loads and geometry are local. Optional VTU exports include physical
midpoint displacements, reactions, stresses and individual section triangles.
"""

import argparse
import json
from pathlib import Path

import numpy as np

from . import airframe_web as web
from . import benchmark_quadratic as b

q = b.q


def problem(name):
    if name not in web.CASES:
        raise ValueError("Unknown airframe")
    path = web.PRISMS / ("sa-" + name)
    config = b.read(path / "study.json")
    geom = b.DATA / config["geometry"] if config["geometry"] else path
    base, _ = b.baseline(path, geom)
    if abs(base.stats["maxDispMm"] - config["parts"]["total"]["maxDispMm"]) > 1e-7:
        raise ValueError("Original TET4 displacement changed")
    return base, q.Reanalysis(base)


def both(task):
    def log(s):
        print(
            f"  Newton {s['newton']:.0f}, {s['iterations']:.0f} PCG, residual {s['relative']:.3g}",
            flush=True,
        )

    main = task.solve(progress=log, batch=500)
    high = task.solve(rule=14, initial=main.coefficients, progress=log, batch=500)
    return main, high


def measure(model, solution):
    sp = model.space
    return {
        **b.measure(model.ref, sp.lagrange(solution.coefficients)),
        "stats": solution.stats,
        "history": solution.history,
        "check": b.volume_check(model, solution),
    }


def sample(model, axis, at, side):
    item = model.section(axis, at, side, samples=True)
    s = item.pop("samples")
    w = s["weightsM2"]
    k = "xyz".index(axis)
    normal = (s["cauchyPa"][:, :, k, k] * w).sum(1) / w.sum(1) * 1e-6
    arm = s["mapped"] - item["originM"]
    return item, {
        "points": s["triangles"],
        "parent": s["cell"],
        "normal_MPa": normal,
        "force_N": s["tractionN"].sum(1),
        "moment_Nm": np.cross(arm, s["tractionN"]).sum(1),
    }


def planes(name, models, low, high):
    first, second, quad = models
    rows = []
    pieces = []
    for i, (axis, side, frac, pos) in enumerate(web.stations(name, low, high)):
        a, f = sample(first, axis, pos, side)
        c, g = sample(second, axis, pos, side)
        d = quad.section(axis, pos, side)
        np.testing.assert_array_equal(f["parent"], g["parent"])
        np.testing.assert_array_equal(f["points"], g["points"])
        g["normal4_MPa"] = f["normal_MPa"]
        g["section_id"] = np.full(len(g["points"]), i, dtype="<i4")
        g["axis"] = np.full(len(g["points"]), "xyz".index(axis), dtype="<i4")
        g["side"] = np.full(len(g["points"]), side, dtype="<i4")
        pieces.append(g)
        rows.append(
            {
                "axis": axis,
                "side": side,
                "fraction": frac,
                "stationM": pos,
                "triangles": len(g["points"]),
                "tet4": a,
                "tet10": c,
                "fourteen": d,
            }
        )
    return rows, {k: np.concatenate([p[k] for p in pieces]) for k in pieces[0]}


def preview(path, task, main, pieces):
    """Edge samples are evaluated directly, not interpolated from TET4."""
    sp = task.space
    face = task.surface
    ids, inv = np.unique(face.nodes, return_inverse=True)
    panels = inv.reshape(-1, 6)[:, [[0, 3, 5], [3, 1, 4], [5, 4, 2], [3, 4, 5]]].reshape(-1, 3)
    x = np.vstack((sp.xyz, sp.midpoints()))
    v = sp.zeros()
    v[: sp.n] = task.u4
    u4 = sp.lagrange(v)
    u10 = sp.lagrange(main.coefficients)
    count = len(pieces["points"])
    tiles = np.empty((count, 3, 2))
    for axis in range(3):
        sel = pieces["axis"] == axis
        tiles[sel] = np.delete(pieces["points"][sel], axis, axis=2)
    header = (web.MAGIC, 1, len(ids), len(panels), count, sp.count, sp.n, len(sp.tets))
    code = b.binary(
        path,
        header,
        (ids, "<u4"),
        (panels, "<u4"),
        (x[ids], "<f4"),
        (u4[ids], "<f4"),
        (u10[ids], "<f4"),
        (tiles, "<f4"),
        (pieces["normal4_MPa"], "<f4"),
        (pieces["normal_MPa"], "<f4"),
    )
    return {
        "sha256": code,
        "nodes": len(ids),
        "panels": len(panels),
        "triangles": count,
    }


def fields(root, base, models, main, high, pieces, *, change=None):
    import meshio

    from .package_quadratic import BLOCKS, solid

    root.mkdir(exist_ok=True, parents=True)
    if isinstance(base, meshio.Mesh):
        base.write(root / "tet4.vtk")
    else:
        (root / "tet4.vtk").write_bytes(base.vtk("solid"))
    mesh = solid(models[1], main)
    if change is not None:
        mesh.point_data["change_from_original_m"] = change
    mesh.write(root / "tet10.vtu")
    solid(models[2], high).write(root / "tet10-q14.vtu")
    p = pieces["points"].reshape(-1, 3)
    meshio.Mesh(
        p,
        [("triangle", np.arange(len(p), dtype="<i4").reshape(-1, 3))],
        cell_data={k: [v] for k, v in pieces.items() if k != "points"},
    ).write(root / "sections.vtu")
    (root / "airframe.vtm").write_text(BLOCKS, encoding="utf-8")


def write(name, base, task, main, high, out, export=None):
    sp = task.space
    path = web.PRISMS / ("sa-" + name)
    config = b.read(path / "study.json")
    audit = b.read(path / "audit.json")
    settings = audit.get("conditions") or audit["configuration"]
    models = task.sections(), task.sections(main), task.sections(high, rule=14)
    low = sp.xyz.min(0).tolist()
    top = sp.xyz.max(0).tolist()
    held = sp.xyz[sp.fixed[: sp.n]]
    out.mkdir(exist_ok=True, parents=True)
    rows, pieces = planes(name, models, low, top)
    data = {
        "schema": "airframe-sections/1",
        "id": name,
        "source": path.name,
        "ja": config["ja"],
        "en": config["en"],
        "coupledT4": config["coupled"],
        "geometry": audit["tetraSHA256"],
        "loads": b.digest(path / "loads.json"),
        "solver": b.digest(web.SOLVER),
        "flow": {
            **{k: settings[k] for k in ("mach", "angle", "sideslip", "reynolds")},
            **audit["full"],
            "cells": int(base.stats["solverCells"]),
            "dynamicPa": audit["scales"]["dynamicPa"],
            "iterations": audit["iterations"],
            "logRho": audit["logRho"],
        },
        "youngGPa": base.inputs["youngGpa"],
        "poisson": base.inputs["poisson"],
        "mesh": {
            "vertices": sp.n,
            "nodes": sp.count,
            "clamped": int(sp.fixed.sum()),
            "tetrahedra": len(sp.tets),
            "faces": len(task.surface.faces),
            "low": low,
            "high": top,
            "fixedLow": held.min(0).tolist(),
            "fixedHigh": held.max(0).tolist(),
        },
        "tet4": {
            **b.measure(sp.xyz, task.u4),
            "stats": {
                k: base.stats[k]
                for k in (
                    "minJ",
                    "maxJ",
                    "newton",
                    "relative",
                    "strainEnergyJ",
                    "fixedNodes",
                    "meshVolume",
                )
            },
        },
        "tet10": measure(models[1], main),
        "fourteen": {
            **measure(models[2], high),
            "maxDifferenceUm": b.peak_difference(sp, main.coefficients, high.coefficients),
        },
        "rows": rows,
        "preview": preview(out / (name + ".bin.gz"), task, main, pieces),
    }
    (out / (name + ".json")).write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n",
        encoding="utf-8",
    )
    if export is not None:
        fields(export / name, base, models, main, high, pieces)
    print(
        name,
        len(rows),
        "sections, peak mm",
        data["tet10"]["peakMm"],
        "Mx L1 %",
        *(web.score(rows, k, "y", "MxNm") for k in web.TYPES),
        flush=True,
    )
    return data


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--case", choices=web.CASES)
    p.add_argument("--out", type=Path, default=web.OUT)
    p.add_argument("--fields", type=Path)
    args = p.parse_args()
    cases = [args.case] if args.case else web.CASES
    for name in cases:
        print(name, flush=True)
        base, task = problem(name)
        write(name, base, task, *both(task), args.out, args.fields)


if __name__ == "__main__":
    main()
