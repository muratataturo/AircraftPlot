"""Frequency-domain potential flow and work-conjugate thin-plate splines.

A. Voß, DLR-IB-AE-GO-2020-137 (2020). The PanelAero kernel accepts omega/U
in inverse metres. The reduced frequency in the V15 deck is omega*b/U.
"""

from dataclasses import dataclass

import numpy as np
from scipy.linalg import solve
from scipy.spatial.distance import cdist
from scipy.special import xlogy


@dataclass
class Lattice:
    grid: dict
    strips: list
    corners: np.ndarray


def lattice(patches, *, span_scale=1.0, chord_scale=1.0):
    if not (0.25 <= span_scale <= 2 and 0.25 <= chord_scale <= 2):
        raise ValueError("Check aerodynamic grid scales")
    corners, strips = [], []
    for _, ns, nc, left, right in patches:
        span = max(1, round(ns * span_scale))
        chord = max(1, round(nc * chord_scale))
        rows = np.linspace(left, right, span + 1)
        x = np.broadcast_to(rows[:, None, :3], (span + 1, chord + 1, 3)).copy()
        x[:, :, 0] += rows[:, 3, None] * np.linspace(0, 1, chord + 1)
        quads = np.stack((x[:-1, :-1], x[:-1, 1:], x[1:, 1:], x[1:, :-1]), axis=2)
        strips.append(slice(len(corners), len(corners) + span * chord))
        corners.extend(quads.reshape(-1, 4, 3))
    corners = np.asarray(corners)
    a, b, c, d = corners.transpose(1, 0, 2)
    quarter_in = a + 0.25 * (b - a)
    quarter_out = d + 0.25 * (c - d)
    chord = 0.5 * (b - a + c - d)
    load = 0.5 * (quarter_in + quarter_out)
    normal = np.cross(chord, quarter_out - quarter_in)
    area = np.linalg.norm(normal, axis=1)
    if not np.all(area > 0):
        raise ValueError("Degenerate aerodynamic panel")
    normal /= area[:, None]
    grid = {
        "n": len(area),
        "A": area,
        "N": normal,
        "l": chord[:, 0],
        "offset_P1": quarter_in,
        "offset_P3": quarter_out,
        "offset_l": load,
        "offset_k": load + 0.25 * chord,
        "offset_j": load + 0.5 * chord,
    }
    return Lattice(grid, strips, corners)


def reflect(grid):
    """XZ symmetry. Reverse the image endpoints so both panels face up."""
    data = {"n": 2 * grid["n"]}
    reflected = {"offset_P1": "offset_P3", "offset_P3": "offset_P1"}
    for name, v in grid.items():
        if name == "n":
            continue
        image = grid[reflected.get(name, name)].copy()
        if image.ndim == 2:
            image[:, 1] *= -1
        data[name] = np.concatenate((v, image))
    return data


def spline(nodes, target):
    """Planar TPS basis in SI coordinates, together with its analytic x slope."""
    if len(nodes) < 3 or not np.isfinite(nodes).all() or not np.isfinite(target).all():
        raise ValueError("Check the structural interpolation points")
    origin = np.mean(nodes[:, :2], axis=0)
    size = np.max(np.ptp(nodes[:, :2], axis=0))
    if not size > 0:
        raise ValueError("Degenerate spline")
    x = (nodes[:, :2] - origin) / size
    p = (target[:, :2] - origin) / size
    poly = np.column_stack((np.ones(len(x)), x))
    r = cdist(x, x, "sqeuclidean")
    A = np.block([[xlogy(r, r), poly], [poly.T, np.zeros((3, 3))]])
    r = cdist(p, x, "sqeuclidean")
    B = np.column_stack((xlogy(r, r), np.ones(len(p)), p))
    slope = 2 * (p[:, 0, None] - x[None, :, 0]) * (1 + np.log(np.maximum(r, 1e-300)))
    C = np.column_stack((slope, np.tile([0, 1, 0], (len(p), 1)))) / size
    H, G = np.split(solve(A, np.vstack((B, C)).T, assume_a="sym").T[:, : len(x)], 2)
    if not np.allclose(H @ poly, B[:, -3:], atol=2e-9, rtol=0) or not np.allclose(
        G @ poly, C[:, -3:], atol=2e-9, rtol=0
    ):
        raise ValueError("Thin-plate spline does not reproduce affine motion")
    return H, G


@dataclass
class Transfer:
    load: np.ndarray
    control: np.ndarray
    slope: np.ndarray


def transfer(wing, lat, modes):
    """Displacement normal to the reference surface at the load and control points."""
    grid = lat.grid
    columns = modes.shape[1]
    values = modes.reshape(-1, 6, columns)[:, :3, :]
    if len(values) != len(wing.solid.x):
        raise ValueError("Structural grid size mismatch")
    spans = []
    for ids, patch in zip(wing.spline, lat.strips, strict=True):
        nodes = wing.solid.x[ids]
        load, _ = spline(nodes, grid["offset_l"][patch])
        control, dx = spline(nodes, grid["offset_j"][patch])
        # Each CAERO1 patch has a constant normal and a separate SET1.
        normals = grid["N"][patch]
        if not np.allclose(normals, normals[0], atol=1e-12, rtol=0):
            raise ValueError("Nonplanar aerodynamic patch")
        z = np.einsum("iar,a->ir", values[ids], normals[0])
        spans.append((load @ z, control @ z, dx @ z))
    return Transfer(*(np.vstack(v) for v in zip(*spans, strict=True)))


def influence(grid, mach, k_m=None, *, block=160):
    """Half of a symmetric system assembled from smaller pairwise kernels.

    PanelAero's individual coefficients only depend on one source/receiver
    pair. Only the influence entries are tiled. The pressure solve uses
    every aerodynamic panel at once, including the reflected wing.
    """
    from panelaero import DLM, VLM

    if not (0 <= mach < 1 and (k_m is None or 0 < k_m < 1e4) and 1 <= block <= 4000):
        raise ValueError("Use subsonic Mach and positive spatial frequency")
    n = grid["n"]
    full = reflect(grid)
    result = np.empty((n, 2 * n), complex if k_m is not None else float)
    sets = np.array_split(np.arange(n), int(np.ceil(n / block)))
    targets = sets + [s + n for s in sets]
    for i, rows in enumerate(sets):
        for j, cols in enumerate(targets):
            if j < i:
                continue
            ids = rows if i == j else np.r_[rows, cols]
            part = {name: v[ids].copy() for name, v in full.items() if name != "n"}
            part["n"] = len(ids)
            if k_m is None:
                pair = VLM.calc_Ajj(part, mach)[0]
            else:
                pair = DLM.calc_Ajj(part, mach, k_m, method="parabolic")
            cut = len(rows)
            result[np.ix_(rows, cols)] = pair[:cut, -len(cols) :]
            if i < j < len(sets):
                result[np.ix_(cols, rows)] = pair[cut:, :cut]
    return result[:, :n] + result[:, n:]


class Kernel:
    """Assemble the pressure jump on the right side of a symmetric wing."""

    def __init__(self, wing, lat, basis, *, block=160):
        self.grid = lat.grid
        self.mapping = transfer(wing, lat, basis)
        self.area = lat.grid["A"]
        self.mach = wing.mach
        self.half_chord = wing.chord / 2
        self.block = block
        self.steady = influence(self.grid, self.mach, block=block)
        # Unit effective incidence, same mirrored half-wing reference.
        p = solve(self.steady, np.ones(len(self.area)))
        self.lift_slope = float(-np.dot(self.area * self.grid["N"][:, 2], p) / self.area.sum())
        if not 0 < self.lift_slope < 20:
            raise ValueError("Check aerodynamic orientation")

    def rhs(self, k):
        # Positive heave velocity and positive rise along the chord both
        # reduce the incidence. Solve A delta_cp = -w for each mode.
        return self.mapping.slope + (1j * k / self.half_chord) * self.mapping.control

    def sample(self, k):
        matrix = self.steady
        if k != 0:
            matrix = matrix + influence(self.grid, self.mach, k / self.half_chord, block=self.block)
        rhs = self.rhs(k)
        pressure = solve(matrix, rhs)
        if not np.linalg.norm(matrix @ pressure - rhs) < 1e-9 * max(1e-20, np.linalg.norm(rhs)):
            raise ValueError("Aerodynamic pressure residual")
        return self.mapping.load.T @ (self.area[:, None] * pressure), pressure


def generalized(wing, lat, basis, k, *, block=160, progress=None):
    """Generalized aerodynamic forces per pascal, for an exp(+i omega t) motion."""
    kernel = Kernel(wing, lat, basis, block=block)
    values = []
    for value in k:
        force, _ = kernel.sample(value)
        values.append(force)
        if progress:
            progress(float(value), force)
    return np.array(values), kernel.lift_slope
