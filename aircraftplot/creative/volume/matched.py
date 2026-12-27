"""Find lift equal to weight on a fully coupled 3D Euler and TET4 model.

At each incidence, start at the same undeformed shape. Relax the full
pressure and displacement fields to equilibrium. Only those converged
results may enter the outer incidence search. No thrust or pitching-moment
balance is imposed. The inviscid pressure drag is not a range estimate.
"""

import argparse
import csv
import json
import math
from hashlib import sha256
from pathlib import Path

from . import Surface, equilibrium, euler, su2
from .incidence import resultant, seeded
from .settings import CHOICES, DEFAULTS, ELASTIC_OPTIONS, elastic_options

GRAVITY = 9.80665
SCHEMA = "aero-matched-equilibrium/1"


def _positive(x):
    return type(x) in (int, float) and math.isfinite(x) and x > 0


def inputs(*, lower, upper, area, dynamic_pa, mass_kg, tolerance, trials):
    if not (
        all(_positive(v) for v in (area, dynamic_pa, mass_kg))
        and mass_kg <= 1e7
        and all(type(v) in (int, float) for v in (lower, upper, tolerance))
        and -15 <= lower < upper <= 15
        and 1e-5 <= tolerance <= 0.05
        and type(trials) is int
        and 2 <= trials <= 16
    ):
        raise ValueError(
            "Check incidence interval, reference area, dynamic pressure, mass and tolerance"
        )
    scale = area * dynamic_pa
    if not _positive(scale):
        raise ValueError("Invalid reference force")
    weight = mass_kg * GRAVITY
    if not _positive(weight / scale):
        raise ValueError("Invalid lift target")
    return {
        "lower": lower,
        "upper": upper,
        "areaM2": area,
        "dynamicPa": dynamic_pa,
        "massKg": mass_kg,
        "weightN": weight,
        "targetCL": weight / scale,
        "relativeTolerance": tolerance,
        "maxTrials": trials,
    }


def record(case, audit, index, angle):
    """Validate both convergence levels and the physical mass budget."""
    if not (
        audit["settled"]
        and audit.get("temperature") == case.get("temperature")
        and audit["inputs"]["angle"] == angle
        and audit["inputs"]["gridSHA256"] == case["gridSHA256"]
        and audit["inputs"]["staticPa"] == case["flow"]["static_pa"]
        and all(audit["inputs"][k] == case["flow"][k] for k in ("sideslip", "mach", "method"))
        and case["structure"].items() <= audit["structure"].items()
        and audit["support"] == "inertia"
        and len(audit["steps"]) >= 2
        and audit["steps"][-1]["settled"]
    ):
        raise ValueError("A converged two-way free-body solution is required")
    rows = audit["steps"]
    for i, s in enumerate(rows):
        if not (
            s["iteration"] == i
            and s["forceError"] <= 1e-9
            and s["minJ"] > 0
            and s["minFluidJ"] > 0
            and math.isclose(s["inertialMassKg"], case["massKg"], rel_tol=1e-8)
            and math.isclose(
                s["inertialMassKg"],
                s["coreMassKg"] + s["payloadKg"] + s.get("skinMassKg", 0),
                rel_tol=1e-8,
            )
            and all(math.isfinite(v) for v in s.values() if isinstance(v, float))
        ):
            raise ValueError("Invalid trial load transfer, moving mesh or inertial mass")
    first, final = rows[0], rows[-1]
    scale = case["dynamicPa"] * case["areaM2"]
    weight = case["weightN"]
    lift = final["cl"] * scale
    origin = case["originM"]
    loads = resultant(
        scale,
        case["lengthM"],
        angle,
        case["flow"]["sideslip"],
        final["cl"],
        final["cd"],
        final["cmy"],
        final["inertialMassKg"],
        final["accelX"],
        final["accelY"],
        final["accelZ"],
        final["cgX"] - origin[0],
        final["cgZ"] - origin[2],
    )
    if not loads[5] <= 2e-9:
        raise ValueError("Inertia relief and wind-axis force coefficients differ")
    return {
        "index": index,
        "angle": angle,
        "initialCL": first["cl"],
        "initialLiftN": first["cl"] * scale,
        "cl": final["cl"],
        "cd": final["cd"],
        "cmy": final["cmy"],
        "liftN": lift,
        "pressureDragN": loads[1],
        "sideN": loads[2],
        "pitchCgNm": loads[3],
        "cgShiftM": loads[4],
        "transmissionError": loads[5],
        "deltaN": lift - weight,
        "relative": (lift - weight) / weight,
        "updates": len(rows) - 1,
        "flowSteps": sum(int(r["inner"]) for r in rows),
        **{
            key: final[key]
            for key in (
                "cgX",
                "cgY",
                "cgZ",
                "alphaY",
                "maxDispMm",
                "maxMisesMPa",
                "gapMm",
                "relativeL2",
                "minFluidJ",
                "minJ",
                "forceError",
                "balanceN",
                "balanceNm",
                "inertialMassKg",
                "coreMassKg",
                "payloadKg",
            )
        },
        "skinMassKg": final.get("skinMassKg", 0),
        "skinMisesMPa": final.get("skinMisesMPa"),
    }


def describe(case, points):
    state, angle = seeded(
        case["lower"],
        case["upper"],
        case["relativeTolerance"],
        case["maxTrials"],
        [[p["angle"], p["relative"]] for p in points],
        case.get("initialAngle"),
    )
    return {
        "schema": SCHEMA,
        "target": case,
        "state": state,
        "selected": len(points) - 1 if state == "matched" else None,
        "next": angle if state == "sample" else None,
        "points": points.copy(),
    }


def save(dest, report):
    tmp = dest / "balance.tmp"
    su2.dump(tmp, report)
    tmp.replace(dest / "balance.json")
    if report["points"]:
        with (dest / "balance.csv").open("w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(report["points"][0]), lineterminator="\n")
            w.writeheader()
            w.writerows(report["points"])


def run(
    grid,
    tetra,
    *,
    mass_kg,
    lower=0,
    upper=10,
    tolerance=0.002,
    trials=10,
    output=None,
    structure=None,
    young_gpa=70,
    relaxation=1,
    updates=10,
    mach=0.35,
    static_pa=101325,
    sideslip=0,
    method="mirror",
    thermal=None,
    initial=None,
    progress=None,
):
    """Run the nested search. Output paths are created exclusively."""
    if not (
        _positive(mach)
        and _positive(static_pa)
        and 0.2 <= mach <= 0.95
        and 1000 <= static_pa <= 130000
        and type(sideslip) in (int, float)
        and -10 <= sideslip <= 10
        and method in euler.METHODS
    ):
        raise ValueError("Check Euler freestream conditions")
    if not (
        _positive(young_gpa)
        and 0.001 <= young_gpa <= 1000
        and _positive(relaxation)
        and relaxation <= 1
        and type(updates) is int
        and 1 <= updates <= 10
    ):
        raise ValueError("Invalid material, relaxation or outer iteration limit")
    mesh = euler.Grid.read(grid)
    case = inputs(
        lower=lower,
        upper=upper,
        area=mesh.area,
        dynamic_pa=su2.dynamic_pressure(static_pa, mach),
        mass_kg=mass_kg,
        tolerance=tolerance,
        trials=trials,
    )
    if initial is not None:
        if type(initial) not in (int, float) or not lower < initial < upper:
            raise ValueError("Start strictly inside the incidence interval")
        case["initialAngle"] = initial
    patch = elastic_options(structure)
    if patch.get("support", "inertia") != "inertia" or patch.get("inertiaKg", mass_kg) != mass_kg:
        raise ValueError("Match the full inertia-relief mass, including skin and payload")
    mechanics = elastic_options({**patch, "support": "inertia", "inertiaKg": mass_kg})
    flow = {
        "mach": mach,
        "static_pa": static_pa,
        "method": method,
        "sideslip": sideslip,
    }
    # Freeze the two inputs before the first trial, including for path inputs.
    # This also rejects a mismatched solid before the first expensive CFD solve.
    if not isinstance(tetra, bytes):
        with Path(tetra).open("rb") as stream:
            tetra = stream.read(10 * 1024**2 + 1)
    solid_hash = sha256(tetra).hexdigest()
    Surface.load(
        mesh.stl,
        area_m2=mesh.area,
        expected=sha256(mesh.stl).hexdigest(),
        tetra=tetra,
        expected_tetra=solid_hash,
    )
    if thermal is not None:
        if not isinstance(thermal, equilibrium.ThermalLoad):
            raise ValueError("Expected a ThermalLoad")
        thermal = thermal.freeze(tetra)
        case["temperature"] = thermal.describe()
    case.update(
        flow=flow,
        structure=mechanics,
        youngGpa=young_gpa,
        relaxation=relaxation,
        updates=updates,
        lengthM=float(mesh.length),
        originM=list(map(float, mesh.origin)),
        gridSHA256=sha256(mesh.data).hexdigest(),
        tetraSHA256=solid_hash,
    )
    dest = Path(output) if output is not None else None
    if dest:
        dest.mkdir(parents=True)
    rows = []
    report = describe(case, rows)
    if dest:
        save(dest, report)
    while report["state"] == "sample":
        i, alpha = len(rows), report["next"]
        folder = dest / f"trial-{i:02}" if dest else None
        try:
            audit = equilibrium.run(
                mesh.data,
                tetra,
                output=folder,
                young_gpa=young_gpa,
                relaxation=relaxation,
                updates=updates,
                structure=mechanics,
                thermal=thermal,
                angle=alpha,
                **flow,
            )
            point = record(case, audit, i, alpha)
        except (ValueError, RuntimeError) as exc:
            report.update(state="failed", failedAngle=alpha, next=None, reason=str(exc))
            if dest:
                save(dest, report)
            raise
        rows.append(point)
        report = describe(case, rows)
        if dest:
            save(dest, report)
        if progress:
            progress(point)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("grid", type=Path)
    parser.add_argument("tetra", type=Path)
    parser.add_argument("output", type=Path, help="New directory for the search and trial fields")
    parser.add_argument(
        "--mass-kg",
        type=float,
        required=True,
        help="Gross mass for both weight and inertia relief",
    )
    parser.add_argument("--lower", type=float, default=0, help="Lower incidence in degrees")
    parser.add_argument("--upper", type=float, default=10, help="Upper incidence in degrees")
    parser.add_argument(
        "--tolerance", type=float, default=0.002, help="Maximum relative lift error"
    )
    parser.add_argument("--trials", type=int, default=10)
    parser.add_argument("--mach", type=float, default=0.35)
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
        report = run(
            **vars(a),
            progress=lambda row: print(json.dumps(row, allow_nan=False), flush=True),
        )
    except (ValueError, TypeError, OSError, RuntimeError) as exc:
        parser.error(str(exc))
    if report["state"] != "matched":
        raise SystemExit("No matched point (" + report["state"] + "). Review balance.json.")


if __name__ == "__main__":
    main()
