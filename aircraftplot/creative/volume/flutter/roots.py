"""Neutral pressure search and frequency-matched real-state p-k eigenproblems."""

from dataclasses import dataclass

import numpy as np
from scipy import linalg, optimize
from scipy.interpolate import CubicSpline
from scipy.optimize import linear_sum_assignment


@dataclass
class Pole:
    s: complex
    u: np.ndarray
    relative: float
    steps: int

    @property
    def hz(self):
        return float(self.s.imag / (2 * np.pi))

    @property
    def growth(self):
        return float(self.s.real / (2 * np.pi))


def unit(v):
    return v / np.linalg.norm(v, axis=0)


def mac(v, z):
    return np.minimum(1, np.abs(v.conj().T @ z) ** 2)


class System:
    """Mode masses are unity. Positive real part means exponential growth."""

    def __init__(self, omega, k, values, rate, *, damping=0.0):
        self.omega = np.asarray(omega, dtype=float)
        self.n = self.omega.size
        values = np.asarray(values, dtype=complex)
        self.rate = float(rate)  # omega/k = U/b
        self.k = np.asarray(k, dtype=float)
        if not (
            self.omega.ndim == self.k.ndim == 1
            and self.n > 0
            and values.shape == (self.k.size, self.n, self.n)
            and np.all(np.isfinite(self.k))
            and np.all(np.isfinite(self.omega))
            and np.all(np.isfinite(values))
            and 0 < self.rate < np.inf
            and len(self.k) >= 4
            and self.k[0] == 0
            and np.min(np.diff(k)) > 1e-9
            and np.all(self.omega > 0)
            and np.all(np.diff(self.omega) >= 0)
            and 0 <= damping <= 0.1
            and np.max(abs(values[0].imag)) < 1e-12
        ):
            raise ValueError("Check sampled forces, damping and modal frequencies")
        self.damping = float(damping)
        self.visc = 2 * damping * self.omega
        self.stiff = self.omega**2
        self.gaf = CubicSpline(k, values, axis=0, extrapolate=False)
        self.upper = self.rate * self.k[-1]

    def matrix(self, omega, pressure):
        """The real p-k state matrix at a trial angular frequency."""
        if not 0 < omega <= self.upper:
            raise ValueError("Outside the computed aerodynamic frequency range")
        g = self.gaf(omega / self.rate)
        a = np.zeros((2 * self.n, 2 * self.n))
        a[: self.n, self.n :] = np.eye(self.n)
        a[self.n :, : self.n] = pressure * g.real - np.diag(self.stiff)
        a[self.n :, self.n :] = pressure * g.imag / omega - np.diag(self.visc)
        return a

    def eig(self, omega, pressure):
        values, vectors = linalg.eig(self.matrix(omega, pressure), check_finite=False)
        keep = values.imag > 1e-8
        return values[keep], unit(vectors[: self.n, keep])

    def residual(self, s, pressure, u):
        w = s.imag
        g = self.gaf(w / self.rate)
        z = (s**2 + self.visc * s + self.stiff) * u
        a = pressure * ((g.real + (s / w) * g.imag) @ u)
        scale = np.linalg.norm((abs(s) ** 2 + self.stiff) * u) + np.linalg.norm(a)
        return float(np.linalg.norm(z - a) / scale)

    def match(self, pressure, ref, guess=None):
        """Solve Im(s)=omega; match by mode shape and complex frequency.

        A loss of branch identity or consistency leaves a gap. No root is
        reported after the iteration cap or beyond the aerodynamic table.
        """
        target = ref.s if guess is None else complex(guess)
        old = None
        omega = target.imag
        for step in range(1, 23):
            if not 1e-7 < omega <= self.upper:
                return None
            values, vectors = self.eig(omega, pressure)
            if not len(values):
                return None
            cost = 1 - mac(ref.u, vectors) + 2 * abs(values - target) / max(1, abs(target))
            j = int(np.argmin(cost))
            s = values[j]
            delta = s.imag - omega
            if abs(delta) < 2e-9 * max(1, omega):
                v = vectors[:, j]
                if s.imag > self.upper or mac(ref.u, v) < 0.60:
                    return None
                error = self.residual(s, pressure, v)
                if error > 1e-7:
                    return None
                return Pole(s, v, error, step)
            # Secant update with a bounded frequency step.
            correction = delta
            if old is not None and abs(delta - old[1]) > 1e-13:
                correction = -delta * (omega - old[0]) / (delta - old[1])
            old = (omega, delta)
            omega += np.clip(correction, -0.18 * omega, 0.18 * omega)
        return None

    def pencil(self, k):
        """At neutral stability, solve [K - w² I + i w C] u = q Q(k) u."""
        w = k * self.rate
        values, vectors = linalg.eig(
            np.diag(self.stiff - w * w + 1j * w * self.visc), self.gaf(k), check_finite=False
        )
        return values, unit(vectors)

    def refine(self, left, right, mode):
        """Bracket on imaginary pressure, selecting by complex modal overlap."""

        def state(k):
            q, u = self.pencil(k)
            pick = int(np.argmax(mac(mode, u)))
            return q[pick], u[:, pick]

        a = state(left)[0].imag
        b = state(right)[0].imag
        if not np.isfinite(a + b) or a * b > 0 or a == b:
            return None
        k = optimize.brentq(lambda x: state(x)[0].imag, left, right, xtol=2e-13, rtol=1e-13)
        pressure, v = state(k)
        q = float(pressure.real)
        if not q > 1e-4 or not abs(pressure.imag) < 1e-7 * q or not mac(mode, v) > 0.85:
            return None
        # Select a reproducible phase for the mixed oscillation.
        pivot = np.argmax(abs(v))
        v *= np.exp(-1j * np.angle(v[pivot]))
        s = 1j * (k * self.rate)
        return q, Pole(s, v, self.residual(s, q, v), 0)

    def neutral(self, maximum, *, increment=0.002):
        """Search the sampled frequency range for real, positive pressures.

        Adjacent eigenspaces are paired by MAC. A tangency or a very narrow
        interval can escape this sign-change test; repeat on a finer grid.
        """
        if not 0.0001 <= increment <= 0.05 or not maximum > 0:
            raise ValueError("Check pressure range and scan increment")
        roots = []
        last = 0.0
        previous, basis = self.pencil(0)
        for k in np.linspace(0, self.k[-1], int(np.ceil(self.k[-1] / increment)) + 1)[1:]:
            values, vectors = self.pencil(k)
            _, cols = linear_sum_assignment(1 - mac(basis, vectors))
            a, b = previous, values[cols]
            hit = (
                np.isfinite(a)
                & np.isfinite(b)
                & (a.imag != b.imag)
                & (((a.imag <= 0) & (b.imag >= 0)) | ((b.imag <= 0) & (a.imag >= 0)))
                & (np.maximum(a.real, b.real) > 0)
                & (np.minimum(a.real, b.real) < maximum)
            )
            if last > 0:
                for j in np.flatnonzero(hit):
                    answer = self.refine(last, k, basis[:, j])
                    if answer is not None and answer[0] <= maximum:
                        if answer[1].relative > 1e-7:
                            raise ValueError("Neutral residual too large")
                        roots.append(answer)
            previous, basis, last = values, vectors, k
        unique = []
        for entry in sorted(roots, key=lambda v: v[0]):
            if (
                unique
                and np.isclose(entry[0], unique[-1][0], rtol=1e-8)
                and np.isclose(entry[1].hz, unique[-1][1].hz, rtol=1e-8)
            ):
                continue
            unique.append(entry)
        return unique

    def divergence(self, maximum):
        qs = linalg.eigvals(np.diag(self.stiff), self.gaf(0).real)
        return sorted(
            float(z.real) for z in qs if 0 < z.real <= maximum and abs(z.imag) < 1e-7 * z.real
        )

    def track(self, q0, initial, pressure):
        """Continue from an identified mode in either pressure direction."""
        result = []
        prev = None
        q = float(q0)
        ref = initial
        for p in pressure:
            guess = (
                ref.s
                if prev is None or q == prev[0]
                else ref.s + (ref.s - prev[1]) * (p - q) / (q - prev[0])
            )
            answer = self.match(p, ref, guess)
            if answer is None or abs(answer.s - guess) > 0.2 * abs(ref.s):
                # One smaller continuation interval before stopping a branch.
                mid = self.match(0.5 * (p + q), ref)
                answer = self.match(p, mid) if mid is not None else None
            if (
                answer is None
                or mac(ref.u, answer.u) < 0.55
                or abs(answer.s - ref.s) > 0.3 * abs(ref.s)
            ):
                break
            result.append(answer)
            prev = (q, ref.s)
            q, ref = float(p), answer
        return result

    def still(self, index):
        f = self.omega[index]
        return Pole(
            complex(-self.damping * f, f * np.sqrt(1 - self.damping**2)),
            np.eye(self.n, dtype=complex)[:, index],
            0.0,
            0,
        )
