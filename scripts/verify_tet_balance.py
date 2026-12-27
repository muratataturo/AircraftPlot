"""Recover nodal forces from the exported Cauchy tensors in current coordinates."""

import numpy as np


def scatter(points, ids, gradients, sigma, volume):
    """Integrate stress against current shape gradients. Units are m, Pa and N."""
    result = np.zeros_like(points)
    local = (gradients @ sigma.swapaxes(1, 2)) * volume[:, None, None]
    np.add.at(result, ids.ravel(), local.reshape(-1, 3))
    return result


def gradient(edge):
    first = np.linalg.inv(edge).transpose(0, 2, 1)
    return np.concatenate((-first.sum(1, keepdims=True), first), axis=1)


def inertial(points, applied, mass):
    center = np.average(points, axis=0, weights=mass)
    r = points - center
    inertia = (r.T * mass) @ r
    inertia = np.eye(3) * np.trace(inertia) - inertia
    omega_dot = np.linalg.solve(inertia, np.cross(r, applied).sum(0))
    return -mass[:, None] * (applied.sum(0) / mass.sum() + np.cross(omega_dot, r))


def equilibrium(body, wall, cfg, *, reference_c=None):
    """Test every force component, membrane and rigid-body inertia independently."""
    if cfg.get("law", "neo") not in ("neo", "finiteJ2"):
        raise ValueError("This check needs a finite-deformation Cauchy tensor")
    f = body.point_data
    points = body.points
    x = points + f["displacement_m"]
    ids = body.cells_dict["tetra"]
    edges = x[ids[:, 1:]] - x[ids[:, :1]]
    sigma = body.cell_data_dict["cauchy_MPa"]["tetra"] * 1e6
    volumes = np.linalg.det(edges) / 6
    if not volumes.min() > 0:
        raise ValueError("Inverted deformed TET4")
    internal = scatter(x, ids, gradient(edges), sigma, volumes)
    if cfg.get("skinThicknessMm"):
        nodes = {tuple(p): i for i, p in enumerate(points)}
        rows = np.array([nodes[tuple(p)] for p in wall.points])
        np.testing.assert_allclose(
            wall.point_data["bonded_displacement_m"], f["displacement_m"][rows], atol=1e-12
        )
        faces = rows[wall.cells_dict["triangle"]]
        a, b, c = x[faces].transpose(1, 0, 2)
        u, v = b - a, c - a
        n = np.cross(u, v)
        length = np.linalg.norm(n, axis=1)
        normal = n / length[:, None]
        d = np.stack((u, v, normal), axis=1)
        g = gradient(d)
        g[:, 0] += g[:, 3]  # Remove the out-of-plane virtual edge.
        surface = wall.cell_data_dict
        membrane = surface["membrane_cauchy_MPa"]["triangle"] * 1e6
        stretch = surface["membrane_thickness_stretch"]["triangle"].ravel()
        if not stretch.min() > 0:
            raise ValueError("Invalid transverse stretch")
        thickness = stretch * cfg["skinThicknessMm"] / 1000
        internal += scatter(x, faces, g[:, :3], membrane, length * thickness / 2)

    applied = f["applied_N"]
    external = applied + f["reaction_N"]
    if cfg.get("support") == "inertia":
        mass = f["nodal_mass_kg"].ravel()
        payload = f["payload_mass_kg"].ravel()
        if mass.min() <= 0 or np.any(f["clamped"]) or np.any(f["reaction_N"]):
            raise ValueError("Inertia relief requires a free body with positive masses")
        if cfg.get("inertiaKg"):
            np.testing.assert_allclose(mass.sum(), cfg["inertiaKg"], rtol=1e-9)
        np.testing.assert_allclose(payload.sum(), cfg.get("payloadKg", 0), rtol=1e-9)
        predicted = inertial(x, applied, mass)
        np.testing.assert_allclose(predicted, f["inertial_N"], atol=1e-8, rtol=1e-9)
        external += predicted
    # At zero load the assembly can contain self-equilibrated residual stress.
    # Retain the original load norm so round-off is not divided by zero.
    scale = max(np.linalg.norm(f.get("reference_load_N", applied)), np.linalg.norm(internal), 1e-12)
    if reference_c is not None:
        # No mechanical forcing. Rebuild the initial imbalance with F=I,
        # before allowing any thermal expansion. Use the reference volumes.
        if np.any(external) or cfg["law"] != "neo" or cfg.get("skinThicknessMm"):
            raise ValueError("Expected an unloaded homogeneous free solid")
        nu = cfg["poisson"]
        shear = 1e9 * cfg["youngGpa"] / (2 * (1 + nu))
        lame = 2 * shear * nu / (1 - 2 * nu)
        temperature = f["nodal_temperature_C"].ravel()
        theta = 1 + 1e-6 * cfg["alphaMicro"] * (temperature[ids].mean(1) - reference_c)
        # log1p is preferable near the stress-free temperature.
        ratio = theta - 1
        pressure = -shear * ratio * (theta + 1) / theta**2 - 3 * lame * np.log1p(ratio)
        initial = pressure[:, None, None] * np.eye(3)
        G = points[ids[:, 1:]] - points[ids[:, :1]]
        net = scatter(points, ids, gradient(G), initial, np.linalg.det(G) / 6)
        scale = np.linalg.norm(net) or 1.0
    radius = max(np.ptp(x, axis=0))
    measures = {
        "nodalForceL2": float(np.linalg.norm(internal - external) / scale),
        "force": float(np.linalg.norm(external.sum(0)) / scale),
        "moment": float(
            np.linalg.norm(np.cross(x - x.mean(0), external).sum(0)) / (scale * radius)
        ),
    }
    if not all(0 <= v <= 1e-6 for v in measures.values()):
        raise ValueError(f"Nodal equilibrium check failed {measures}")
    return measures
