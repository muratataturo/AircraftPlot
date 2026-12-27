"""A data-only browser/CLI interchange for a checked fluid/solid pair."""

import json
import math
import struct
from dataclasses import asdict, dataclass, fields
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

import numpy as np

from .. import euler
from ..aeroelastic import determinants
from ..rans import grid
from ..surface import Surface
from .mesh import _incidence

SCHEMA = "aero-prism/1"
LIMITS = {"job.json": 16 * 1024, "body.eg3": 16 * 1024**2, "loads.tet": 10 * 1024**2}


def digest(raw):
    return sha256(raw).hexdigest()


@dataclass(frozen=True)
class Conditions:
    mach: float = 0.35
    angle: float = 5.0
    sideslip: float = 0.0
    temperature: float = 288.15
    reynolds: float = 5000000.0
    chord: float = 0.0
    layers: int = 16
    growth: float = 1.48
    firstM: float = 0.0

    def __post_init__(self):
        for key, value in asdict(self).items():
            if type(value) not in (int, float) or not math.isfinite(value):
                raise ValueError(f"Expected a finite number for {key}")
        if (
            type(self.layers) is not int
            or not 2 <= self.layers <= 32
            or not 1 <= self.growth <= 1.8
            or not 1e-5 <= self.chord <= 1e6
            or not 1e-9 <= self.firstM <= self.chord / 50
        ):
            raise ValueError("Invalid prism resolution or reference chord")
        grid.configuration(**self.flow, length=self.chord)
        if not 0.01 <= self.scales["dynamicPa"] <= 100000:
            raise ValueError("Derived dynamic pressure outside TET4 solver range")

    @property
    def flow(self):
        return {
            "mach": self.mach,
            "angle": self.angle,
            "sideslip": self.sideslip,
            "full": True,
            "temperature": self.temperature,
            "reynolds": self.reynolds,
        }

    @property
    def scales(self):
        return grid.scales(self.mach, self.temperature, self.reynolds, length=self.chord)

    def cfg(self, g, **solver):
        return grid.configuration(
            **self.flow, area=g.area, length=self.chord, origin=g.origin.tolist(), **solver
        )

    @classmethod
    def defaults(cls, g, **options):
        if options.get("chord") is None:
            span = float(np.ptp(g.xyz[np.unique(g.faces), 1]))
            if span <= 0:
                raise ValueError("Check the wingspan")
            options["chord"] = g.area / span
        if options.get("firstM") is None:
            options["firstM"] = 22 * options["chord"] / options.get("reynolds", cls.reynolds)
        return cls(**options)


def matching(g, tetra):
    """Validate the reference solid before running an expensive flow solve."""
    if not 56 <= len(tetra) <= LIMITS["loads.tet"]:
        raise ValueError("Check solid grid size")
    magic, sha, n, ne, nt, version = struct.unpack_from("<8s32s4I", tetra)
    if (
        magic != b"AEROTET1"
        or sha != sha256(g.stl).digest()
        or version != 1
        or not 4 <= n <= 55000
        or not 1 <= ne <= 260000
        or nt != len(g.faces)
        or len(tetra) != 56 + 24 * n + 16 * ne + 12 * nt
    ):
        raise ValueError("Solid grid and flow wall do not match")
    Surface.load(g.stl, area_m2=g.area)
    x = np.frombuffer(tetra, "<f8", 3 * n, 56).reshape(n, 3)
    ix = np.frombuffer(tetra, "<u4", offset=56 + 24 * n)
    el, skin = ix[: 4 * ne].reshape(ne, 4), ix[4 * ne :].reshape(nt, 3)
    if (
        ix.max() >= n
        or not np.isfinite(x).all()
        or not np.array_equal(np.unique(el), np.arange(n))
        or not np.array_equal(x[skin].astype("f"), g.xyz[g.faces].astype("f"))
        or not np.all(determinants(x, el) > 0)
    ):
        raise ValueError("Invalid TET4 coordinates, face order or orientation")
    boundary = el[:, [[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]]].reshape(-1, 3)
    keys, sign = _incidence(np.vstack([boundary, skin[:, [0, 2, 1]]]), n)
    pos = np.sort(keys[sign])
    if not np.array_equal(pos, np.sort(keys[~sign])) or (pos[1:] == pos[:-1]).any():
        raise ValueError("Nonconforming solid or incomplete wall")
    ids = np.unique(g.faces)
    if len(np.unique(skin)) != len(ids) or len(np.unique(g.xyz[ids].astype("f"), axis=0)) != len(
        ids
    ):
        raise ValueError("Coincident wall vertices after binary STL rounding")


@dataclass(frozen=True)
class Job:
    grid: euler.Grid
    tetra: bytes
    conditions: Conditions

    def __post_init__(self):
        matching(self.grid, self.tetra)

    @property
    def metadata(self):
        return {
            "schema": SCHEMA,
            "conditions": asdict(self.conditions),
            "gridSHA256": digest(self.grid.data),
            "stlSHA256": digest(self.grid.stl),
            "tetraSHA256": digest(self.tetra),
        }

    def write(self, path):
        files = {
            "job.json": json.dumps(self.metadata, allow_nan=False).encode(),
            "body.eg3": self.grid.data,
            "loads.tet": self.tetra,
        }
        with ZipFile(path, "x") as z:
            for name, data in files.items():
                z.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)

    @classmethod
    def read(cls, path):
        if Path(path).stat().st_size > 28 * 1024**2:
            raise ValueError("Choose a RANS job under 28 MiB")
        with ZipFile(path) as z:
            if sorted(z.namelist()) != sorted(LIMITS):
                raise ValueError("Expected only job.json, body.eg3 and loads.tet")
            for item in z.infolist():
                if (
                    item.file_size > LIMITS[item.filename]
                    or item.flag_bits & 1
                    or item.compress_type not in (ZIP_STORED, ZIP_DEFLATED)
                ):
                    raise ValueError("Unsupported job member")
            data = json.loads(z.read("job.json"))
            if (
                not isinstance(data, dict)
                or not isinstance(data.get("conditions"), dict)
                or (set(data["conditions"]) != {k.name for k in fields(Conditions)})
            ):
                raise ValueError("Invalid flow conditions")
            c = Conditions(**data["conditions"])
            result = cls(euler.Grid.read(z.read("body.eg3")), z.read("loads.tet"), c)
        if data != result.metadata:
            raise ValueError("The input fingerprints or manifest do not match")
        return result
