"""Independent reconstruction from TET4 and exterior triangle exports.

Assemble the dimensional heat matrix with NumPy / SciPy and solve it directly.
Do not import the volume solver or use its shape gradients, heat RHS or volumes.
"""

import argparse
import json
from pathlib import Path

import meshio
import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import spsolve

from .verify_tet_balance import equilibrium


def sources(x, tetra, volumes, cfg):
    """Vertex quadrature for compact sources, normalized separately at ±y."""
    lumped = np.bincount(tetra.ravel(), np.repeat(volumes / 4, 4), minlength=len(x))
    low, span = x.min(0), np.ptp(x, axis=0)
    extent = span.max()
    watts = 1000 * cfg["heatKw"]
    if cfg["thermalLoad"] == "uniform":
        return watts * lumped / volumes.sum(), watts * volumes / volumes.sum()
    if cfg["thermalLoad"] != "station":
        raise ValueError("Select a thermal case")
    c = np.array([cfg["payloadXPct"], (100 + cfg["payloadYPct"]) / 2, cfg["payloadZPct"]]) / 100
    radius = extent * cfg["payloadRadiusPct"] / 100
    regions = [c]
    if cfg["payloadLayout"] == "pair":
        regions.append([c[0], 1 - c[1], c[2]])
    density = np.zeros(len(x))
    for unit in regions:
        d2 = np.sum((x - (low + span * unit)) ** 2, axis=1)
        shape = np.maximum(0, 1 - d2 / radius**2) ** 2
        if np.count_nonzero(shape) < 4:
            raise ValueError("Unresolved source")
        density += (watts / len(regions)) * shape / np.dot(lumped, shape)
    return density * lumped, density[tetra].mean(axis=1) * volumes


def check(solid, skin, cfg):
    body, wall = meshio.read(solid), meshio.read(skin)
    x = body.points
    ids = body.cells_dict["tetra"]
    cd = {k: v["tetra"] for k, v in body.cell_data_dict.items()}
    corners = x[ids]
    edges = corners[:, 1:] - corners[:, :1]
    volume = np.linalg.det(edges) / 6
    if volume.min() <= 0:
        raise ValueError("Invalid signed volume")
    np.testing.assert_allclose(volume, cd["volume_m3"].ravel(), rtol=1e-8, atol=1e-12)
    grad = np.linalg.inv(edges).transpose(0, 2, 1)
    g = np.concatenate((-grad.sum(1, keepdims=True), grad), axis=1)
    k = cfg["conductivity"]
    local = (k * volume[:, None, None]) * (g @ g.transpose(0, 2, 1))
    i = np.repeat(ids, 4, axis=1).ravel()
    j = np.tile(ids, (1, 4)).ravel()
    matrix = coo_matrix((local.ravel(), (i, j)), shape=(len(x), len(x))).tocsc()
    index = {tuple(r): i for i, r in enumerate(x)}
    mapped = np.array([index[tuple(r)] for r in wall.points])
    faces = mapped[wall.cells_dict["triangle"]]
    a, b, c = x[faces].transpose(1, 0, 2)
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2
    losses = np.bincount(faces.ravel(), np.repeat(area * cfg["film"] / 3, 3), minlength=len(x))
    rhs, source = sources(x, ids, volume, cfg)
    if cfg["thermalLoad"] == "station" and cfg["support"] == "inertia" and cfg["payloadKg"] > 0:
        payload = body.point_data["payload_mass_kg"].ravel()
        np.testing.assert_allclose(
            payload / cfg["payloadKg"], rhs / rhs.sum(), atol=1e-12, rtol=1e-9
        )
    temperature = body.point_data["nodal_temperature_C"].ravel()
    rise = temperature - cfg["ambientC"]
    system = matrix + diags(losses)
    exact = spsolve(system.tocsc(), rhs)
    err = float(np.max(np.abs(exact - rise)))
    relative = float(np.linalg.norm(system @ rise - rhs) / np.linalg.norm(rhs))
    heat_out = area * cfg["film"] * rise[faces].mean(1)
    grad_t = np.einsum("eij,ei->ej", g, rise[ids])
    flux = -k * grad_t
    # Multiplying the discrete balance by T-T_ambient gives this identity.
    norm = float(np.dot(rhs, rise))
    identity = (
        abs(np.sum(k * volume * np.sum(grad_t**2, axis=1)) + np.dot(losses, rise**2) - norm) / norm
    )
    balance = abs(heat_out.sum() - rhs.sum()) / rhs.sum()
    if not (
        err <= 1e-6 * max(1, float(np.max(np.abs(exact))))
        and max(relative, balance, identity) <= 1e-7
    ):
        raise ValueError(f"Thermal balance failed {err}, {relative}, {balance}, {identity}")
    checks = (
        (cd["source_W"].ravel(), source),
        (cd["steady_temperature_C"].ravel(), temperature[ids].mean(axis=1)),
        (cd["heat_flux_W_m2"], flux),
        (cd["rejected_W"].sum(), heat_out.sum()),
        (wall.point_data["steady_temperature_C"].ravel(), temperature[mapped]),
        (wall.cell_data_dict["rejected_W"]["triangle"].ravel(), heat_out),
    )
    for got, ref in checks:
        np.testing.assert_allclose(got, ref, rtol=1e-8, atol=1e-7)
    errors = {
        "directSolveK": err,
        "residual": relative,
        "heatBalance": float(balance),
        "energyIdentity": float(identity),
        "maxFluxWm2": float(np.linalg.norm(flux, axis=1).max()),
    }
    errors.update(stress(body, ids, g, rise, cfg))
    if cfg["law"] in ("neo", "finiteJ2"):
        errors.update(equilibrium(body, wall, cfg))
    if not np.isfinite(list(errors.values())).all():
        raise ValueError("Non-finite verification metric")
    return errors


def stress(body, ids, g, rise, cfg):
    """Check thermal stretch and reconstruct the Cauchy stress in MPa."""
    cd = {k: v["tetra"] for k, v in body.cell_data_dict.items()}
    errors = {}
    if cfg["law"] == "neo":
        u = body.point_data["displacement_m"]
        F = np.eye(3) + u[ids].transpose(0, 2, 1) @ g
        J = np.linalg.det(F)
        theta = 1 + cfg["alphaMicro"] * 1e-6 * rise[ids].mean(1)
        if np.any(theta <= 0) or np.any(J <= 0):
            raise ValueError("Invalid stretch")
        E, nu = 1e3 * cfg["youngGpa"], cfg["poisson"]
        mu = E / (2 * (1 + nu))
        lam = (2 * mu * nu) / (1 - 2 * nu)
        elastic = F / theta[:, None, None]
        sigma = mu * (elastic @ elastic.transpose(0, 2, 1) - np.eye(3))
        sigma += (lam * np.log(np.linalg.det(elastic)))[:, None, None] * np.eye(3)
        sigma /= J[:, None, None]
        np.testing.assert_allclose(sigma, cd["cauchy_MPa"], rtol=1e-7, atol=1e-7)
        np.testing.assert_allclose(J, cd["min_det_F"].ravel(), rtol=1e-9)
        errors["cauchyMPa"] = float(np.max(np.abs(sigma - cd["cauchy_MPa"])))
    return errors


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("solid", type=Path)
    p.add_argument("skin", type=Path)
    p.add_argument("settings", type=Path, help="Saved analysis JSON or standalone settings")
    args = p.parse_args()
    data = json.loads(args.settings.read_bytes())
    cfg = data["volume"]["settings"] if "volume" in data else data
    print(json.dumps(check(args.solid, args.skin, cfg), indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
