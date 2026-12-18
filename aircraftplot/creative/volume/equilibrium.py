"""Run the interactive Euler 3D and nonlinear TET4 static coupling off-line.

Fixed-point iterations update the fluid geometry from the *reference* solid,
including pressure area changes. Only settled studies produce reusable loads.
This is a steady, inviscid, filled-solid benchmark, without flutter or trim.
"""

import argparse
import csv
import json
import math
from dataclasses import replace
from hashlib import sha256
from pathlib import Path

import numpy as np

from . import Surface, euler, solve, su2
from .aeroelastic import LIMITS, Mesh, metrics
from .settings import CHOICES, DEFAULTS, ELASTIC_OPTIONS, elastic_options


def _audit(mesh, solution, solid, previous, relaxation):
    """Check the wall map and all six load coefficients before an outer step."""
    fields = solid.fields
    if solid.stats["solidState"] != "converged":
        raise ValueError("Structural solve did not converge")
    g = solution.grid
    idx = np.asarray(fields["Boundary"]).reshape(-1, 3)
    wall = mesh.wall
    ids = np.full(len(mesh.xyz), -1, dtype=int)
    ids[mesh.faces] = idx
    fixed = ids[wall]
    pts = np.asarray(fields["Points"]).reshape(-1, 3)
    if (
        (fixed < 0).any()
        or len(np.unique(fixed)) != len(wall)
        or not np.array_equal(ids[mesh.faces], idx)
        or not np.array_equal(pts[fixed], mesh.xyz[wall].astype("<f4"))
    ):
        raise ValueError("Unmatched Euler and TET4 wall nodes")
    f = np.asarray(fields["Load"]).reshape(-1, 3)[fixed]
    q = su2.dynamic_pressure(solution.inputs["staticPa"], solution.inputs["mach"])
    loads = np.r_[f.sum(0), np.cross(g.xyz[wall] - g.origin, f).sum(0) / g.length] / (q * g.area)
    s = solution.stats
    coeff = np.array([s[k] for k in ("forceX", "forceY", "forceZ", "cmx", "cmy", "cmz")])
    error = float(np.abs(loads - coeff).max())
    if not error <= 1e-9:
        raise ValueError("Euler and TET4 loads disagree")
    applied = g.xyz[wall] - mesh.xyz[wall]
    estimate = np.asarray(fields["Disp"]).reshape(-1, 3)[fixed]
    forces = {"CL": s["cl"], "CD": s["cd"], "CMy": s["cmy"]}
    info = metrics(previous, applied, estimate, forces)
    row = dict(
        cl=s["cl"],
        cd=s["cd"],
        cmy=s["cmy"],
        inner=s["iteration"],
        gapMm=info.pop("interfaceMm"),
        **info,
        forceError=error,
        maxDispMm=solid.stats["maxDispMm"],
        maxMisesMPa=solid.stats["maxMisesMPa"],
        minJ=solid.stats["minJ"],
        gridSHA256=solution.inputs["gridSHA256"],
    )
    stats = solid.stats
    if solid.inputs["support"] == "inertia":
        if stats["fixedNodes"] or max(stats["frameShiftM"], stats["frameTwistRad"]) > 1e-8:
            raise ValueError("Unbalanced free-body reference frame")
        row.update(
            {
                key: stats[key]
                for key in (
                    "inertialMassKg",
                    "coreMassKg",
                    "payloadKg",
                    "cgX",
                    "cgY",
                    "cgZ",
                    "accelX",
                    "accelY",
                    "accelZ",
                    "alphaX",
                    "alphaY",
                    "alphaZ",
                    "frameShiftM",
                    "frameTwistRad",
                    "balanceN",
                    "balanceNm",
                )
            }
        )
    if solid.inputs["skinThicknessMm"]:
        row.update(skinMisesMPa=stats["skinMisesMPa"], skinMassKg=stats["skinMassKg"])
    return applied + relaxation * (estimate - applied), row, {"fluid": forces}


def _step(base, grid, tetra, young_gpa, flow, structure):
    solution = euler.solve(grid, **flow)
    p = solution.pressure()
    body = Surface.load(
        base.stl, area_m2=base.area, expected=sha256(base.stl).hexdigest(), pressure=p, tetra=tetra
    )
    settings = {
        "mode": "coupled",
        "pressureGrid": "tet4",
        "pressurePa": p["dynamicPa"],
        "angle": p["angle"],
        "sideslip": p["sideslip"],
        "steps": 1,
        "law": "neo",
        "youngGpa": young_gpa,
        **structure,
    }
    solid = solve(body, settings, budget=384)
    return solution, solid


def run(
    grid,
    tetra,
    *,
    output=None,
    young_gpa=70,
    relaxation=1,
    updates=10,
    progress=None,
    structure=None,
    **flow,
):
    """Return a coupling audit, retaining final fields only if all gates hold."""
    if (
        type(young_gpa) not in (int, float)
        or type(relaxation) not in (int, float)
        or not math.isfinite(young_gpa)
        or not 0.001 <= young_gpa <= 1000
        or not 0 < relaxation <= 1
        or type(updates) is not int
        or not 1 <= updates <= 10
    ):
        raise ValueError("Invalid material, relaxation or outer iteration limit")
    structure = elastic_options(structure)
    base = euler.Grid.read(grid)
    mesh = Mesh(base.xyz, base.cells, base.faces, base.far)
    g = replace(base, reference_xyz=base.xyz)
    quality = {"minFluidJ": 1.0, "maxFluidJ": 1.0, "harmonicResidual": 0.0}
    previous = None
    rows = []
    dest = Path(output) if output is not None else None
    if dest:
        dest.mkdir(parents=True, exist_ok=False)
    for i in range(updates + 1):
        sol, solid = _step(base, g, tetra, young_gpa, flow, structure)
        motion, info, previous = _audit(mesh, sol, solid, previous, relaxation)
        row = {"iteration": i, **info, **quality}
        rows.append(row)
        if progress:
            progress(row)
        if i == 0:
            inputs = sol.inputs
        audit = {
            "inputs": inputs,
            "limits": LIMITS,
            "youngGpa": young_gpa,
            "poisson": solid.inputs["poisson"],
            "support": solid.inputs["support"],
            **(
                {k: solid.inputs[k] for k in ("mountPct", "clampPct")}
                if solid.inputs["support"] == "clamp"
                else {}
            ),
            "structure": {k: solid.inputs[k] for k in ELASTIC_OPTIONS},
            "relaxation": relaxation,
            "settled": row["settled"],
            "steps": rows,
        }
        if dest:
            su2.dump(dest / "coupling.json", audit)
            with (dest / "coupling.csv").open("w", newline="", encoding="utf-8") as f:
                w = csv.DictWriter(f, fieldnames=list(row), lineterminator="\n")
                w.writeheader()
                w.writerows(rows)
        if row["settled"] or i == updates:
            if dest and row["settled"]:
                out = dest / "final"
                sol.write(out, tetra=tetra, young_gpa=young_gpa, structure=structure)
                su2.dump(out / "settings.json", solid.inputs)
                su2.dump(out / "stats.json", solid.stats)
                if "SkinMises" in solid.fields:
                    (out / "skin.vtk").write_bytes(solid.vtk("skin"))
                (out / "solid.vtk").write_bytes(solid.vtk("solid"))
                # Preserve exact float64 CFD coordinates alongside float32 VTK.
                np.save(out / "xyz.npy", g.xyz, allow_pickle=False)
            return audit
        del sol, solid
        x, quality = mesh.extend(motion)
        raw = bytearray(base.data)
        np.frombuffer(raw, "<f8", count=x.size, offset=euler.HEADER.size)[:] = x.ravel()
        g = replace(g, xyz=x, data=bytes(raw))
    raise RuntimeError("Missing coupling result")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("grid", type=Path)
    parser.add_argument("tetra", type=Path)
    parser.add_argument("output", type=Path, help="New directory for traces and converged fields")
    parser.add_argument("--mach", type=float, default=0.35)
    parser.add_argument("--angle", type=float, default=5)
    parser.add_argument("--sideslip", type=float, default=0)
    parser.add_argument("--static-pa", type=float, default=101325)
    parser.add_argument("--method", choices=euler.METHODS, default="mirror")
    parser.add_argument("--young-gpa", type=float, default=70)
    parser.add_argument("--relaxation", type=float, default=1)
    parser.add_argument("--updates", type=int, default=10)
    parser.add_argument(
        "--set",
        action="append",
        default=[],
        metavar="FIELD=VALUE",
        help="Mechanical inputs include " + ", ".join(ELASTIC_OPTIONS),
    )
    a = parser.parse_args()
    from ..engineering.__main__ import override

    patch = {k: DEFAULTS[k] for k in ELASTIC_OPTIONS}
    edits = vars(a).pop("set")
    try:
        override(edits, patch, {k: CHOICES[k] for k in ELASTIC_OPTIONS if k in CHOICES})
        a.structure = elastic_options(
            {x.split("=", 1)[0]: patch[x.split("=", 1)[0]] for x in edits}
        )
    except (ValueError, TypeError) as exc:
        parser.error(str(exc))
    result = run(
        **vars(a), progress=lambda row: print(json.dumps(row, allow_nan=False), flush=True)
    )
    if not result["settled"]:
        raise SystemExit("Unsettled outer loop. Review the coupling trace.")


if __name__ == "__main__":
    main()
