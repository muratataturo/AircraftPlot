"""Consistent structural mass and distributed motion of the V15 edge masses."""

import numpy as np
from scipy import sparse

from ..wingbox.frame import cross_matrix, outer
from ..wingbox.shell import Blocks


def anchor_map(reference, xyz, rotations):
    """Least-squares rigid motion at a mass attachment, preserving virtual work.

    A scalar weight of 1 is specified on all independent translations.
    Scale each selected rotational weight by the squared mean radius.
    The dependent point carries no rotary inertia in this deck.
    """
    r = xyz - reference
    distance = np.mean(np.linalg.norm(r, axis=1))
    if not distance > 0:
        raise ValueError("Degenerate attachment")
    matrix = np.tile(np.eye(6), (len(r), 1, 1))
    matrix[:, :3, 3:] = -cross_matrix(r)
    matrix = matrix.reshape(-1, 6)
    weights = np.ones((len(r), 6))
    weights[:, 3:] = distance**2 * np.asarray(rotations, float)[:, None]
    weighted = matrix.T * weights.ravel()
    try:
        rows = np.linalg.solve(weighted @ matrix, weighted)[:3]
    except np.linalg.LinAlgError as exc:
        raise ValueError("Singular mass attachment") from exc
    if np.max(np.abs(rows @ matrix - np.eye(6)[:3])) > 1.0e-9:
        raise ValueError("Attachment fails rigid motion test")
    return rows


def devices(wing, rotations=True):
    """Return the point-mass part of M, and the dependent motion map."""
    xyz = wing.solid.x
    index, values, lengths = [], [], []
    for item in wing.devices:
        r = item.rotations & rotations
        block = anchor_map(item.xyz, xyz[item.attached], r)
        index.extend(np.tile((6 * item.attached[:, None] + np.arange(6)).ravel(), 3))
        values.extend(block.ravel())
        lengths.extend([block.shape[1]] * 3)
    a = sparse.csr_matrix(
        (values, index, np.r_[0, np.cumsum(lengths)]), shape=(3 * len(wing.devices), 6 * len(xyz))
    )
    kg = np.array([p.kg for p in wing.devices]).repeat(3)
    return (a.T @ sparse.diags(kg) @ a).tocsr(), a


def quadrature(corners):
    if corners == 3:
        for row in np.eye(3):
            yield 1 / 6, row / 2 + 1 / 6, np.array([[-1.0, 1.0, 0.0], [-1.0, 0.0, 1.0]])
    elif corners == 4:
        x = np.array([-1, 1, 1, -1])
        y = np.array([-1, -1, 1, 1])
        for i, j in zip(x, y, strict=True):
            r, s = i / np.sqrt(3), j / np.sqrt(3)
            yield (
                1.0,
                (1 + x * r) * (1 + y * s) / 4,
                np.array([x * (1 + y * s), y * (1 + x * r)]) / 4,
            )
    else:
        raise ValueError("Expected triangle or quadrilateral")


def panels(points, thickness, density):
    """Integrate translation and through-thickness rotary inertia."""
    count, n, _ = points.shape
    mass = np.zeros((count, n, n, 6, 6))
    kg = np.zeros(count)
    for weight, shape, grad in quadrature(n):
        e = grad @ points
        normal = np.cross(e[:, 0], e[:, 1])
        area = np.linalg.norm(normal, axis=1)
        if not area.min() > 0:
            raise ValueError("Invalid shell quadrature point")
        normal /= area[:, None]
        dm = weight * density * thickness * area
        kg += dm
        m = dm[:, None, None] * np.outer(shape, shape)
        mass[:, :, :, :3, :3] += m[:, :, :, None, None] * np.eye(3)
        rot = (thickness[:, None, None] ** 2 / 12) * (np.eye(3) - outer(normal, normal))
        mass[:, :, :, 3:, 3:] += m[:, :, :, None, None] * rot[:, None, None, :, :]
    return mass, kg


def beams(nodes, offsets, axes, density, area, iy, iz):
    """Cubic bending translation, linear extension and sectional rotary inertia."""
    x = nodes + offsets
    span = x[:, 1] - x[:, 0]
    length = np.linalg.norm(span, axis=1)
    ex = span / length[:, None]
    ez = np.cross(ex, axes)
    ez /= np.linalg.norm(ez, axis=1)[:, None]
    ey = np.cross(ez, ex)
    axial = outer(ex, ex)
    transverse = np.eye(3) - axial
    rg = (
        (iy + iz)[:, None, None] * axial
        + iy[:, None, None] * outer(ey, ey)
        + iz[:, None, None] * outer(ez, ez)
    )
    rho_l = density * length
    mass = np.zeros((len(x), 12, 12))
    jac = -cross_matrix(offsets)
    slope = -cross_matrix(ex) * length[:, None, None]
    knots, weights = np.polynomial.legendre.leggauss(4)
    for s, w in zip((1 + knots) / 2, weights / 2, strict=True):
        shape = np.empty((len(x), 3, 12))
        lin = [1 - s, s]
        h = [1 - 3 * s**2 + 2 * s**3, 3 * s**2 - 2 * s**3]
        g = [s * (1 - s) ** 2, s**2 * (s - 1)]
        for k in range(2):
            a = lin[k] * axial + h[k] * transverse
            shape[:, :, 6 * k : 6 * k + 3] = a
            shape[:, :, 6 * k + 3 : 6 * k + 6] = a @ jac[:, k] + g[k] * slope
            for j in range(2):
                mass[:, 6 * k + 3 : 6 * k + 6, 6 * j + 3 : 6 * j + 6] += (
                    w * lin[k] * lin[j] * rho_l
                )[:, None, None] * rg
        mass += (w * rho_l * area)[:, None, None] * (shape.transpose(0, 2, 1) @ shape)
    return mass.reshape(-1, 2, 6, 2, 6).transpose(0, 1, 3, 2, 4), rho_l * area


def assemble(wing, *, device_scale=1.0, rotations=True, shell_a=1.0, shell_b=1.0):
    if not (0 <= device_scale <= 3 and 0.25 <= shell_a <= 4 and 0.25 <= shell_b <= 4):
        raise ValueError("Check edge mass scale and skin thickness")
    d = wing.solid
    graph = Blocks(len(d.x), d.elements)
    values = np.zeros((len(graph.cols), 6, 6))
    totals = {}
    for ig, elem in enumerate(d.elements):
        if ig < 2:
            rho = np.array([wing.density[d.shells[j][0]] for j in elem.prop])
            t = np.array([d.shells[j][1] * (shell_a if j < 22 else shell_b) for j in elem.prop])
        else:
            rho = np.array([wing.density[d.beams[j][0]] for j in elem.prop])
            area, iz, iy, _ = np.array([d.beams[j][1:] for j in elem.prop]).T
        label = ("quadKg", "triaKg", "beamKg")[ig]
        totals[label] = 0.0
        for i in range(0, len(elem.nodes), 2048):
            s = slice(i, i + 2048)
            points = d.x[elem.nodes[s]]
            if ig < 2:
                mat, kg = panels(points, t[s], rho[s])
            else:
                mat, kg = beams(points, d.offsets[s], d.axes[s], rho[s], area[s], iy[s], iz[s])
            np.add.at(values, graph.slots[ig][s], mat)
            totals[label] += float(kg.sum())
    body = graph.sparse(values)
    edge, mapping = devices(wing, rotations)
    totals["edgeKg"] = float(sum(r.kg for r in wing.devices) * device_scale)
    totals["totalKg"] = sum(totals.values())
    mass = body + device_scale * edge
    # Translation must recover the weight from quadrature in each direction.
    trans = np.tile(np.eye(6)[:, :3], (len(d.x), 1))
    if not np.allclose(
        trans.T @ (mass @ trans), np.eye(3) * totals["totalKg"], atol=1e-8, rtol=1e-12
    ):
        raise ValueError("Dynamic mass check failed")
    return mass, mapping, totals
