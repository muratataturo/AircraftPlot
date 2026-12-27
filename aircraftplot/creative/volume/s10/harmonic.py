"""Harmonic vortex-ring perturbations about a deflected equilibrium.

Wake geometry follows the reference trailing edge and extends downstream
parallel to the wind. A harmonic perturbation of circulation is convected
without roll-up. The pressure combines the convective potential gradient
and its unsteady rate. See doi:10.1016/j.paerosci.2012.06.001 and
doi:10.1016/j.jfluidstructs.2020.103146 for background.
"""

from dataclasses import dataclass

import numpy as np
from scipy.linalg import solve
from scipy.sparse import bsr_matrix
from scipy.spatial.transform import Rotation

from ..flutter.modes import elastic
from ..flutter.roots import System as PK
from ..wingbox.frame import cross_matrix
from .aero import dot, influence
from .equilibrium import ABSOLUTE, RELATIVE
from .structure import masses


def frozen_mass(m0, u):
    """Reference mass in nodal body frames at zero velocity.

    Rotate each local translation to its reference frame. Use the right
    SO(3) Jacobian to map the total rotation rates to body angular rates.
    This approximates within-element variation by the nodal orientations.
    """
    r = u[:, 3:]
    a = np.linalg.norm(r, axis=1)
    b = 0.5 * np.sinc(a / (2 * np.pi)) ** 2
    c = np.full_like(a, 1.0 / 6.0)
    np.divide(1.0 - np.sinc(a / np.pi), a * a, out=c, where=a > 1e-5)
    S = cross_matrix(r)
    blocks = np.zeros((len(u), 6, 6))
    blocks[:, :3, :3] = Rotation.from_rotvec(-r).as_matrix()
    blocks[:, 3:, 3:] = np.eye(3) - b[:, None, None] * S + c[:, None, None] * (S @ S)
    I = np.arange(len(u) + 1)
    A = bsr_matrix((blocks, I[:-1], I), shape=m0.shape)
    return A.T.tocsr() @ m0 @ A.tocsr()


def tangents(system, row, q, chord, count, m0=None):
    """Structural basis at the actual load. Include the rigid-link Hessian."""
    z = system.links
    u, T = z.expand(q)
    aero = system.grid(chord)
    F, flow = aero.wind(u, row["qPa"], row["alphaDeg"])
    _, _, r, K, _ = z.evaluate(system.model, q, F)
    if np.linalg.norm(r) > max(ABSOLUTE, RELATIVE * np.linalg.norm(T.T @ F.ravel())):
        raise ValueError("A converged displacement is required")
    if m0 is None:
        m0 = masses(system.wing)[0]
    current = frozen_mass(m0, u)
    translation = np.tile(np.eye(6)[:, :3], (len(u), 1))
    original = translation.T @ (m0 @ translation)
    ratio = float(np.max(abs(translation.T @ (current @ translation) - original)) / original[0, 0])
    m = (T.T @ current @ T).tocsc()
    omega, basis = elastic(K, m, count)
    force = (m @ basis) * omega**2
    err = np.linalg.norm(K @ basis - force, axis=0) / np.linalg.norm(force, axis=0)
    ortho = float(np.max(abs(basis.T @ (m @ basis) - np.eye(count))))
    if not (np.max(err) < 1e-4 and ortho < 1e-7 and ratio < 0.001):
        raise ValueError("Check frozen mass or the tangent eigenproblem")
    return (
        u,
        flow,
        omega,
        (T @ basis).T.reshape(count, -1, 6),
        {
            "massError": ratio,
            "eigenError": float(np.max(err)),
            "orthogonality": ortho,
            "structuralHz": (omega / (2 * np.pi)).tolist(),
        },
    )


def horseshoes(target, n, te, v, stations):
    """Horseshoes starting downstream of the trailing edge, including image.

    Summing horseshoes weighted by the *changes* of the convected strength
    modifies the steady AIC only in its last chordwise column per strip.
    """

    def side(x):
        r = target[:, None] - x
        t = dot(r, v)
        d = dot(r, r)
        w = dot(n[:, None], np.cross(v, r))
        own = dot(n[:, None], np.cross(r[:, :-1], r[:, 1:]))
        g0 = dot(r[:, :-1], r[:, 1:])
        # cross(r0-sv, r1-sv) = cross(r0,r1) + s v × (r0-r1)
        for s in stations:
            length = np.sqrt(d + s * (s - 2 * t))
            a, b = length[:, :-1], length[:, 1:]
            g = g0 + s * (s - t[:, :-1] - t[:, 1:])
            front = (own - s * np.diff(w, axis=1)) * (1 / a + 1 / b) / (a * b + g)
            legs = w / (length * (length + s - t))
            yield front + np.diff(legs, axis=1)

    for a, b in zip(side(te), side(te * [1, -1, 1]), strict=True):
        yield (a - b) / (4 * np.pi)


def wake(edges, x, v, n, projection):
    """Pre-project wake coefficients to avoid repeated panel solves."""
    front = 0.75 * x[:, :-1] + 0.25 * x[:, 1:]
    back = np.concatenate([front[:, 1:], x[:, -1:]], axis=1)
    chord = np.diff(0.5 * (x[:-1] + x[1:]), axis=1)
    p = (0.5 * (front[:-1] + front[1:] + chord)).reshape(-1, 3)
    flip = np.array([1.0, -1.0, 1.0])
    A = (influence(p, n, front, back, v) - influence(p, n, front * flip, back * flip, v)) / (
        4 * np.pi
    )
    left = solve(A.T, projection.T).T
    q = (edges[1:] + edges[:-1]) / 2.0
    H = np.stack([left @ h for h in horseshoes(p, n, x[:, -1], v, q)])
    return A, H


def spacing(refinement=1, length=3.2):
    """Streamwise distances (metres), about 32 reference chords by default."""
    if not (0.4 <= length <= 10 and refinement in (1, 2, 4)):
        raise ValueError("Check wake integration")
    loc = [0.0]
    while loc[-1] < length:
        ds = min(0.034, 0.001 + 0.075 * loc[-1]) / refinement
        loc.append(min(length, loc[-1] + ds))
    return np.array(loc)


@dataclass
class GAF:
    steady: np.ndarray
    rate: np.ndarray
    convective: np.ndarray
    inertial: np.ndarray
    trailing: np.ndarray
    motion: np.ndarray
    edges: np.ndarray
    projection: np.ndarray

    def __call__(self, k):
        """Real spatial frequency k=omega/U [rad/m]. Unit dynamic pressure."""
        if not np.isfinite(k):
            raise ValueError("Invalid frequency")
        h = 1j * k
        difference = np.diff(np.exp(-h * self.edges))
        matrix = difference @ self.projection.reshape(len(difference), -1)
        ns = len(self.trailing)
        B, L0, L1 = np.split(matrix.reshape(-1, ns), [ns, ns + len(self.steady)])
        strength = solve(np.eye(ns) + B, self.trailing + h * self.motion)
        return (
            self.steady
            + h * (self.rate + self.convective)
            + h * h * self.inertial
            - (L0 + h * L1) @ strength
        )


def motion(aero, u, directions):
    """Directional derivatives of quarter-, mid- and three-quarter chord points."""
    _, j = aero.map(u)
    a = directions[:, aero.points]
    nodes = a[:, :, :3] + np.einsum("ijk,mik->mij", j, a[:, :, 3:])
    modes = len(a)
    surface = (aero.H @ nodes).reshape(modes, *aero.mesh.shape)
    mid = 0.5 * (surface[:, 1:] + surface[:, :-1])
    return [
        ((1.0 - fraction) * mid[:, :, :-1] + fraction * mid[:, :, 1:]).reshape(modes, -1, 3)
        for fraction in (0.25, 0.5, 0.75)
    ]


def kernel(aero, angle, u, flow, modes, *, refinement=1, length=3.2):
    """Condense the linearized surface pressure onto the tangent modes."""
    theta = np.deg2rad(angle)
    v = np.array([np.cos(theta), 0.0, np.sin(theta)])
    x = flow.mesh
    ns, nc = np.array(x.shape[:2]) - 1
    N = ns * nc
    n = flow.normal
    F = [dot(z, n) for z in motion(aero, u, modes)]
    quarter, center, control = F
    flattened = modes.reshape(len(modes), -1)
    steady = np.empty((len(modes), len(modes)))
    derivative = np.empty((N, len(modes)))
    for i, mode in enumerate(modes):
        dx = 1.0e-7 / max(np.max(abs(mode[:, :3])), 0.1 * np.max(abs(mode[:, 3:])))
        a, p = aero.wind(u + dx * mode, 1.0, angle)
        b, r = aero.wind(u - dx * mode, 1.0, angle)
        steady[:, i] = flattened @ ((a - b).ravel() / (2 * dx))
        derivative[:, i] = (p.circulation - r.circulation) / (2 * dx)
    # Pressure derivative with respect to circulation. Convective terms
    # are collected by applying the transposed discrete surface gradient.
    chord = np.diff(0.5 * (x[:-1] + x[1:]), axis=1)
    front = 0.75 * x[:, :-1] + 0.25 * x[:, 1:]
    span = np.diff(front, axis=0)
    dc = np.eye(nc) - np.eye(nc, k=-1)
    ds = np.gradient(np.eye(ns), axis=0)
    C = dot(np.cross(v, span).reshape(-1, 3), n)
    S = dot(np.cross(chord, v).reshape(-1, 3), n)
    grad_c = (quarter * C).reshape(-1, ns, nc) @ dc
    grad_s = ds.T @ (quarter * S).reshape(-1, ns, nc)
    L0 = 2 * (grad_c + grad_s).reshape(len(modes), N)
    L1 = 2 * center * flow.area
    # Subtract grid velocity from the convecting wind.
    g = flow.circulation.reshape(ns, nc)
    chordwise = dc @ g.T
    across = ds @ g
    surface_velocity = motion(aero, u, modes)[0]
    delta = dot(n, np.cross(surface_velocity, span.reshape(-1, 3))) * chordwise.T.ravel()
    delta += dot(n, np.cross(chord.reshape(-1, 3), surface_velocity)) * across.ravel()
    rate = L1 @ derivative - 2 * quarter @ delta.T
    edge = np.arange(nc - 1, N, nc)
    extract = np.zeros((ns, N))
    extract[np.arange(ns), edge] = 1.0
    nodes = spacing(refinement, length)
    A, table = wake(nodes, x, v, n, np.vstack([extract, L0, L1]))
    if np.max(abs(A @ flow.circulation + n @ v)) > 1e-8:
        raise ValueError("Steady pressure mismatch")
    velocity = solve(A, control.T)
    return GAF(
        steady, rate, L0 @ velocity, L1 @ velocity, derivative[edge], velocity[edge], nodes, table
    )


def frequencies(omega, gaf, row, *, intervals=24, retained=None, vectors=False, damping=0.0):
    """Continue each of the first three structural modes at fixed shape.

    Scale the aerodynamic perturbation from zero to the measured pressure.
    This homotopy is local to one equilibrium, not a physical speed sweep.
    Preserve a gap if branch correlation, interpolation or residual fails.
    """
    size = len(omega) if retained is None else retained
    if not 3 <= size <= len(omega) or intervals < 4:
        raise ValueError("Check modal truncation")
    omega = omega[:size]
    speed = row["speedMps"]
    pressure = row["qPa"]
    k = np.r_[np.linspace(0, 4, 65), np.linspace(4.125, 18.0, 112)]

    def evaluate(x):
        return gaf(x)[:size, :size]

    system = PK(omega, k, np.stack([evaluate(x) for x in k]), speed, damping=damping)
    path = np.linspace(0.0, pressure, intervals + 1)[1:]
    answers = []
    for j in range(3):
        track = system.track(0.0, system.still(j), path)
        if len(track) != len(path):
            answers.append(None)
            continue
        pole = track[-1]
        s = pole.s
        w = s.imag
        g = evaluate(w / speed)
        rhs = pressure * ((g.real + (s / w) * g.imag) @ pole.u)
        lhs = (omega**2 + s * s + 2.0 * damping * s * omega) * pole.u
        residual = np.linalg.norm(lhs - rhs) / (
            np.linalg.norm((omega**2 + abs(s) ** 2) * pole.u) + np.linalg.norm(rhs)
        )
        if not (residual < 1e-5 and pole.relative < 1e-7):
            answers.append(None)
            continue
        answers.append(
            {
                "hz": pole.hz,
                "growthPerS": float(s.real),
                "directResidual": float(residual),
                "pkResidual": pole.relative,
                "modalParticipation": (abs(pole.u) ** 2).tolist(),
                **({"vector": pole.u} if vectors else {}),
            }
        )
    for a in range(len(answers)):
        for b in range(a + 1, len(answers)):
            left, right = answers[a], answers[b]
            if left and right and abs(left["hz"] - right["hz"]) < 1.0e-6:
                answers[a] = answers[b] = None
    return answers


def analyze(system, row, q, *, chord=10, count=12, m0=None, checks=False):
    u, f, omega, p, info = tangents(system, row, q, chord, count, m0)
    aero = system.grid(chord)
    gaf = kernel(aero, row["alphaDeg"], u, f, p)
    answer = frequencies(omega, gaf, row)
    info.update(roots=answer, wakeRows=len(gaf.edges) - 1)
    if checks:
        info["fewerModes"] = frequencies(omega, gaf, row, retained=max(3, count // 2))
        finer = kernel(aero, row["alphaDeg"], u, f, p, refinement=2, length=6.4)
        info["longWake"] = frequencies(omega, finer, row)
    return info
