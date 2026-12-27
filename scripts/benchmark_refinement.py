"""Solve TET4 and TET10 before and after 1:8 structural refinement only."""

import argparse
import json
from importlib import import_module
from pathlib import Path
from types import SimpleNamespace

import numpy as np

from . import airframe_web as web
from . import benchmark_airframes as a
from . import benchmark_quadratic as b
from .refinement_web import CASES, OUT, span_metrics

refine = import_module(web.VOLUME + ".refinement")


def p1_check(model, sol):
    """Integrate P1 physical forces without using the suppressed edge equations."""
    sp = model.space
    applied = model.surface.forces[: sp.n]
    recovered = np.zeros_like(applied)
    for rows in np.array_split(np.arange(len(sp.cells)), max(1, len(sp.cells) // 1024)):
        np.add.at(recovered, sp.tets[rows], model.internal(rows))
    error = float(np.max(abs(recovered - sol.internal)))
    free = ~sp.fixed[: sp.n]
    rel = float(np.linalg.norm((recovered - applied)[free]) / np.linalg.norm(applied[free]))
    net = applied.copy()
    net[~free] = sol.internal[~free]
    balance = b.resultants.wrench(sp.xyz + sol.coefficients, net, np.zeros(3))
    if not (
        error < 0.001
        and rel < 1e-6
        and np.linalg.norm(balance[:3]) < 0.01
        and np.linalg.norm(balance[3:]) < 0.2
    ):
        raise ValueError(f"Fine TET4 equilibrium check failed {error} {rel} {balance}")
    return {
        "relativePhysical": rel,
        "internalMaxN": error,
        "imbalance": b.resultants.named(balance),
    }


def tetra(model, sol):
    import meshio

    from .package_quadratic import stress_data

    sp = model.space
    f = model.surface.forces[: sp.n]
    held = sp.fixed[: sp.n]
    reaction = (sol.internal - f) * held[:, None]
    data = stress_data(model)
    # The VTK field header uses shape[1] for components. Keep all nine columns.
    return meshio.Mesh(
        sp.xyz,
        [("tetra", sp.tets)],
        point_data={
            "applied_N": f,
            "displacement_m": sol.coefficients,
            "reaction_N": reaction,
            "clamped": held.astype("u1"),
        },
        cell_data=data,
    )


def solve(task, mesh):
    """Compute the coarse TET10, fine TET4 and both fine TET10 rules."""

    def progress(s):
        print(
            f"  Newton {s['newton']:.0f}, PCG {s['iterations']:.0f}, residual {s['relative']:.4g}",
            flush=True,
        )

    controls = {
        "tolerance": 2e-8,
        "limit": 5500,
        "batch": 250,
        "budget": 512,
        "progress": progress,
    }
    parent = task.solve(**controls)
    first = refine.linear(mesh.surface, **task.material, **controls)
    main = b.q.solve(
        mesh.space,
        mesh.surface.forces,
        **task.material,
        initial=mesh.prolong(parent.coefficients),
        **controls,
    )
    high = b.q.solve(
        mesh.space,
        mesh.surface.forces,
        **task.material,
        initial=main.coefficients,
        rule=14,
        **controls,
    )
    return parent, first, main, high


def write(name, base, task, mesh, original, linear, main, high, root, export=None):
    parent = original.coefficients
    coarse = web.check_case(web.OUT, name)
    if mesh.mode != "short" or mesh.parent is not task.surface:
        raise ValueError("Use the shortest diagonal and the same source")
    sp = mesh.space
    surface = mesh.surface
    root.mkdir(exist_ok=True, parents=True)
    current = b.measure(sp.xyz, task.space.lagrange(parent))
    if abs(current["peakMm"] - coarse["tet10"]["peakMm"]) > 1e-7:
        raise ValueError("Different parent solution")
    models = (
        b.sec.SectionModel(surface, linear.coefficients, linear_space=True, **task.material),
        b.sec.SectionModel(surface, main.coefficients, **task.material),
        b.sec.SectionModel(surface, high.coefficients, rule=14, **task.material),
    )
    low = sp.xyz.min(0).tolist()
    top = sp.xyz.max(0).tolist()
    fixed = sp.xyz[sp.fixed[: sp.n]]
    old = sp.zeros()
    old[: task.space.n] = task.u4
    old[task.space.n : sp.n] = task.u4[task.space.edge].mean(1)
    now = sp.zeros()
    now[: sp.n] = linear.coefficients
    audit = refine.verify_transfer(mesh, parent)
    audit.update(
        {
            "tet4": refine.difference(sp, old, now),
            "tet10": refine.difference(sp, mesh.prolong(parent), main.coefficients),
            "baseline": span_metrics(coarse),
            "parentSHA256": b.digest(web.OUT / (name + ".json")),
        }
    )
    rows, parts = a.planes(name, models, low, top)
    data = {
        **{
            k: coarse[k]
            for k in (
                "id",
                "source",
                "ja",
                "en",
                "coupledT4",
                "geometry",
                "loads",
                "solver",
                "flow",
                "youngGPa",
                "poisson",
            )
        },
        "schema": "airframe-refinement/1",
        "transfer": audit,
        "mesh": {
            "vertices": sp.n,
            "nodes": sp.count,
            "clamped": int(sp.fixed.sum()),
            "tetrahedra": len(sp.tets),
            "faces": len(surface.faces),
            "low": low,
            "high": top,
            "fixedLow": fixed.min(0).tolist(),
            "fixedHigh": fixed.max(0).tolist(),
        },
        "tet4": {
            **b.measure(sp.xyz, linear.coefficients),
            "stats": dict(
                linear.stats,
                fixedNodes=int(sp.fixed[: sp.n].sum()),
                meshVolume=audit["refined"]["volumeM3"],
            ),
            "history": linear.history,
            "check": p1_check(models[0], linear),
        },
        "tet10": a.measure(models[1], main),
        "fourteen": {
            **a.measure(models[2], high),
            "maxDifferenceUm": b.peak_difference(sp, main.coefficients, high.coefficients),
        },
        "rows": rows,
        "preview": a.preview(
            root / (name + ".bin.gz"),
            SimpleNamespace(space=sp, surface=surface, u4=linear.coefficients),
            main,
            parts,
        ),
    }
    (root / (name + ".json")).write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n",
        encoding="utf-8",
    )
    if export is not None:
        from .package_quadratic import solid

        low_order = tetra(models[0], linear)
        low_order.point_data["change_from_original_m"] = linear.coefficients - old[: sp.n]
        change = sp.lagrange(main.coefficients - mesh.prolong(parent))
        a.fields(export / name, low_order, models, main, high, parts, change=change)
        (export / name / "original-tet4.vtk").write_bytes(base.vtk("solid"))
        solid(task.sections(original), original).write(export / name / "original-tet10.vtu")
    print(name, len(rows), "cuts", sp.count, "nodes", audit["tet10"], flush=True)
    return data


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--case", choices=CASES)
    p.add_argument("--out", type=Path, default=OUT)
    p.add_argument("--fields", type=Path)
    options = p.parse_args()
    for name in [options.case] if options.case else CASES:
        base, task = a.problem(name)
        mesh = refine.Refinement(task.surface)
        write(name, base, task, mesh, *solve(task, mesh), options.out, options.fields)


if __name__ == "__main__":
    main()
