"""Reader for the single public NASA V15 wingbox. Not a general BDF interpreter.

This importer recognizes the original member by digest before reading any data.
Only static subcase 2, with translational constraints and explicit nodal forces,
is supported. No OptiStruct, Nastran or HyperMesh program is used or executed.
"""

import re
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

import numpy as np

SOURCE = "https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/2014/01/CRM_V15wingbox_1_noHM.zip"
MEMBER = "CRM_V15wingbox_1_noHM/CRM_V15_wingbox_1.bdf"
DIGEST = "e5e99191830b2cf41e57aed886da1a51f69393c0cefaac1866d568a4cd7d8a13"
INCH = 0.0254
LBF = 0.45359237 * 9.80665
PSI = LBF / INCH**2
SIZES = {
    "GRID": 13878,
    "CTRIA3": 6,
    "CQUAD4": 21349,
    "CBAR": 14134,
    "PBAR": 6,
    "PSHELL": 12,
    "MAT1": 2,
    "RBE3": 20,
    "CONM2": 20,
    "SPC": 196,
    "FORCE": 12238,
}
GROUPS = ("skin", "spars", "ribs", "webs", "other", "stringers", "ribCaps", "stiffeners")


def number(s):
    return float(re.sub(r"(?<=[\d.])([+-]\d+)$", r"e\1", s))


def split(line, end=72):
    return [line[k : k + 8].strip() for k in range(0, end, 8)]


def read_cards(path):
    path = Path(path)
    if path.suffix.lower() == ".zip":
        with ZipFile(path) as z:
            if z.getinfo(MEMBER).file_size != 5405709:
                raise ValueError("Unexpected member size")
            raw = z.read(MEMBER)
    else:
        with path.open("rb") as f:
            raw = f.read(5405710)
    if sha256(raw).hexdigest() != DIGEST:
        raise ValueError("Use the unmodified NASA CRM V15 wingbox ZIP or its original BDF member")
    lines = raw.decode("ascii").splitlines()
    cards = {k: [] for k in SIZES}
    labels = {}
    components = {}
    for i, line in enumerate(lines):
        key = line[:8].strip()
        if key in cards:
            row = split(line)
            if line[72:].strip() == "+":
                row.extend(split(lines[i + 1])[1:])
            cards[key].append(row)
        elif line.startswith("$HMNAME COMP"):
            header, name, _ = line.split('"')
            labels[int(header.split()[-1])] = name
        elif line.startswith("$HMMOVE"):
            group = int(line.split()[1])
            ids = []
            j = i + 1
            while lines[j].startswith("$ ") and lines[j][1:].strip():
                ids.extend(split(lines[j], 80)[1:])
                j += 1
            last = None
            stretch = False
            for s in ids:
                if not s:
                    continue
                if s == "THRU":
                    stretch = True
                    continue
                end = int(s)
                if stretch:
                    for n in range(last + 1, end):
                        components[n] = group
                components[end] = group
                last = end
                stretch = False
    if {k: len(v) for k, v in cards.items()} != SIZES:
        raise ValueError("Unexpected V15 card inventory")
    return cards, {k: labels[v] for k, v in components.items()}


def group(name):
    for prefix, label in [
        ("CRM_skins", "skin"),
        ("CRM_spars", "spars"),
        ("CRM_ribs", "ribs"),
        ("Stringers_chordal", "webs"),
        ("Stringers_Z", "stringers"),
        ("RibCaps", "ribCaps"),
        ("RIBStiffener", "stiffeners"),
        ("lvl", "other"),
    ]:
        if name.startswith(prefix):
            return GROUPS.index(label)
    raise ValueError("Unrecognized V15 component")


@dataclass
class Elements:
    eid: np.ndarray
    prop: np.ndarray
    nodes: np.ndarray
    category: np.ndarray


@dataclass
class Deck:
    ids: np.ndarray
    x: np.ndarray
    mat: dict
    shells: dict
    beams: dict
    elements: list
    axes: np.ndarray
    offsets: np.ndarray
    force: np.ndarray
    held: np.ndarray


def load(path):
    cards, names = read_cards(path)
    masses = {r[2] for r in cards["CONM2"]}
    active = {
        v
        for key, n in (("CQUAD4", 4), ("CTRIA3", 3), ("CBAR", 2))
        for r in cards[key]
        for v in r[3 : 3 + n]
    }
    if not (
        masses == {r[3] for r in cards["RBE3"]}
        and len(masses) == 20
        and len(active) == 13858
        and not (masses & active)
    ):
        raise ValueError("Unexpected rigid or concentrated mass connectivity")
    # Mass-only dependent nodes are neither restrained nor externally loaded.
    raw = {int(r[1]): [number(k) for k in r[3:6]] for r in cards["GRID"] if r[1] in active}
    ids = np.array(sorted(raw), dtype=np.int32)
    idx = {str(v): k for k, v in enumerate(ids)}
    x = np.array([raw[k] for k in ids]) * INCH
    force = np.zeros((len(x), 6))
    for r in cards["FORCE"]:
        if r[1] != "3" or r[3] != "0":
            raise ValueError("Unexpected load")
        force[idx[r[2]], :3] += number(r[4]) * LBF * np.array([number(a) for a in r[5:8]])
    held = np.zeros_like(force, dtype=bool)
    for r in cards["SPC"]:
        if r[1] != "2" or number(r[4]) != 0 or r[3] not in ("3", "123"):
            raise ValueError("Unexpected constraint")
        for axis in r[3]:
            held[idx[r[2]], int(axis) - 1] = True
    elements = []
    for key, n in (("CQUAD4", 4), ("CTRIA3", 3), ("CBAR", 2)):
        rows = cards[key]
        elements.append(
            Elements(
                np.array([int(r[1]) for r in rows], dtype=np.int32),
                np.array([int(r[2]) for r in rows], dtype=np.int32),
                np.array([[idx[v] for v in r[3 : 3 + n]] for r in rows], dtype=np.int32),
                np.array([group(names[int(r[1])]) for r in rows], dtype=np.int32),
            )
        )
    bars = cards["CBAR"]
    axes = np.array([[number(v) for v in r[5:8]] for r in bars])
    offsets = (
        np.array(
            [[number(v) for v in r[11:17]] if len(r) > 9 else [0.0] * 6 for r in bars]
        ).reshape(-1, 2, 3)
        * INCH
    )
    if not np.array_equal(offsets[:, 0], offsets[:, 1]) or np.any(offsets[:, :, :2]):
        raise ValueError("Unexpected CBAR offsets")
    materials = {
        int(r[1]): (number(r[2]) * PSI, number(r[3]) * PSI, number(r[4])) for r in cards["MAT1"]
    }
    shells = {int(r[1]): (int(r[2]), number(r[3]) * INCH) for r in cards["PSHELL"]}
    beams = {
        int(r[1]): (int(r[2]), number(r[3]) * INCH**2, *(number(v) * INCH**4 for v in r[4:7]))
        for r in cards["PBAR"]
    }
    return Deck(ids, x, materials, shells, beams, elements, axes, offsets, force, held)
