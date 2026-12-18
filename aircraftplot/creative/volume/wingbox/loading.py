"""Map a right-wing subset of the WB pressure and shear to structural nodes.

Loads are transferred at the undeformed coordinates and held fixed. The
free moment is preserved by a weighted distribution of couples.
"""

import json
from hashlib import sha256
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree


def resultant(x, f, origin):
    return np.r_[f.sum(0), np.cross(x - origin, f).sum(0)]


def distribute(nodes, source, forces, *, neighbors=48):
    """Least-change local forces preserving each point load and its moment."""
    if (
        not 4 <= neighbors < len(nodes)
        or forces.shape != source.shape
        or source.ndim != 2
        or source.shape[1] != 3
        or not len(source)
    ):
        raise ValueError("Check wingbox interface dimensions")
    d, j = cKDTree(nodes).query(source, k=neighbors + 1)
    if not np.isfinite(d).all() or not np.isfinite(forces).all() or d[:, -1].min() <= 0:
        raise ValueError("Check the finite loads and support radius")
    j = j[:, :-1]
    w = (1 - (d[:, :-1] / d[:, -1:]) ** 2) ** 2
    if w.sum(1).min() <= 1e-15:
        raise ValueError("No local wingbox support")
    w /= w.sum(1, keepdims=True)
    pts = nodes[j]
    centroid = np.einsum("ni,nij->nj", w, pts)
    r = pts - centroid[:, None]
    cov = np.einsum("ni,nij,nik->njk", w, r, r)
    H = np.trace(cov, axis1=1, axis2=2)[:, None, None] * np.eye(3) - cov
    condition = np.linalg.cond(H)
    if not condition.max() < 1e6:
        raise ValueError("Local target points must span a surface")
    rhs = np.cross(source - centroid, forces)
    omega = np.linalg.solve(H, rhs[..., None])[..., 0]
    t = w[..., None] * (forces[:, None] + np.cross(omega[:, None], r))
    result = np.zeros_like(nodes)
    np.add.at(result, j, t)
    origin = np.mean(nodes, axis=0)
    before = resultant(source, forces, origin)
    after = resultant(nodes, result, origin)
    err = after - before
    # Include local checks: cancellations cannot hide a missed transfer.
    errors = np.max(np.abs(t.sum(1) - forces))
    errors_m = np.max(np.abs(np.cross(pts - source[:, None], t).sum(1)))
    if not (
        np.isfinite(result).all() and errors < 1e-6 and errors_m < 1e-6 and max(abs(err)) < 1e-5
    ):
        raise ValueError("Conservation failed on wingbox interface")
    return result, {
        "neighbors": neighbors,
        "count": len(source),
        "referenceM": origin.tolist(),
        "nearestMedianM": float(np.median(d[:, 0])),
        "nearestMaxM": float(d[:, 0].max()),
        "radiusMaxM": float(d[:, -1].max()),
        "maxCondition": float(condition.max()),
        "inputForceN": before[:3].tolist(),
        "inputMomentNm": before[3:].tolist(),
        "errorN": float(max(abs(err[:3]))),
        "errorNm": float(max(abs(err[3:]))),
        "localErrorN": float(errors),
        "localErrorNm": float(errors_m),
    }


def viscous(deck, folder, *, neighbors=48, total=True):
    """WB only, y >= 4 m. This excludes the body and the inboard junction."""
    from ..surface import Surface

    folder = Path(folder)
    path = folder / "rans.json"
    rec = json.loads(path.read_bytes())
    audit = json.loads((folder / "audit.json").read_bytes())
    p = rec["pressure"]
    if (
        p.get("schema") != "aero-traction/1"
        or not audit["settled"]
        or not audit["halfDomain"]
        or audit["stlSHA256"] != rec["geometry"]["sha256"]
        or audit["configuration"]["angle"] != 2.791
        or p["sideslip"] != 0
        or p["angle"] != 2.791
        or p["mach"] != 0.85
        or audit["scales"]["dynamicPa"] != p["dynamicPa"]
    ):
        raise ValueError("Use the DPW5 wing-body example")
    skin = Surface.load(
        folder / "loads.stl",
        area_m2=rec["geometry"]["areaM2"],
        expected=rec["geometry"]["sha256"],
        pressure=p,
    )
    vertices = np.asarray(skin.triangles).reshape(-1, 10)[:, :9].reshape(-1, 3)
    rows = np.asarray(p["vectors"]).reshape(-1, 9)
    xyz = vertices[rows[:, 0].astype(int)]
    keep = xyz[:, 1] >= 4.0
    f = rows[:, 1:4] + (rows[:, 4:7] if total else 0.0)
    values = np.zeros_like(deck.force)
    values[:, :3], info = distribute(
        deck.x, xyz[keep], f[keep] * p["dynamicPa"], neighbors=neighbors
    )
    info.update(
        {
            "fromY": 4.0,
            "pressurePa": p["dynamicPa"],
            "wallLoad": "total" if total else "pressure",
            "inputSHA256": sha256(path.read_bytes()).hexdigest(),
            "grid": audit["configuration"]["level"],
        }
    )
    return values, info
