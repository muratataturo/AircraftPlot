"""Check one SU2 SA result, reconstruct pressure and tangential wall loads."""

import csv
import math
from hashlib import sha256
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from . import grid
from .vtu import fields

COMPONENTS = ("CFx", "CFy", "CFz", "CMx", "CMy", "CMz", "CD", "CL")


FULL_COMPONENTS = COMPONENTS + ("CSF",)


def parse(path):
    """Limit the parser to output produced by the supported case generator."""
    lines = path.read_text(encoding="ascii").splitlines()
    p = dict([x.strip() for x in line.split("=", 1)] for line in lines if "=" in line)
    args = {
        "mach": float(p["MACH_NUMBER"]),
        "angle": float(p["AOA"]),
        "temperature": float(p["FREESTREAM_TEMPERATURE"]),
        "reynolds": float(p["REYNOLDS_NUMBER"]),
        "iterations": int(p["ITER"]),
        "restart": p["RESTART_SOL"] == "YES",
        "cfl": float(p["CFL_NUMBER"]),
        "linear_steps": int(p["LINEAR_SOLVER_ITER"]),
    }
    if "MARKER_SYM" not in p:
        args.update(full=True, sideslip=float(p["SIDESLIP_ANGLE"]))
    expect = grid.configuration(**args)
    if (
        len(lines) != len(p)
        or dict([x.strip() for x in line.split("=", 1)] for line in expect.splitlines()) != p
    ):
        raise ValueError("Use the generated RANS configuration")
    return args


def options(directory):
    args = parse(directory / "wing.cfg")
    mesh = sha256((directory / "fluid.su2").read_bytes()).hexdigest()
    if mesh not in grid.MESHES.values():
        raise ValueError("The solver mesh differs from the DPW5 L1 input")
    args["level"] = next(k for k, v in grid.MESHES.items() if mesh == v)
    if args["level"].startswith("full-") != args.get("full", False):
        raise ValueError("The boundary conditions and the computational domain differ")
    return args


def status(path, *, full=None):
    """Keep a residual check separate from stability of the last 100 coefficients."""
    config = Path(path).with_name("wing.cfg")
    if full is None:
        full = config.is_file() and parse(config).get("full", False)
    names = FULL_COMPONENTS if full else COMPONENTS
    with Path(path).open(encoding="utf-8-sig", newline="") as f:
        rows = csv.reader(f, skipinitialspace=True)
        keys = [k.strip().strip('"') for k in next(rows, [])]
        if not {"Inner_Iter", "rms[Rho]", "rms[nu]", *names} <= set(keys):
            raise ValueError("Missing SU2 history columns")
        values = np.array([list(map(float, row)) for row in rows if row])
    if not len(values) or not np.isfinite(values).all() or values.shape[1] != len(keys):
        raise ValueError("Empty or invalid history")
    if not np.array_equal(values[:, keys.index("Inner_Iter")], np.arange(len(values))):
        raise ValueError("Expected one continuous steady history")
    last = dict(zip(keys, values[-1].tolist(), strict=True))
    limits = {"CD": 1e-5, "CL": 1e-4, "CMy": 1e-4}
    if full:
        limits.update(CSF=1e-5, CFy=1e-5, CMx=1e-4, CMz=1e-4)
    spread = {k: float(np.ptp(values[-100:, keys.index(k)])) for k in limits}
    settled = (
        len(values) >= 100
        and last["CD"] > 0
        and max(last["rms[Rho]"], last["rms[nu]"]) <= -7
        and all(spread[k] <= limit for k, limit in limits.items())
    )
    return {
        "iterations": len(values),
        "logRho": last["rms[Rho]"],
        "logNu": last["rms[nu]"],
        "range100": spread,
        "limits100": limits,
        "settled": settled,
        ("full" if full else "half"): {k: last[k] for k in names},
    }


def dual(x, quad):
    """Integrate each bilinear face using the SU2 median dual at its corners."""
    p = x[quad]
    areas = (
        np.cross(np.roll(p, -1, axis=1) - np.roll(p, 1, axis=1), p.mean(1, keepdims=True) - p) / 4
    )
    out = np.zeros_like(x, dtype=float)
    for i in range(4):
        np.add.at(out, quad[:, i], areas[:, i])
    return out


def components(
    x, force, angle, area=grid.AREA, sideslip=None, *, origin=grid.ORIGIN, length=grid.CHORD
):
    """force in N/Pa. Moments about the aerodynamic pole, scaled by the mean chord."""
    f = force.sum(0) / area
    m = np.cross(x - origin, force).sum(0) / (area * length)
    a = math.radians(angle)
    cd = f[0] * math.cos(a) + f[2] * math.sin(a)
    cl = f[2] * math.cos(a) - f[0] * math.sin(a)
    if sideslip is not None:
        b = math.radians(sideslip)
        drag = cd * math.cos(b) + f[1] * math.sin(b)
        side = f[1] * math.cos(b) - cd * math.sin(b)
        return np.r_[f, m, drag, cl, side]
    return np.r_[f, m, cd, cl]


def reported(directory, names=COMPONENTS):
    lines = (directory / "forces_breakdown.dat").read_text(encoding="utf-8").splitlines()
    values = []
    for name in names:
        line = next((s for s in lines if s.startswith("Total " + name + ":")), "")
        parts = line.split("|")
        if len(parts) != 4 or "Pressure" not in parts[1] or "Friction" not in parts[2]:
            raise ValueError("Expected a wall-force breakdown from SU2")
        values.append([float(p.rsplit(":", 1)[1]) for p in parts[:3]])
    return np.asarray(values).T


def as_dict(a):
    names = FULL_COMPONENTS if len(a) == len(FULL_COMPONENTS) else COMPONENTS
    return dict(zip(names, map(float, a), strict=True))


def stats(x):
    q = np.percentile(x, [0, 50, 95, 100])
    return dict(zip(("min", "median", "p95", "max"), map(float, q), strict=True))


def wall(g, directory, mach, angle, audit, sideslip=None, *, normal_stress=False):
    """Use float64 CSV total energy for Cp and the VTU skin-friction vector.

    The force normal is the outward normal of the fluid. Viscous normal stress
    is absent from the skin-friction field. On request, reconstruct that term
    from the full-span velocity gradients in the double-precision restart.
    """
    ids, q = np.unique(g.body, return_inverse=True)
    q = q.reshape(-1, 4)
    x = g.xyz[ids]
    n = -dual(x, q)
    if (x * n).sum() >= 0 or np.any(np.linalg.norm(n, axis=1) <= 0):
        raise ValueError("Incorrect wall normal orientation")
    with (directory / "surface.csv").open(encoding="utf-8-sig") as f:
        cols = [k.strip() for k in next(csv.reader(f, skipinitialspace=True))]
        data = np.loadtxt(f, delimiter=",", ndmin=2)
    if (
        cols[:9]
        != ["PointID", "x", "y", "z", "Density", "Momentum_x", "Momentum_y", "Momentum_z", "Energy"]
        or data.shape != (len(x), len(cols))
        or not np.isfinite(data).all()
        or np.any(data[:, 4] <= 0)
        or np.any(data[:, 5:8] != 0)
    ):
        raise ValueError("Expected a stationary, no-slip, ideal-gas solution")
    err, index = cKDTree(data[:, 1:4]).query(x)
    if err.max() > 1e-10 or len(np.unique(index)) != len(x):
        raise ValueError("The wall and grid coordinates differ")
    # Velocity and density at infinity are both 1 in the saved solution.
    cp = 0.8 * data[index, 8] - 2 / (1.4 * mach**2)
    a = fields(directory / "surface.vtu", 9)

    def canonical(faces):
        v = np.sort(faces, axis=1)
        return v[np.lexsort(v.T)]

    if (
        not np.array_equal(a["Points"], data[:, 1:4].astype("f"))
        or not np.allclose(cp, a["Pressure_Coefficient"][index], atol=2e-6, rtol=1e-6)
        or not np.array_equal(
            canonical(index[q]),
            canonical(a["connectivity"].reshape(-1, 4)),
        )
    ):
        raise ValueError("The VTU wall and CSV are inconsistent")
    cf, yplus = (
        a["Skin_Friction_Coefficient"][index].astype(float),
        a["Y_Plus"][index].astype(float),
    )
    norm = np.linalg.norm(n, axis=1)
    if (
        cf.shape != x.shape
        or yplus.shape != (len(x),)
        or not np.isfinite(cf).all()
        or not np.isfinite(yplus).all()
        or yplus.min() < 0
        or np.max(np.abs((n * cf).sum(1) / norm)) > 2e-7
    ):
        raise ValueError("Expected tangential skin friction and nonnegative y+")
    p, t = cp[:, None] * n, cf * norm[:, None]
    if g.full != (sideslip is not None):
        raise ValueError("A sideslip angle must be specified only for a full-span grid")
    names = FULL_COMPONENTS if g.full else COMPONENTS
    domain = "full" if g.full else "half"
    area = grid.AREA if g.full else grid.AREA / 2
    total, pressure, viscous = reported(directory, names)
    reference = np.array([audit[domain][k] for k in names])
    pd = components(x, p, angle, area, sideslip)
    td = components(x, t, angle, area, sideslip)
    if (
        not np.allclose(total, reference, atol=5.1e-7, rtol=0)
        or not np.allclose(pressure, pd, atol=5.1e-7, rtol=0)
        or not np.allclose(viscous, td, atol=5e-5, rtol=0)
    ):
        raise ValueError("Mismatch between the wall integral and SU2 forces or moments")
    axial = np.zeros_like(t)
    nd = np.zeros_like(td)
    if normal_stress:
        from . import stress

        if not g.full:
            raise ValueError("Viscous normal stress requires a full-span restart")
        state = stress.restart(directory / "restart.dat", g.xyz)
        if not np.allclose(state[ids, 3:9], data[index, 4:10], rtol=1e-12, atol=1e-12):
            raise ValueError("Restart and wall fields differ")
        axial, err = stress.recover(
            g.xyz, g.hexes, ids, state, -n, a["Laminar_Viscosity"][index].astype(float), cf
        )
        nd = components(x, axial, angle, area, sideslip)
        if not (
            np.allclose(viscous, td + nd, rtol=0, atol=5.1e-7)
            and np.allclose(reference, pd + td + nd, rtol=0, atol=2e-8)
        ):
            raise ValueError("Viscous surface loads disagree with SU2")
        audit.update(normalViscousFull=as_dict(nd), maxCfError=err)
    for label, value in (
        ("pressure", pd),
        ("viscous", viscous),
        ("shear", td),
        ("transmittedMinusSolver", pd + td + nd - reference),
    ):
        audit[label + domain.capitalize()] = as_dict(value)
    if g.full:
        # Each centreline contribution is counted exactly once over the two sides.
        # Use the full reference area so the two per-side results can be added.
        weights = (1.0 + np.sign(x[:, 1:2])) / 2
        audit["sideLoads"] = {
            name: as_dict(components(x, w * (p + t + axial), angle, area, sideslip))
            for name, w in (("positiveY", weights), ("negativeY", 1 - weights))
        }
    audit.update(
        yPlus=stats(yplus),
        cfMagnitude=stats(np.linalg.norm(cf, axis=1)),
        skinFrictionAreaM2=float(norm.sum()),
    )
    surface = x, q, p, t, np.column_stack((cp, np.linalg.norm(cf, axis=1), yplus))
    return (*surface, axial) if normal_stress else surface
