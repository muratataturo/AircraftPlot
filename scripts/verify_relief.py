"""Rebuild the finite-strain solid and membrane balance from the exported VTK files.

Uses NumPy and meshio. No WebAssembly or solver interface is imported. The
membrane uses the two edge metrics and a bracketed thickness solve. Checks
apply to the bonded, neo-Hookean fin85p test matrix at full external load.
"""

import argparse
import json
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree


def read(path):
    return json.loads(path.read_bytes())


def norm(x):
    return float(np.linalg.norm(x.ravel()))


def material(young, nu):
    return young * 1e9 / (2 + 2 * nu), young * 1e9 * nu / ((1 + nu) * (1 - 2 * nu))


def strain_energy(stretches, mu, lam):
    """Use principal stretches to avoid loss of precision near the identity.

    Each contribution is lambda^2-1-log(lambda^2).  For small strains integrate
    x/(1+x) in a convergent series, with x = lambda^2-1. No subtraction of
    order-one invariants is needed even for very small strains.
    """
    v = np.asarray(stretches, dtype=float)
    if not np.all(np.isfinite(v)) or np.any(v <= 0):
        raise ValueError("Nonpositive principal stretch")
    x = (v - 1) * (v + 1)
    logj = np.log(v).sum(axis=1)
    small = abs(x) < 1e-3
    term = x - 2 * np.log(v)
    z = x[small]
    term[small] = z * z * (0.5 + z * (-1 / 3 + z * (0.25 + z * (-0.2 + z / 6))))
    return 0.5 * (mu * term.sum(axis=1) + lam * logj**2)


def body(x, u, ids, stress, s):
    edges = x[ids[:, 1:]] - x[ids[:, :1]]
    vol = np.linalg.det(edges) / 6
    grad = np.linalg.inv(edges)
    grad = np.concatenate((-grad.sum(2, keepdims=True), grad), axis=2).transpose(0, 2, 1)
    shear, lam = material(s["youngGpa"], s["poisson"])
    F = np.eye(3) + u[ids].transpose(0, 2, 1) @ grad
    J = np.linalg.det(F)
    if (vol <= 0).any() or (J <= 0).any():
        raise ValueError("Inverted reference or current mesh")
    B = F @ F.transpose(0, 2, 1)
    tau = shear * (B - np.eye(3)) + lam * np.log(J)[:, None, None] * np.eye(3)
    err = norm(tau / J[:, None, None] * 1e-6 - stress) / max(norm(stress), 1e-9)
    P = tau @ np.linalg.inv(F).transpose(0, 2, 1)
    inner = np.zeros_like(x)
    np.add.at(inner, ids, (grad @ P.transpose(0, 2, 1)) * vol[:, None, None])
    energy = vol @ strain_energy(np.linalg.svd(F, compute_uv=False), shear, lam)
    return inner, vol, float(energy), err


def membrane(x, u, skin, s, inner):
    # The CAD corners repeat for every triangle. Match them to solid ids by
    # physical coordinates, not a solver-side permutation.
    d, idx = cKDTree(x).query(skin.points)
    if d.max() > 1e-7:
        raise ValueError("The exported skin does not match the solid")
    face = idx[skin.cells_dict["triangle"]]
    e0 = x[face[:, 1:]] - x[face[:, :1]]
    e = e0 + u[face[:, 1:]] - u[face[:, :1]]
    c = e0 @ e0.transpose(0, 2, 1)
    b = e @ e.transpose(0, 2, 1)
    area = 0.5 * np.sqrt(np.linalg.det(c))
    area_ratio = np.sqrt(np.linalg.det(b) / np.linalg.det(c))
    mu, lam = material(s["skinYoungGpa"], s["skinPoisson"])
    lo = np.full(len(face), 1e-6)
    hi = np.full(len(face), 32.0)
    for _ in range(60):
        h = (lo + hi) * 0.5
        positive = mu * (h * h - 1) + lam * np.log(area_ratio * h) > 0
        hi[positive] = h[positive]
        lo[~positive] = h[~positive]
    logj = np.log(area_ratio * h)
    cd = {k: v[0] for k, v in skin.cell_data.items()}
    np.testing.assert_allclose(cd["membrane_area_m2"].ravel(), area, rtol=2e-9)
    np.testing.assert_allclose(cd["membrane_thickness_stretch"].ravel(), h, rtol=1e-9)
    np.testing.assert_allclose(skin.point_data["bonded_displacement_m"], u[idx], atol=1e-10)
    w = area * s["skinThicknessMm"] * 0.001
    inv = np.linalg.inv(c)
    pressure = lam * logj - mu
    # Differentiate the surface energy by the current 3D edge vectors.
    deriv = ((mu * inv + pressure[:, None, None] * np.linalg.inv(b)) @ e) * w[:, None, None]
    np.add.at(inner, face[:, 1:], deriv)
    np.add.at(inner, face[:, 0], -deriv.sum(axis=1))
    stretches = np.linalg.svd(np.linalg.solve(np.linalg.cholesky(c), e), compute_uv=False)
    energy = w @ strain_energy(np.column_stack((stretches, h)), mu, lam)
    pressure = skin.point_data["external_Cp"].ravel() * s["pressurePa"]
    np.testing.assert_allclose(skin.point_data["gauge_pressure_Pa"].ravel(), pressure)
    # A moving flow mesh changes the area used to transfer pressure. The
    # reference areas still set membrane mass and strain. Only the former
    # includes the small fluid-to-STL coordinate correction.
    wall = skin.point_data.get("CFD_wall_displacement_m")
    edges = e0
    if wall is not None:
        xyz = (skin.points + wall)[skin.cells_dict["triangle"]]
        edges = xyz[:, 1:] - xyz[:, :1]
    normal = np.cross(edges[:, 0], edges[:, 1]) / 6
    external = np.zeros_like(x)
    np.add.at(external, face, -pressure.reshape(-1, 3, 1) * normal[:, None, :])
    return face, w * s["skinDensity"], external, float(energy)


def mass_frame(pd, x, u, tets, vol, face, membrane_mass, external, s):
    nominal = s["inertiaKg"]
    if not nominal:
        nominal = s["solidDensity"] * vol.sum() + membrane_mass.sum() + s["payloadKg"]
    available = nominal - membrane_mass.sum() - s["payloadKg"]
    core = np.bincount(tets.ravel(), np.repeat(vol / 4, 4))
    core *= available / core.sum()
    payload = np.zeros(len(x))
    b = np.ptp(x, axis=0)
    z = np.array([s["payloadXPct"], (s["payloadYPct"] + 100) / 2, s["payloadZPct"]]) / 100
    rad = s["payloadRadiusPct"] * 0.01 * b.max()
    count = 2 if s["payloadLayout"] == "pair" else 1
    for i in range(count if s["payloadKg"] else 0):
        if i:
            z[1] = 1 - z[1]
        weight = (
            core
            * np.maximum(0, 1 - (np.linalg.norm(x - (x.min(axis=0) + b * z), axis=1) / rad) ** 2)
            ** 2
        )
        if np.count_nonzero(weight) < 4:
            raise ValueError("Empty or undersampled payload region")
        payload += s["payloadKg"] * weight / (count * weight.sum())
    m = (
        core
        + payload
        + np.bincount(face.ravel(), np.repeat(membrane_mass / 3, 3), minlength=len(x))
    )
    np.testing.assert_allclose(m.sum(), nominal, atol=1e-6, rtol=1e-12)
    np.testing.assert_allclose(pd["nodal_mass_kg"].ravel(), m, rtol=1e-8, atol=1e-9)
    np.testing.assert_allclose(pd["payload_mass_kg"].ravel(), payload, atol=1e-8)
    cg = np.average(x, axis=0, weights=m)
    d = x + u
    r = d - np.average(d, axis=0, weights=m)
    acceleration = external.sum(axis=0) / m.sum()
    inertia = np.eye(3) * np.einsum("i,ij,ij->", m, r, r) - (m[:, None] * r).T @ r
    angular = np.linalg.solve(inertia, np.cross(r, external).sum(axis=0))
    force = -m[:, None] * (acceleration + np.cross(angular, r))
    rigid = norm(m @ u) / nominal
    turn = norm(m @ np.cross(x - cg, u)) / nominal
    if rigid > 1e-10 or turn > 1e-9 or any(pd["clamped"].ravel()) or np.any(pd["reaction_N"]):
        raise ValueError("Rigid motion or spurious support in a free study")
    return force, norm(force - pd["inertial_N"]) / norm(force)


def verify(folder):
    import meshio

    folder = Path(folder)
    s = read(folder / "settings.json")
    a = read(folder / "stats.json")
    if (
        s.get("law", "neo") != "neo"
        or s["mode"] != "coupled"
        or a["loadFactor"] != 1
        or not s["skinThicknessMm"]
    ):
        raise ValueError("Use the original neo-Hookean reference study")
    solid = meshio.read(folder / "solid.vtk")
    skin = meshio.read(folder / "skin.vtk")
    x = solid.points
    pd = solid.point_data
    u = pd["displacement_m"]
    t = solid.cells_dict["tetra"]
    inner, vol, w, stress = body(x, u, t, solid.cell_data["cauchy_MPa"][0], s)
    face, shell_mass, external, sw = membrane(x, u, skin, s, inner)
    force = norm(external)
    mismatch = norm(external - pd["applied_N"]) / force
    if s["support"] == "inertia":
        load, err = mass_frame(pd, x, u, t, vol, face, shell_mass, external, s)
    else:
        load = pd["reaction_N"]
        err = 0.0
        fixed = pd["clamped"].ravel().astype(bool)
        if not fixed.any() or np.any(u[fixed]) or np.any(load[~fixed]):
            raise ValueError("Bad support boundary conditions")
    result = {
        "stressRelL2": stress,
        "appliedRelL2": mismatch,
        "inertiaRelL2": err,
        "forceRelL2": norm(inner - external - load) / force,
        "energyRel": abs(w + sw - a["strainEnergyJ"]) / max(1, a["strainEnergyJ"]),
        "forceGapN": norm((external + load).sum(axis=0)),
        "momentGapNm": norm(np.cross(x + u, external + load).sum(axis=0)),
    }
    if (
        not np.isfinite(list(result.values())).all()
        or max(stress, mismatch, err) > 1e-7
        or result["forceRelL2"] > 1.1e-6
        or result["energyRel"] > 5e-7
    ):
        raise ValueError("Equilibrium check failed: " + str(result))
    return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path)
    print(json.dumps(verify(p.parse_args().folder), indent=2))


if __name__ == "__main__":
    main()
