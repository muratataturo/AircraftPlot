"""Steady, partitioned RANS / finite-strain TET4 coupling on matching wall nodes.

Hold the material reference fixed. Rebuild the boundary layer on the new CFD
surface after each accepted displacement update. The moment check uses current
arms, not the undeformed coordinates used to store the reference solid.
"""

import csv
import math
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory

import numpy as np

from .. import SCHEMA, Surface, solve, su2
from ..aeroelastic import LIMITS as BASE_LIMITS
from ..aeroelastic import Mesh, metrics
from ..rans.solution import FULL_COMPONENTS, as_dict
from ..settings import THERMAL_OPTIONS, elastic_options, settings
from ..surface import MODEL_SCHEMA
from . import case as flow
from . import fields, wall

EXTRA = ("CMx", "CMz", "CSF")
LIMITS = {**BASE_LIMITS, **{"delta" + k: 1e-5 for k in EXTRA}}


def mechanics(job, young_gpa, structure=None):
    c = job.conditions
    thermal = {}
    if isinstance(structure, dict):
        structure = structure.copy()
        thermal = {k: structure.pop(k) for k in THERMAL_OPTIONS if k in structure}
        if thermal.get("thermalLoad", "off") == "off" and set(thermal) - {"thermalLoad"}:
            raise ValueError("Enable thermalLoad=station or uniform for heating inputs")
    inputs = {
        "mode": "coupled",
        "pressureGrid": "tet4",
        "angle": c.angle,
        "sideslip": c.sideslip,
        "pressurePa": c.scales["dynamicPa"],
        "wallLoad": "total",
        "steps": 1,
        "tolerance": 1e-8,
        "law": "neo",
        "youngGpa": young_gpa,
        **elastic_options(structure),
        **thermal,
    }
    checked = settings(inputs)
    if checked["tolerance"] > 1e-7:
        raise ValueError("Use a nonlinear tolerance at most 1e-7 for the interface check")
    return checked if thermal else inputs


def structural(case, loads, options):
    j = case.job
    body = Surface.load(
        j.grid.stl,
        area_m2=j.grid.area,
        expected=loads.audit["stlSHA256"],
        pressure=loads.profile,
        tetra=j.tetra,
        expected_tetra=loads.audit["tetraSHA256"],
    )
    solid = solve(body, options, budget=384)
    s = solid.stats
    if s["solidState"] != "converged" or not s["minJ"] > 0 or not s["relative"] <= 1e-7:
        raise ValueError("Nonlinear TET4 solve did not converge on the reference body")
    if options.get("support") == "inertia" and (
        s["fixedNodes"] or max(s["frameShiftM"], s["frameTwistRad"]) > 1e-8
    ):
        raise ValueError("The inertially balanced frame did not settle")
    return solid, {
        "schema": MODEL_SCHEMA,
        "geometry": body.metadata(),
        "tetraSha256": loads.audit["tetraSHA256"],
        "pressure": loads.profile,
        "volume": {"schema": SCHEMA, "settings": options},
    }


def interface(solid, case, loads, previous, relaxation):
    j, g, m = case.job, case.grid, case.mesh
    f, s = solid.fields, solid.stats
    mapping = np.full(len(g.xyz), -1, int)
    skin_ids = np.asarray(f["Boundary"]).reshape(-1, 3)
    mapping[g.faces] = skin_ids
    ids = mapping[m.wall]
    ref = j.grid.xyz[m.wall].astype("f").astype(float)
    if (
        not np.array_equal(mapping[g.faces], skin_ids)
        or len(np.unique(ids)) != len(m.wall)
        or ids.min() < 0
        or not np.array_equal(np.asarray(f["Points"]).reshape(-1, 3)[ids], ref)
    ):
        raise ValueError("Mismatched structural wall topology")
    current = g.xyz[m.wall]
    applied = current - ref
    estimate = np.asarray(f["Disp"]).reshape(-1, 3)[ids]
    force = np.asarray(f["Load"]).reshape(-1, 3)[ids]
    audit = loads.audit
    raw = force / loads.profile["dynamicPa"]
    actual = wall.coefficients(g, j.conditions, current, raw)
    expected = np.array([audit["transmittedFull"][k] for k in FULL_COMPONENTS])
    error = float(np.abs(actual - expected).max())
    if not error <= 1e-9:
        raise ValueError("The structural load does not conserve current forces and moments")
    audit["structuralFull"] = as_dict(actual)
    audit["transferCoefficientError"] = error
    coeff = audit["full"]
    info = metrics(previous, applied, estimate, coeff)
    for key in EXTRA:
        info["delta" + key] = None if previous is None else abs(previous["fluid"][key] - coeff[key])
    info["settled"] = previous is not None and all(info[k] <= v for k, v in LIMITS.items())
    row = {
        "iterations": audit["iterations"],
        "logRho": audit["logRho"],
        "logNu": audit["logNu"],
        **coeff,
        "transferError": error,
        "relative": s["relative"],
        "minJ": s["minJ"],
        "maxDispMm": s["maxDispMm"],
        "maxMisesMPa": s["maxMisesMPa"],
        **info,
        "appliedMm": float(np.linalg.norm(applied, axis=1).max() * 1000),
        "currentGridSHA256": audit["currentGridSHA256"],
    }
    return applied + relaxation * (estimate - applied), row, {"fluid": coeff}


def write(folder, case, loads, solid, record, *, full_field=False):
    """Expose an exchange directory only after all volume checks have passed."""
    folder = Path(folder)
    if folder.exists():
        raise FileExistsError(folder)
    with TemporaryDirectory(dir=folder.parent) as tmp:
        out = Path(tmp) / "result"
        out.mkdir()
        (out / "loads.tet").write_bytes(case.job.tetra)
        (out / "loads.stl").write_bytes(case.job.grid.stl)
        su2.dump(out / "loads.json", record)
        su2.dump(out / "audit.json", loads.audit)
        su2.dump(out / "stats.json", solid.stats)
        (out / "solid.vtk").write_bytes(solid.vtk("solid"))
        (out / "skin.vtk").write_bytes(solid.vtk("skin"))
        for i in range(1, len(loads.audit["stages"]) + 1):
            for name in ("history.csv", "wing.cfg"):
                copyfile(
                    loads.result.parent / f"stage-{i:02d}" / name, out / f"stage-{i:02d}-{name}"
                )
        fields.convert(case, loads, out, record, display=not full_field)
        out.rename(folder)


def run(
    job,
    destination,
    *,
    updates=0,
    relaxation=1.0,
    young_gpa=70,
    structure=None,
    reuse=(),
    resume=None,
    full_field=False,
    **solver,
):
    if (
        type(updates) is not int
        or not 0 <= updates <= 20
        or len(reuse) > updates + 1
        or not math.isfinite(relaxation)
        or not 0 < relaxation <= 1
        or (resume and len(reuse) == updates + 1)
    ):
        raise ValueError("Check update count, relaxation and reused stages")
    inputs = mechanics(job, young_gpa, structure)
    dest = Path(destination)
    dest.mkdir(exist_ok=False, parents=True)
    base = flow.reference(job)
    mesh = Mesh(base.xyz, base.cells, base.faces, base.far)
    quality = {"minFluidJ": 1.0, "maxFluidJ": 1.0, "harmonicResidual": 0.0}
    g = base
    rows = []
    previous = None
    for step in range(updates + 1):
        case = flow.Case.create(job, g)
        if step < len(reuse):
            path, chain = flow.replay(case, reuse[step])
        else:
            path, chain = flow.run(
                case,
                dest / f"step-{step:02d}",
                **solver,
                allow_previous=resume if step == len(reuse) else None,
            )
        loads = wall.inspect(case, path, chain, displaced=step > 0)
        solid, record = structural(case, loads, inputs)
        motion, metrics_row, previous = interface(solid, case, loads, previous, relaxation)
        row = {"step": step, **metrics_row, **quality}
        rows.append(row)
        print(
            f"Step {step}, CL {row['CL']:.7g}, CD {row['CD']:.7g}, "
            f"displacement {row['maxDispMm']:.6g} mm, gap {row['interfaceMm']:.6g} mm",
            flush=True,
        )
        summary = {
            "schema": "aero-static-sa/1",
            "coupled": bool(updates),
            "job": job.metadata,
            "settings": inputs,
            "limits": LIMITS,
            "relaxation": relaxation,
            "settled": row["settled"] if updates else None,
            "steps": rows,
        }
        su2.dump(dest / "coupling.json", summary)
        su2.dump(dest / f"audit-{step:02d}.json", loads.audit)
        with (dest / "coupling.csv").open("w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=list(row), lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
        if not updates or row["settled"]:
            if step + 1 < len(reuse) or (resume and step < len(reuse)):
                raise ValueError("More restart steps were provided than needed")
            write(dest / "result", case, loads, solid, record, full_field=full_field)
            return summary
        if step < updates:
            del loads, solid, record, case
            xyz, quality = mesh.extend(motion)
            g = flow.moved(base, xyz)
    raise ValueError("Outer loop did not converge. Retained the diagnostic steps without a result")
