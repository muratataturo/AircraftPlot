"""Six-DOF co-rotational shell and beam assembly on the public V15 mesh."""

import warnings
from collections import Counter

import numpy as np
from pyfe3d import BeamC, BeamCProbe, Quad4, Quad4Probe, Tria3R, Tria3RProbe
from pyfe3d.beamprop import BeamProp
from pyfe3d.corotational import CorotationalBeam, CorotationalShell
from pyfe3d.shellprop_utils import isotropic_plate
from scipy.sparse import bsr_matrix

from .frame import offsets


def properties(deck, shell_a=1.0, beam=1.0, shell_b=1.0, shear=1e6):
    if not all(0.25 <= z <= 4 for z in (shell_a, beam, shell_b)) or not 1 <= shear <= 1e8:
        raise ValueError("Invalid stiffness scale")
    props = {}
    for pid, (mat, t) in deck.shells.items():
        E, _, nu = deck.mat[mat]
        props[pid] = isotropic_plate(thickness=t * (shell_a if pid < 22 else shell_b), E=E, nu=nu)
    for pid, (mat, area, I1, I2, J) in deck.beams.items():
        E, G, _ = deck.mat[mat]
        p = BeamProp()
        p.A, p.Izz, p.Iyy, p.J = area, I1, I2, J
        p.E, p.G = E * beam, G * beam
        # PBAR with K1 and K2 blank neglects transverse shear compliance.
        # Penalize only transverse shear. Torsional GJ remains independent.
        p.G12 = p.G13 = G * beam * shear
        p.GJ = p.G * J
        props[pid] = p
    return props


def wrap(elem, probe, prop, x, nodes, direction=None):
    e = elem(probe)
    for k, idx in enumerate(nodes):
        setattr(e, "c" + str(k + 1), int(6 * idx))
    if direction is None:
        e.update_rotation_matrix(x)
        return CorotationalShell(e, prop, x, warping="offsets")
    e.update_rotation_matrix(*direction, x)
    return CorotationalBeam(e, prop, x)


class Blocks:
    """Finite-element graph in 6 x 6 blocks. Reuse its structure at every step."""

    def __init__(self, n, groups):
        self.n = n
        self.slots = []
        all_pairs = [(g.nodes[:, :, None] * n + g.nodes[:, None, :]).ravel() for g in groups]
        pattern = np.unique(np.concatenate(all_pairs))
        self.cols = (pattern % n).astype("i")
        self.indices = np.searchsorted(pattern, np.arange(n + 1) * n).astype("i")
        for g, p in zip(groups, all_pairs, strict=True):
            z = g.nodes.shape[1]
            self.slots.append(np.searchsorted(pattern, p).astype("i").reshape(-1, z, z))

    def sparse(self, values):
        v = bsr_matrix((values, self.cols, self.indices), shape=(6 * self.n,) * 2).tocsr()
        v.eliminate_zeros()
        return v


class Model:
    def __init__(self, deck, *, section_properties=None, **scales):
        self.deck = deck
        self.graph = Blocks(len(deck.x), deck.elements)
        bars = deck.elements[-1]
        self.beam_indices = bars.nodes.copy()
        self.moved = np.flatnonzero(np.any(deck.offsets != 0.0, axis=(1, 2)))
        aliases = bars.nodes[self.moved]
        self.ends = aliases
        self.w = deck.offsets[self.moved]
        self.beam_indices[self.moved] = np.arange(aliases.size).reshape(-1, 2) + len(deck.x)
        self.x = np.concatenate((deck.x, (deck.x[aliases] + self.w).reshape(-1, 3))).ravel()
        if section_properties is not None and scales:
            raise ValueError("Choose section properties or stiffness scales")
        self.props = (
            properties(deck, **scales) if section_properties is None else section_properties
        )
        self.elements = []
        self.warnings = Counter()
        types = [(Quad4, Quad4Probe()), (Tria3R, Tria3RProbe()), (BeamC, BeamCProbe())]
        self.warp = 0.0
        with warnings.catch_warnings(record=True) as log:
            warnings.simplefilter("always")
            for g, (cls, probe) in zip(deck.elements, types, strict=True):
                group = []
                self.elements.append(group)
                bar = cls is BeamC
                for i, pid in enumerate(g.prop):
                    nodes = self.beam_indices[i] if bar else g.nodes[i]
                    wrapper = wrap(
                        cls,
                        probe,
                        self.props[pid],
                        self.x,
                        nodes,
                        deck.axes[i] if bar else None,
                    )
                    if not np.isfinite(wrapper.Ke).all():
                        raise ValueError(f"Invalid stiffness for element {g.eid[i]}")
                    if not bar:
                        self.warp = max(self.warp, wrapper.warp_ratio)
                    group.append(wrapper)
            for warning in log:
                self.warnings[str(warning.message).split(",")[0]] += 1

    def state(self, u):
        active = u[self.ends].copy()
        delta, jac = offsets(active[:, :, 3:], self.w)
        active[:, :, :3] += delta
        extended = np.concatenate((u.ravel(), active.ravel()))
        return extended, jac

    def assemble(self, u, tangent=True):
        if u.shape != self.deck.force.shape or not np.isfinite(u).all():
            raise ValueError("Invalid wingbox displacement")
        extended, jac = self.state(u)
        f = np.zeros_like(u)
        if tangent:
            blocks = np.zeros((len(self.graph.cols), 6, 6))
        for ig, group in enumerate(self.elements):
            g = self.deck.elements[ig]
            n = g.nodes.shape[1]
            for start in range(0, len(group), 1024):
                end = min(start + 1024, len(group))
                fg = np.empty((end - start, n * 6))
                if tangent:
                    kg = np.empty((end - start, n * 6, n * 6))
                for i, e in enumerate(group[start:end]):
                    if tangent:
                        force, material, geometric = e.evaluate(extended)
                        fg[i] = force
                        kg[i] = material + geometric
                    else:
                        fg[i] = e.evaluate(extended, tangent=False)
                if n == 2:
                    lower, upper = np.searchsorted(self.moved, [start, end])
                    indices = self.moved[lower:upper] - start
                    if len(indices):
                        tr = np.tile(np.eye(12), (len(indices), 1, 1))
                        tr[:, :3, 3:6] = jac[lower:upper, 0]
                        tr[:, 6:9, 9:] = jac[lower:upper, 1]
                        ft = fg[indices]
                        fg[indices] = np.einsum("ni,nij->nj", ft, tr)
                        if tangent:
                            kh = tr.swapaxes(1, 2) @ kg[indices] @ tr
                            h = offsets(
                                u[self.ends[lower:upper], 3:],
                                self.w[lower:upper],
                                ft.reshape(-1, 2, 6)[:, :, :3],
                            )
                            kh[:, 3:6, 3:6] += h[:, 0]
                            kh[:, 9:, 9:] += h[:, 1]
                            kg[indices] = kh
                np.add.at(f, g.nodes[start:end], fg.reshape(-1, n, 6))
                if tangent:
                    np.add.at(
                        blocks,
                        self.graph.slots[ig][start:end],
                        kg.reshape(-1, n, 6, n, 6).transpose(0, 1, 3, 2, 4),
                    )
        if not np.isfinite(f).all() or (tangent and not np.isfinite(blocks).all()):
            raise ValueError("Invalid element frame in nonlinear analysis")
        if tangent:
            return f, self.graph.sparse(blocks)
        return f
