"""Scale the fin85p pressure to 500 Pa and vary only the bonded skin thickness."""

import argparse
import json
import math
from hashlib import sha256
from pathlib import Path

from .verify_volume import ROOT, volume, write

CASE = ROOT / "examples/volume/vertical"
THICKNESS = (0, 0.5, 1, 1.5, 2, 3, 4)
PARAMS = {
    "pressurePa": 500,
    "youngGpa": 0.7,
    "poisson": 0.30,
    "skinYoungGpa": 70,
    "skinPoisson": 0.30,
    "skinDensity": 2700,
    "law": "neo",
    "pressureGrid": "tet4",
    "mode": "coupled",
    "steps": 1,
}


def run(thickness, folder=CASE):
    record = json.loads((folder / "fin85p.json").read_bytes())
    g = record["geometry"]
    surface = volume.Surface.load(
        folder / "loads.stl",
        area_m2=g["areaM2"],
        expected=g["sha256"],
        pressure=record["pressure"],
        tetra=folder / "loads.tet",
        expected_tetra=record["tetraSha256"],
    )
    result = volume.solve(surface, {**PARAMS, "skinThicknessMm": thickness}, budget=384)
    return record, result


def sample(thickness):
    record, result = run(thickness)
    stats = result.stats
    if (
        stats["minJ"] <= 0
        or stats["relative"] > result.inputs["tolerance"]
        or (thickness and stats["minSkinStretch"] <= 0)
    ):
        raise ValueError("Invalid displacement or membrane equilibrium")
    row = {"case": "fin85p", "skinThicknessMm": thickness, **PARAMS}
    for name in (
        "skinAreaM2",
        "skinVolumeM3",
        "skinMassKg",
        "maxDispMm",
        "maxMisesMPa",
        "misesP99MPa",
        "skinMisesMPa",
        "skinP99MPa",
        "skinEnergyJ",
        "strainEnergyJ",
        "minSkinStretch",
        "minJ",
        "balanceNm",
        "relative",
        "newton",
        "fx",
        "fy",
        "fz",
    ):
        row[name] = (
            stats.get(name, "")
            if thickness or name not in ("skinMisesMPa", "skinP99MPa", "minSkinStretch")
            else ""
        )
    row["coreEnergyJ"] = stats["strainEnergyJ"] - stats["skinEnergyJ"]
    row["pressureSHA256"] = sha256((CASE / "fin85p.json").read_bytes()).hexdigest()
    row["tetraSHA256"] = record["tetraSha256"]
    print(thickness, stats["skinMassKg"], stats["maxDispMm"], stats["relative"], flush=True)
    return row


def check_finite_strain(r):
    """Rebuild 3D Piola stresses in global axes, using Wright omega for plane stress."""
    import numpy as np
    from scipy.special import wrightomega

    f, s = r.fields, r.inputs
    if not f.get("SkinMises") or s["law"] != "neo":
        raise ValueError("Use a neo-Hookean core and a bonded skin")
    x = np.asarray(f["Points"]).reshape(-1, 3)
    u = np.asarray(f["Disp"]).reshape(-1, 3)
    internal = np.zeros_like(x)

    def material(e, nu):
        return 0.5 * e / (1 + nu), e * nu / ((1 + nu) * (1 - 2 * nu))

    def piola(F, g, lam):
        det = np.linalg.det(F)
        assert det.min() > 0
        p = g * F + (lam * np.log(det) - g)[:, None, None] * np.linalg.inv(F).transpose(0, 2, 1)
        sigma = p @ F.transpose(0, 2, 1) / det[:, None, None]
        return p, sigma

    def gradients(dx):
        inv = np.linalg.inv(dx).transpose(0, 2, 1)
        return np.concatenate((-inv.sum(1, keepdims=True), inv), axis=1)

    def contracted(sigma):
        return sigma[:, [0, 1, 2, 0, 1, 2], [0, 1, 2, 1, 2, 0]] / 1e6

    def diff(reference, result):
        exact = np.asarray(reference).ravel()
        return float(np.linalg.norm(np.asarray(result).ravel() - exact) / np.linalg.norm(exact))

    tet = np.asarray(f["Tets"]).reshape(-1, 4)
    edges = x[tet[:, 1:]] - x[tet[:, :1]]
    grad = gradients(edges)
    p, sigma = piola(
        np.eye(3) + u[tet].transpose(0, 2, 1) @ grad, *material(1e9 * s["youngGpa"], s["poisson"])
    )
    vol = np.linalg.det(edges) / 6
    np.add.at(internal, tet, vol[:, None, None] * (grad @ p.transpose(0, 2, 1)))
    errors = {"coreStressL2": diff(contracted(sigma), f["Stress"])}
    del edges, grad, p, sigma, tet

    tri = np.asarray(f["Boundary"]).reshape(-1, 3)

    def unit(v):
        return v / np.linalg.norm(v, axis=1, keepdims=True)

    edges = x[tri[:, 1:]] - x[tri[:, :1]]
    normal = np.cross(edges[:, 0], edges[:, 1])
    area = 0.5 * np.linalg.norm(normal, axis=1)
    basis = np.concatenate((edges, unit(normal)[:, None, :]), axis=1)
    basis_inv = np.linalg.inv(basis)
    current = edges + (u[tri[:, 1:]] - u[tri[:, :1]])
    changed = np.cross(current[:, 0], current[:, 1])
    jac = np.linalg.norm(changed, axis=1) / (2 * area)
    g, lam = material(1e9 * s["skinYoungGpa"], s["skinPoisson"])
    if lam > 0:
        c = 2 * g / lam
        stretch = np.sqrt(wrightomega(c + math.log(c) - 2 * np.log(jac)) / c)
    else:
        stretch = np.ones_like(jac)
    embedded = np.concatenate((current, (stretch[:, None] * unit(changed))[:, None, :]), axis=1)
    F = (basis_inv @ embedded).transpose(0, 2, 1)
    p, sigma = piola(F, g, lam)
    grad = basis_inv[:, :, :2].transpose(0, 2, 1)
    grad = np.concatenate((-grad.sum(1, keepdims=True), grad), axis=1)
    np.add.at(
        internal,
        tri,
        area[:, None, None] * (0.001 * s["skinThicknessMm"]) * (grad @ p.transpose(0, 2, 1)),
    )
    balance = np.asarray(f["Load"]) + np.asarray(f["Reaction"])
    errors.update(
        skinAreaL2=diff(area, f["SkinArea"]),
        skinStretchL2=diff(stretch, f["SkinStretch"]),
        skinStressL2=diff(contracted(sigma), f["SkinStress"]),
        equilibriumL2=diff(balance, internal),
        normalTractionPa=float(np.max(np.abs(sigma @ unit(changed)[:, :, None]))),
    )
    if not all(math.isfinite(z) for z in errors.values()) or any(
        z > (1e-2 if k == "normalTractionPa" else 2e-6 if k == "equilibriumL2" else 1e-8)
        for k, z in errors.items()
    ):
        raise ValueError(f"Membrane reconstruction mismatch {errors}")
    return errors


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("output", type=Path)
    p.add_argument(
        "--verify", action="store_true", help="Reassemble the 2 mm configuration with NumPy + SciPy"
    )
    args = p.parse_args()
    write(args.output, (sample(t) for t in THICKNESS))
    if args.verify:
        _, result = run(2)
        print(json.dumps(check_finite_strain(result), indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
