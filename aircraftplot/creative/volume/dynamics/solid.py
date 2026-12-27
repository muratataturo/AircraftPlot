"""Three-dimensional TET4 internal forces and free-body reference constraints."""

from dataclasses import dataclass

import numpy as np
from scipy import sparse

from .loads import geometry
from .pulse import check


@dataclass
class State:
    force: np.ndarray
    stress: np.ndarray
    determinant: np.ndarray
    energy: float

    def equivalent(self):
        dev = self.stress - self.stress.trace(axis1=1, axis2=2)[:, None, None] * np.eye(3) / 3
        return np.sqrt(1.5 * np.einsum("eij,eij->e", dev, dev))


def rigid_basis(xyz, masses):
    """Six columns orthonormal under the lumped mass inner product."""
    arm = xyz - np.average(xyz, axis=0, weights=masses)
    rigid = np.empty((len(xyz), 3, 6))
    rigid[:, :, :3] = np.eye(3)
    rigid[:, :, 3:] = np.cross(np.eye(3), arm[:, None, :]).transpose(0, 2, 1)
    root = np.sqrt(masses.repeat(3))[:, None]
    q, r = np.linalg.qr(root * rigid.reshape(-1, 6))
    if np.min(abs(r.diagonal())) < np.max(abs(r.diagonal())) * 1e-12:
        raise ValueError("Degenerate rigid body inertia")
    return q / root


class Body:
    """Finite-strain elastic solid constrained to six fixed reference mean axes.

    The constraints remove rigid translation and infinitesimal rigid rotation
    in the undeformed frame. This is a structural response about a reference
    pose, not a time integration of the aircraft's trajectory or attitude.
    """

    def __init__(self, mesh, result, force):
        self.xyz, self.cells, _ = geometry(mesh)
        mass, omega, _ = check(mesh, result, force)
        self.omega1 = omega[0]
        self.mass = mass.repeat(3)
        self.rigid = rigid_basis(self.xyz, mass)
        self.g = self.mass[:, None] * self.rigid
        self.load = self.balance(np.asarray(force).ravel())
        self.dofs = (3 * self.cells[:, :, None] + np.arange(3)).reshape(-1, 12)
        xyz = self.xyz[self.cells]
        edge = xyz[:, 1:] - xyz[:, :1]
        self.vol = np.linalg.det(edge) / 6
        if not (np.all(self.vol > 0) and np.isfinite(self.vol).all()):
            raise ValueError("Every tetrahedron must have positive reference volume")
        rest = np.linalg.inv(edge).transpose(0, 2, 1)
        self.grad = np.concatenate((-rest.sum(1, keepdims=True), rest), axis=1)
        young = result.summary["youngGPa"] * 1.0e9
        nu = result.summary["nu"]
        self.mu = young / (2 * (1 + nu))
        self.lam = 2 * self.mu * nu / (1 - 2 * nu)

    def constrain(self, motion):
        return motion - self.rigid @ (self.g.T @ motion)

    def balance(self, force):
        return force - self.g @ (self.rigid.T @ force)

    def stiffness(self):
        """Reference tangent used for linear integration and modified Newton."""
        size = self.mass.size
        k = sparse.csr_matrix((size, size))
        # Limit the temporary element arrays when using a larger aircraft.
        for start in range(0, len(self.cells), 20000):
            span = slice(start, start + 20000)
            grad = self.grad[span]
            vv = self.lam * np.einsum("eia,ejb->eiajb", grad, grad)
            vv += self.mu * np.einsum("eib,eja->eiajb", grad, grad)
            dot = grad @ grad.transpose(0, 2, 1)
            vv += self.mu * dot[:, :, None, :, None] * np.eye(3)[None, None, :, None, :]
            vv *= self.vol[span, None, None, None, None]
            dofs = self.dofs[span]
            rows, cols = np.broadcast_arrays(dofs[:, :, None], dofs[:, None, :])
            k += sparse.coo_matrix((vv.ravel(), (rows.ravel(), cols.ravel())), shape=k.shape)
        return k.tocsc()

    def evaluate(self, u, nonlinear):
        du = u.reshape(-1, 3)[self.cells].transpose(0, 2, 1) @ self.grad
        h = du.transpose(0, 2, 1)
        tr = du.trace(axis1=1, axis2=2)
        if nonlinear:
            # Expand J-1, B-I and the energy to avoid subtracting quantities
            # close to one in the small-amplitude linear limit.
            second = 0.5 * (tr**2 - np.einsum("eij,eji->e", du, du))
            higher = second + np.linalg.det(du)
            gap = tr + higher
            jac = 1.0 + gap
            if not np.all(jac > 0) or not np.isfinite(jac).all():
                raise ValueError("Non-positive element Jacobian during dynamic response")
            log_j = np.log1p(gap)
            tau = self.mu * (du + h + du @ h)
            tau[:, range(3), range(3)] += self.lam * log_j[:, None]
            cauchy = tau / jac[:, None, None]
            # P = J sigma F^(-T), integrated in the undeformed volume.
            nominal = tau @ np.linalg.inv(h + np.eye(3))
            energy = self.mu * (0.5 * np.einsum("eij,eij->e", du, du) - higher + (gap - log_j))
            energy += 0.5 * self.lam * log_j**2
        else:
            cauchy = self.mu * (du + h)
            cauchy[:, range(3), range(3)] += self.lam * tr[:, None]
            nominal = cauchy
            jac = np.linalg.det(du + np.eye(3))
            energy = 0.5 * np.einsum("eij,eij->e", cauchy, du)
        local = self.grad @ nominal.transpose(0, 2, 1) * self.vol[:, None, None]
        internal = np.bincount(self.dofs.ravel(), local.ravel(), minlength=self.mass.size)
        return State(internal, cauchy, jac, float(energy @ self.vol))
