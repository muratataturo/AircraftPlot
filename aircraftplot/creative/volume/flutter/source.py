"""Read the nested flight dynamics input in the NASA CRM V15 archive."""

from collections import defaultdict
from dataclasses import dataclass
from hashlib import sha256
from io import BytesIO
from zipfile import ZipFile

import numpy as np

from ..wingbox import deck
from ..wingbox.deck import INCH, LBF, PSI, number

MEMBER = "CRM_V15wingbox_1_noHM/V15_Wingbox_Flutterdeck_1.zip"
DIGEST = "6ecf62fdb747d541edd87da600fdd0affa6df9933ac43995354f0fff2d3db73d"
# The source converts force-based weights using the explicit WTMASS card.
WTMASS = 0.00259
MASS = WTMASS * LBF / INCH


def fixed(raw):
    """Fixed 8- and 16-column records, including multi-line RBE3 and SET1."""
    cards = defaultdict(list)
    width = None
    for line in raw.splitlines():
        if not line.strip() or line.startswith("$"):
            continue
        kind = line[:8].strip()
        if kind not in ("", "*"):
            width = 16 if kind.endswith("*") else 8
            row = [kind.rstrip("*")]
            cards[row[0]].append(row)
        elif kind == "" and width is not None:
            # The offset record of some CBAR* entries switches back to
            # ordinary 8-character fields after its large orientation row.
            width = 8
        if width is None or (kind == "*" and width != 16):
            raise ValueError("Unexpected continuation")
        row.extend(line[i : i + width].strip() for i in range(8, 72, width))
    return cards


@dataclass
class PointMass:
    node: int
    xyz: np.ndarray
    kg: float
    attached: np.ndarray
    rotations: np.ndarray


@dataclass
class Wing:
    solid: deck.Deck
    density: dict
    devices: list
    spline: list
    panels: list
    chord: float
    mach: float
    velocity: float
    pressure: np.ndarray
    k: np.ndarray


def connectors(rows, positions, index):
    weights = {}
    for row in rows["CONM2"]:
        if int(row[3]) or any(number(s) != 0 for s in row[5:] if s):
            raise ValueError("Expected a scalar weight at its own point")
        weights[int(row[2])] = number(row[4]) * MASS
    devices = []
    for row in rows["RBE3"]:
        node = int(row[3])
        if row[4] != "123456":
            raise ValueError("Unexpected dependent degrees of freedom")
        anchors = []
        rotations = []
        k = 5
        while k < len(row) and row[k]:
            if number(row[k]) != 1 or row[k + 1] not in ("123", "123456"):
                raise ValueError("Unexpected interpolation weights")
            use = row[k + 1] == "123456"
            k += 2
            while k < len(row) and row[k].isdigit():
                anchors.append(index[int(row[k])])
                rotations.append(use)
                k += 1
        devices.append(
            PointMass(
                node, positions[node], weights.pop(node), np.array(anchors), np.array(rotations)
            )
        )
    if weights or len(devices) != 20:
        raise ValueError("Missing control surface mass")
    return devices


def structure(cards, names):
    pos = {int(r[1]): np.array([number(s) for s in r[3:6]]) * INCH for r in cards["GRID"]}
    dependent = {int(r[2]) for r in cards["CONM2"]}
    ids = np.array(sorted(set(pos) - dependent), dtype=np.int32)
    index = {int(n): j for j, n in enumerate(ids)}
    xyz = np.array([pos[n] for n in ids])
    held = np.zeros((len(ids), 6), bool)
    for row in cards["SPC1"]:
        if row[1:3] != ["1", "123"]:
            raise ValueError("Unexpected V15 support")
        nodes = (
            range(int(row[3]), int(row[5]) + 1)
            if row[4] == "THRU"
            else [int(v) for v in row[3:] if v]
        )
        for n in nodes:
            held[index[n], :3] = True
    elements = []
    for kind, n in (("CQUAD4", 4), ("CTRIA3", 3), ("CBAR", 2)):
        rows = cards[kind]
        eids = np.array([int(r[1]) for r in rows], dtype=np.int32)
        elements.append(
            deck.Elements(
                eids,
                np.array([int(r[2]) for r in rows], dtype=np.int32),
                np.array([[index[int(v)] for v in r[3 : 3 + n]] for r in rows], dtype=np.int32),
                np.array([deck.group(names[eid]) for eid in eids]),
            )
        )
    bars = cards["CBAR"]
    axes = np.array([[number(v) for v in r[5:8]] for r in bars])
    offsets = np.zeros((len(bars), 2, 3))
    for i, r in enumerate(bars):
        if len(r) > 9:
            offsets[i] = np.array([number(v or "0") for v in r[11:17]]).reshape(2, 3) * INCH
    materials = {
        int(r[1]): (number(r[2]) * PSI, number(r[3]) * PSI, number(r[4])) for r in cards["MAT1"]
    }
    rho = {int(r[1]): number(r[5]) * MASS / INCH**3 for r in cards["MAT1"]}
    shells = {int(r[1]): (int(r[2]), number(r[3]) * INCH) for r in cards["PSHELL"]}
    beams = {
        int(r[1]): (int(r[2]), number(r[3]) * INCH**2, *(number(v) * INCH**4 for v in r[4:7]))
        for r in cards["PBAR"]
    }
    if not (
        len(ids) == 10936
        and [len(e.eid) for e in elements] == [12469, 6, 14134]
        and np.array_equal(offsets[:, 0], offsets[:, 1])
        and not np.any(offsets[:, :, :2])
        and len(np.unique(np.concatenate([e.nodes.ravel() for e in elements]))) == len(ids)
    ):
        raise ValueError("Unexpected dynamic wing structure")
    solid = deck.Deck(
        ids,
        xyz,
        materials,
        shells,
        beams,
        elements,
        axes,
        offsets,
        np.zeros_like(held, float),
        held,
    )
    return solid, rho, connectors(cards, pos, index), index


def conditions(text):
    freqs = []
    tables = {}
    for line in text.splitlines():
        if line.startswith("$") or not line.strip():
            continue
        if line.startswith("MKAERO1"):
            if float(line[8:]) != 0.85:
                raise ValueError("Expected M = 0.85")
            continue
        if line.startswith("FLUTTER"):
            if "PKNL" not in line:
                raise ValueError("Expected a matched-point sweep")
            continue
        if line.startswith("FLFACT"):
            k = int(line.split(",")[1])
            tables[k] = []
            values = line.split(",")[2:]
        elif line.startswith(","):
            values = line.split(",")[1:]
        else:
            freqs.extend(float(v) for v in line.split())
            continue
        tables[k].extend(float(v) for v in values if v.strip())
    density, mach, speed = (np.array(tables[k]) for k in (1, 2, 3))
    if not (len(density) == len(mach) == len(speed) and len(set(mach)) == len(set(speed)) == 1):
        raise ValueError("Incompatible FLFACT columns")
    # AERO specifies a unit reference density in lbf*s²/in⁴. WTMASS converts
    # the structure's weight, and is not applied again to FLFACT.
    q = 0.5 * density * speed**2 * PSI
    return float(mach[0]), float(speed[0] * INCH), q, np.array(freqs)


def load(path):
    """Never execute a deck or follow its INCLUDE statements."""
    with ZipFile(path) as src:
        if src.getinfo(MEMBER).file_size != 455465:
            raise ValueError("Expected the original V15 flutter input")
        raw = src.read(MEMBER)
    if sha256(raw).hexdigest() != DIGEST:
        raise ValueError("Modified V15 flutter input")
    # The outer BDF provides member labels only. Its geometry, constraints
    # and applied loads are different and must not enter this model.
    _, names = deck.read_cards(path)
    with ZipFile(BytesIO(raw)) as z:
        src = {
            name: z.read(name + ".bdf").decode("ascii")
            for name in ("FEM_only", "sol145", "aero_cards", "spline_cards", "flutter_cards")
        }
    if "WTMASS .00259" not in src["sol145"]:
        raise ValueError("Expected the original mass convention")
    solid, density, devices, index = structure(fixed(src["FEM_only"]), names)
    spline = []
    rows = fixed(src["spline_cards"])
    for r in rows["SET1"]:
        spline.append(np.array([index[int(s)] for s in r[2:] if s]))
    aero = src["aero_cards"].splitlines()
    panels = []
    for i, line in enumerate(aero):
        if line.startswith("CAERO1"):
            row = line.split(",")
            n, m = int(row[4]), int(row[5])
            p = np.array([number(s) for s in aero[i + 1].split(",")[1:]]) * INCH
            panels.append((int(row[1]), n, m, p[:4], p[4:]))
        elif line.startswith("AERO,"):
            chord = number(line.split(",")[3]) * INCH
    if not (len(panels) == len(spline) == 3 and len(rows["SPLINE1"]) == 3):
        raise ValueError("Expected three aerodynamic patches")
    return Wing(solid, density, devices, spline, panels, chord, *conditions(src["flutter_cards"]))
