"""Structural model for Revivo & Raveh's two S10 configurations.

Read only the pinned, bundled Nastran data. No general BDF input, no
execution of deck instructions. All dimensions are SI. Six physical
components per grid point, with total rotation vectors in radians.
"""

from dataclasses import dataclass, field, replace
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from scipy import sparse

from ..flutter import mass
from ..wingbox import frame, shell
from ..wingbox.deck import Deck, Elements, number, split

DATA = Path(__file__).with_name("data")
SOURCE = "https://doi.org/10.5281/zenodo.19114860"
PAPER = "https://doi.org/10.2514/1.J066240"
DIGEST = "867fa826c87f60e3bf3a479bde2b8430aa636f4d7727761d26f36afd11101fda"
SPAR = 100003
FILM = 10011
BASE_MM = 2.25


def cards(key):
    if key not in ("LE", "TE"):
        raise ValueError("Select LE or TE tip instrumentation")
    raw = (DATA / "Nastran_FE_models_S10.zip").read_bytes()
    if sha256(raw).hexdigest() != DIGEST:
        raise ValueError("The S10 model archive has changed")
    with ZipFile(BytesIO(raw)) as z:
        lines = z.read(f"S10_{key}.nas").decode("ascii").splitlines()
    counts = {
        "GRID": 6975,
        "MAT1": 5,
        "PSHELL": 6,
        "CQUAD4": 6710,
        "CTRIA3": 168,
        "CBEAM": 971,
        "PBEAM": 25,
        "CONM2": 318,
        "RBE2": 136,
        "SPC1": 1,
        "SET1": 1,
        "CAERO1": 1,
        "SPLINE1": 1,
        "AERO": 1,
    }
    result = {name: [] for name in counts}
    for i, line in enumerate(lines):
        name = line[:8].strip()
        if name not in result:
            continue
        row = split(line)
        while lines[i][72:].strip().startswith("+") and lines[i + 1].startswith("+"):
            i += 1
            row += split(lines[i])[1:]
        result[name].append(row)
    if any(len(result[k]) != count for k, count in counts.items()):
        raise ValueError("Incomplete S10 input")
    return result


@dataclass
class Wing:
    solid: Deck
    density: dict
    kshear: dict
    master: np.ndarray
    slave: np.ndarray
    masses: list
    aero: np.ndarray
    points: np.ndarray
    key: str
    spar_mm: float
    devices: list = field(default_factory=list)


def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def deck(key="TE", spar_mm=BASE_MM):
    if not 1.8 <= spar_mm <= 3.2:
        raise ValueError("Use 1.8 to 3.2 mm for S10 spar studies")
    c = cards(key)
    ids = np.array([int(row[1]) for row in c["GRID"]])
    number_of = {j: i for i, j in enumerate(ids)}

    def idx(n):
        return number_of[int(n)]

    x = np.array([[number(z) for z in row[3:6]] for row in c["GRID"]])
    mat = {int(r[1]): tuple(map(number, r[2:5])) for r in c["MAT1"]}
    rho = {int(r[1]): number(r[5]) for r in c["MAT1"]}
    shells = {int(r[1]): (int(r[2]), number(r[3])) for r in c["PSHELL"]}
    shells[SPAR] = (shells[SPAR][0], spar_mm * 1.0e-3)
    beams = {int(r[1]): (int(r[2]), *map(number, (*r[3:6], r[7]))) for r in c["PBEAM"]}
    kshear = {int(r[1]): (number(r[25]), number(r[26])) for r in c["PBEAM"]}
    groups = []
    for name, n in (("CQUAD4", 4), ("CTRIA3", 3), ("CBEAM", 2)):
        rows = c[name]
        groups.append(
            Elements(
                np.array([int(r[1]) for r in rows]),
                np.array([int(r[2]) for r in rows]),
                np.array([[idx(k) for k in r[3 : 3 + n]] for r in rows]),
                np.zeros(len(rows), dtype=int),
            )
        )
    axes = np.array([[number(z) for z in r[5:8]] for r in c["CBEAM"]])
    # N1A and N2A are the same at both ends. Keep torsion and shear distinct.
    offset = {
        int(r[1]): [number(r[j]) for j in (37, 38)] if len(r) > 33 else [0, 0] for r in c["PBEAM"]
    }
    bar = groups[-1]
    u = unit(x[bar.nodes[:, 1]] - x[bar.nodes[:, 0]])
    w = unit(np.cross(u, axes))
    v = np.cross(w, u)
    a = np.array([offset[i] for i in bar.prop])
    arms = np.repeat((v * a[:, :1] + w * a[:, 1:])[:, None, :], 2, axis=1)

    held = np.zeros((len(ids), 6), dtype=bool)
    held[idx(c["SPC1"][0][3])] = True
    d = Deck(ids, x, mat, shells, beams, groups, axes, arms, np.zeros((len(x), 6)), held)
    master = []
    slave = []
    for r in c["RBE2"]:
        for z in r[4:]:
            if z:
                master.append(idx(r[2]))
                slave.append(idx(z))
    masses = []
    for r in c["CONM2"]:
        inertia = np.zeros((3, 3))
        if len(r) > 9:
            a, b, j, k, l, m = map(number, r[9:15])
            inertia = np.array([[a, -b, -k], [-b, j, -l], [-k, -l, m]])
        masses.append((idx(r[2]), number(r[4]), np.array([number(z) for z in r[5:8]]), inertia))
    chart = c["CAERO1"][0]
    return Wing(
        solid=d,
        spar_mm=spar_mm,
        density=rho,
        kshear=kshear,
        master=np.array(master),
        slave=np.array(slave),
        masses=masses,
        aero=np.array([number(t) for t in chart[9:17]]).reshape(2, 4),
        points=np.array([idx(z) for z in c["SET1"][0][2:] if z]),
        key=key,
    )


def structure(wing):
    d = wing.solid
    props = shell.properties(d, shear=1)
    for pid, (k1, k2) in wing.kshear.items():
        props[pid].G12 *= k1
        props[pid].G13 *= k2
    return shell.Model(d, section_properties=props)


class Constraints:
    """Exact 6-component RBE2 and fixed root, parameterized by rotation vectors."""

    def __init__(self, wing):
        d = wing.solid
        n = len(d.x)
        self.parent = wing.master
        self.target = wing.slave
        self.arm = d.x[self.target] - d.x[self.parent]
        if (
            len(np.unique(self.target)) != len(self.target)
            or np.intersect1d(self.parent, self.target).size
        ):
            raise ValueError("Non-independent rigid link set")
        self.root = np.where(d.held[:, 0])[0][0]
        block = np.ones(n, dtype=bool)
        block[self.root] = False
        block[self.target] = False
        self.free = np.where(block)[0]
        self.n = n
        origins = np.arange(n)
        origins[self.target] = self.parent
        self.positions = origins
        self.cols = (origins[:, None] * 6 + np.arange(6)).ravel()
        self.movable = (self.free[:, None] * 6 + np.arange(6)).ravel()
        self.reduced = 6 * len(self.free)
        self.shape = (len(self.free), 6)

    def expand(self, q):
        b = np.zeros((self.n, 6))
        b[self.free] = q.reshape(-1, 6)
        u = b[self.positions].copy()
        dx, j = frame.offsets(u[self.target, 3:], self.arm)
        u[self.target, :3] += dx
        i = 6 * self.target[:, None, None] + np.arange(3)[:, None]
        k = 6 * self.parent[:, None, None] + np.arange(3, 6)[None, :]
        m, n = np.broadcast_arrays(i, k)
        a = sparse.coo_matrix(
            (
                np.concatenate([np.ones(6 * self.n), j.ravel()]),
                (np.r_[np.arange(6 * self.n), m.ravel()], np.r_[self.cols, n.ravel()]),
            ),
            shape=(6 * self.n,) * 2,
        ).tocsr()
        return u, a[:, self.movable]

    def geometric(self, u, residual):
        h = frame.offsets(u[self.target, 3:], self.arm, residual[self.target, :3])
        i = 6 * self.parent[:, None, None] + np.arange(3, 6)[:, None]
        j = 6 * self.parent[:, None, None] + np.arange(3, 6)[None, :]
        m, n = np.broadcast_arrays(i, j)
        a = sparse.coo_matrix((h.ravel(), (m.ravel(), n.ravel())), shape=(6 * self.n,) * 2).tocsr()
        return a[self.movable][:, self.movable]

    def evaluate(self, model, q, F=None, tangent=True):
        u, t = self.expand(q)
        result = model.assemble(u, tangent=tangent)
        f, k = result if tangent else (result, None)
        residual = f if F is None else f - F
        r = t.T @ residual.ravel()
        if tangent:
            a = (t.T @ k @ t + self.geometric(u, residual)).tocsc()
            a.eliminate_zeros()
            return u, t, r, a, residual
        return u, t, r, None, residual


def masses(wing):
    m0 = wing.solid
    # M1 and M2 are zero in both decks. Neutral-axis offsets affect stiffness.
    source = replace(wing, solid=replace(m0, offsets=np.zeros_like(m0.offsets)))
    M, _, stats = mass.assemble(source)
    blocks = np.zeros((len(m0.x), 6, 6))
    for i, m, offset, inertia in wing.masses:
        a = np.eye(6)
        a[:3, 3:] = -frame.cross_matrix(offset)
        v = np.eye(6) * m
        v[3:, 3:] = inertia
        blocks[i] += a.T @ v @ a
    lump = sparse.bsr_matrix(
        (blocks, np.arange(len(m0.x)), np.arange(len(m0.x) + 1)), shape=M.shape
    )
    stats["pointKg"] = sum(k[1] for k in wing.masses)
    stats["totalKg"] += stats["pointKg"]
    M = (M + lump).tocsr()
    M.eliminate_zeros()
    R = np.tile(np.eye(6)[:, :3], (len(m0.x), 1))
    if not np.allclose(R.T @ (M @ R), stats["totalKg"] * np.eye(3), rtol=0, atol=1e-10):
        raise ValueError("Mass does not reproduce rigid translation")
    return M, stats
