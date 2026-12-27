"""Check exported free vibrations independently using Cartesian strain and nodal forces."""

import numpy as np

from .verify_tet_balance import gradient, scatter


def geometry(mesh):
    n, e, _ = np.frombuffer(mesh, "<u4", 3, 40)
    xyz = np.frombuffer(mesh, "<f8", 3 * int(n), 56).reshape(-1, 3)
    tet = np.frombuffer(mesh, "<u4", 4 * int(e), 56 + 24 * int(n)).reshape(-1, 4)
    edge = xyz[tet[:, 1:]] - xyz[tet[:, :1]]
    volume = np.linalg.det(edge) / 6
    if np.min(volume) <= 0:
        raise ValueError("The modal mesh must have positive volumes")
    return xyz, tet, gradient(edge), volume


def masses(xyz, tet, volume, report):
    weights = np.bincount(tet.ravel(), np.repeat(volume / 4, 4), minlength=len(xyz))
    weights /= weights.sum()
    total, payload = report["grossKg"], report["payloadKg"]
    kg = weights * (total - payload)
    if payload:
        x, y, z = report["center"]
        centers = [
            np.array([x, (1 + j * y) / 2, z]) for j in ((1, -1) if report["symmetric"] else (1,))
        ]
        span = np.ptp(xyz, axis=0)
        for c in centers:
            delta = (xyz - xyz.min(0) - c * span) / (report["radius"] * span.max())
            density = np.square(np.clip(1 - (delta * delta).sum(1), 0, 1)) * weights
            kg += (payload / len(centers)) * density / density.sum()
    return kg


def material(report):
    young = report["youngGPa"] * 1.0e9
    nu = report["nu"]
    return young * nu / ((1 + nu) * (1 - 2 * nu)), young / (2 * (1 + nu))


def check(mesh, result):
    """No stiffness or mass arrays from the solver enter the reference forces."""
    xyz, tet, grad, vol = geometry(mesh)
    r = result.summary
    lam, mu = material(r)
    kg = masses(xyz, tet, vol, r)
    v = np.asarray(result.vectors).reshape(len(r["modes"]), len(xyz), 3)
    if not (
        np.allclose(kg, result.masses, rtol=2.0e-10, atol=0)
        and np.isclose(r["volumeM3"], vol.sum(), rtol=2.0e-10, atol=0)
    ):
        raise ValueError("Nodal masses or component volumes differ")
    w = kg / kg.sum()
    arm = xyz - w @ xyz
    radius = np.sqrt(w @ (arm**2).sum(1))
    ortho = np.einsum("mic,nic,i->mn", v, v, w) - np.eye(len(v))
    shift = np.einsum("mic,i->mc", v, w)
    spin = np.einsum("mic,i->mc", np.cross(arm, v), w) / radius
    errors = []
    for u, rec in zip(v, r["modes"], strict=True):
        du = u[tet].transpose(0, 2, 1) @ grad
        sigma = mu * (du + du.transpose(0, 2, 1))
        sigma[:, np.arange(3), np.arange(3)] += lam * du.trace(axis1=1, axis2=2)[:, None]
        internal = scatter(xyz, tet, grad, sigma, vol)
        inertia = (2 * np.pi * rec["hz"]) ** 2 * kg[:, None] * u
        error = np.linalg.norm(internal - inertia) / np.linalg.norm(inertia)
        errors.append(error)
        if not (
            np.isclose(error, rec["relative"], rtol=0.02, atol=5.0e-8)
            and error <= r["tolerance"] + 5.0e-8
            and np.allclose(w @ (u * u), [rec[k] for k in "xyz"], atol=2.0e-11, rtol=0)
            and np.isclose(np.linalg.norm(u, axis=1).max(), rec["peak"], rtol=2.0e-11)
        ):
            raise ValueError(f"Modal force or shape mismatch ({error:g})")
    rigid = float(max(np.abs(shift).max(), np.abs(spin).max()))
    orthogonal = float(np.abs(ortho).max())
    if not (rigid < 1.0e-9 and orthogonal < 1.0e-9):
        raise ValueError("Modal vectors contain rigid motion or lost mass orthogonality")
    return {"residual": float(max(errors)), "rigidError": rigid, "orthogonality": orthogonal}


def spectrum(mesh, report):
    """Independent assembled stiffness and generalized eigenproblem for small examples."""
    from scipy import linalg, sparse
    from scipy.sparse.linalg import eigsh

    xyz, tet, g, vol = geometry(mesh)
    lam, mu = material(report)
    n = 3 * len(xyz)
    # K_ia,jb = integral[lambda g_ia g_jb + mu (g_ib g_ja + delta_ab g_i.g_j)]
    values = lam * np.einsum("eia,ejb->eiajb", g, g)
    values += mu * np.einsum("eib,eja->eiajb", g, g)
    dot = g @ g.transpose(0, 2, 1)
    values += mu * dot[:, :, None, :, None] * np.eye(3)[None, None, :, None, :]
    values *= vol[:, None, None, None, None]
    ids = (3 * tet[:, :, None] + np.arange(3)).reshape(-1, 12)
    i, j = np.broadcast_arrays(ids[:, :, None], ids[:, None, :])
    K = sparse.coo_matrix((values.ravel(), (i.ravel(), j.ravel())), shape=(n, n)).tocsc()
    mass = masses(xyz, tet, vol, report).repeat(3)
    length = np.ptp(xyz, axis=0).max()
    scale = report["youngGPa"] * 1.0e9 * vol.sum() / (length**2 * mass.sum() / 3)
    count = 6 + len(report["modes"])
    if n <= 200:
        values = linalg.eigh(K.toarray(), np.diag(mass), eigvals_only=True)[:count]
    else:
        values = np.sort(
            eigsh(
                K,
                count,
                sparse.diags(mass, format="csc"),
                sigma=-scale * 1.0e-4,
                which="LM",
                tol=1.0e-11,
                v0=np.random.default_rng(217).standard_normal(n),
                return_eigenvectors=False,
            )
        )
    if np.max(abs(values[:6])) > 1.0e-7 * values[6]:
        raise ValueError("Expected six rigid motions")
    hz = np.sqrt(values[6:]) / (2 * np.pi)
    recorded = np.array([item["hz"] for item in report["modes"]])
    err = float(np.max(np.abs(recorded / hz - 1)))
    if not err < 1.0e-7:
        raise ValueError(f"Independent eigenvalues differ by {err:g}")
    return {"referenceHz": hz.tolist(), "frequencyError": err}
