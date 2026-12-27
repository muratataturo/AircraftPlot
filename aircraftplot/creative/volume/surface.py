"""Local closed STL studies. The session JSON never stores a path or mesh bytes."""

import re
import struct
from array import array
from collections import Counter
from dataclasses import dataclass
from hashlib import sha256
from math import isfinite
from pathlib import Path

MODEL_SCHEMA = "aero-surface/1"
UNITS = {"m": 1, "mm": 0.001, "cm": 0.01, "in": 0.0254, "ft": 0.3048}
LIMIT = 32 * 1024 * 1024
MAX_FACETS = 150_000
NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[Ee][+-]?[0-9]+)?")


def ascii_facets(raw):
    """Read ordinary ASCII STL with one keyword per line. Ignore facet normals."""
    try:
        lines = iter(x.strip() for x in raw.decode("utf-8-sig").splitlines() if x.strip())
        first = next(lines)
        if first.split()[0].lower() != "solid":
            raise ValueError
        for line in lines:
            parts = line.lower().split()
            if parts[0] == "endsolid":
                if next(lines, None) is not None:
                    raise ValueError
                return
            if len(parts) != 5 or parts[:2] != ["facet", "normal"]:
                raise ValueError
            if next(lines).lower().split() != ["outer", "loop"]:
                raise ValueError
            coords = []
            for _ in range(3):
                parts = next(lines).lower().split()
                if (
                    len(parts) != 4
                    or parts[0] != "vertex"
                    or not all(NUMBER.fullmatch(v) for v in parts[1:])
                ):
                    raise ValueError
                coords.extend(float(v) for v in parts[1:])
            if next(lines).lower() != "endloop" or next(lines).lower() != "endfacet":
                raise ValueError
            yield struct.unpack("<9f", struct.pack("<9f", *coords))
    except (StopIteration, ValueError, UnicodeError, OverflowError, struct.error) as exc:
        raise ValueError("Invalid ASCII or binary STL") from exc
    raise ValueError("Missing endsolid in STL")


def records(raw):
    if len(raw) >= 84:
        (count,) = struct.unpack_from("<I", raw, 80)
        if 84 + 50 * count == len(raw):
            return struct.iter_unpack("<12x9f2x", memoryview(raw)[84:])
    return ascii_facets(raw)


def read_facets(raw, scale):
    """Check finite 3D coordinates and edge incidence. No orientation is assumed."""
    triangles = array("d")
    vertices = {}
    edges = Counter()
    low = [1e30] * 3
    high = [-1e30] * 3
    for index, row in enumerate(records(raw)):
        if index >= MAX_FACETS:
            raise ValueError("STL exceeds 150,000 triangles")
        points = [tuple(x * scale for x in row[j : j + 3]) for j in (0, 3, 6)]
        ids = []
        for point in points:
            ids.append(vertices.setdefault(point, len(vertices)))
            for i, x in enumerate(point):
                if not abs(x) < 100000:
                    raise ValueError("STL coordinates must be finite and below 100 km in magnitude")
                low[i] = min(low[i], x)
                high[i] = max(high[i], x)
            triangles.extend(point)
        triangles.append(1)
        a, b, c = points
        u = [b[i] - a[i] for i in range(3)]
        w = [c[i] - a[i] for i in range(3)]
        if not any(u[i] * w[(i + 1) % 3] - u[(i + 1) % 3] * w[i] for i in range(3)):
            raise ValueError("Degenerate STL triangle")
        for i, p in enumerate(ids):
            q = ids[(i + 1) % 3]
            edges[min(p, q), max(p, q)] += 1
    if len(triangles) < 40 or min(b - a for a, b in zip(low, high, strict=True)) <= 1e-8:
        raise ValueError("STL must enclose a three-dimensional region")
    if any(x != 2 for x in edges.values()):
        raise ValueError("STL is open or has non-manifold edges")
    return triangles


PRESSURE_SCHEMA = "aero-pressure/1"
TRACTION_SCHEMA = "aero-traction/1"
VISCOUS_SCHEMA = "aero-viscous/1"
VISCOUS_FSI_SCHEMA = "aero-viscous-fsi/1"
DISPLACED_SCHEMA = "aero-displaced/1"
EULER_METHODS = ("roe-mirror", "roe-projected", "roe-limited")
EULER_FIELDS = {
    "relative": (0, 1e-6),
    "massError": (0, 1e-5),
    "energyError": (0, 1e-5),
    "momentumError": (0, 1e-5),
    "pressureGap": (0, 1e6),
}
TRACTION_FIELDS = {"logNu": (-50, 6), "reynolds": (1e6, 3e7)}
PRESSURE_FIELDS = {
    "mach": (0.01, 2),
    "angle": (-20, 20),
    "sideslip": (-15, 15),
    "logRho": (-50, 6),
    "iterations": (1, 1000000),
    "cells": (1, 1000000000),
    "dynamicPa": (0.01, 1e6),
}


def check_pressure(profile, count):
    if not isinstance(profile, dict) or "schema" not in profile:
        raise ValueError("Invalid external pressure field")
    fields = PRESSURE_FIELDS
    base = {"schema", "solver", "cp"}
    if profile.get("schema") in (TRACTION_SCHEMA, VISCOUS_SCHEMA, VISCOUS_FSI_SCHEMA):
        fields = fields | TRACTION_FIELDS
        if profile["schema"] != TRACTION_SCHEMA:
            base.add("normalViscous")
            if profile.get("domain") != "full":
                raise ValueError("Full viscous data require a full-span grid")
            if profile["schema"] == VISCOUS_FSI_SCHEMA:
                base.add("motionM")
        if profile.get("domain") == "full":
            base.add("domain")
            fields["sideslip"] = (-10, 10)
        if (
            profile.get("solver") != "SU2 RANS"
            or profile.get("method") != "jst-sa"
            or set(profile) != set(fields) | base | {"vectors", "method"}
            or ("domain" not in base and profile.get("sideslip") != 0)
        ):
            raise ValueError("Invalid external traction field")
        values = profile["vectors"]
        if not isinstance(values, list) or not 0 < len(values) <= count * 9 or len(values) % 9:
            raise ValueError("Invalid traction data")
        for key, bound in (("normalViscous", 1e6), ("motionM", 1e4)):
            if key in base:
                series = profile[key]
                if (
                    not isinstance(series, list)
                    or len(series) * 3 != len(values)
                    or any(type(v) not in (int, float) or not -bound <= v <= bound for v in series)
                ):
                    raise ValueError(f"Invalid wall data {key}")
        previous = -1
        for i in range(0, len(values), 9):
            j = values[i]
            if (
                type(j) not in (int, float)
                or not previous < j < count
                or int(j) != j
                or any(
                    type(x) not in (int, float) or not -1e6 <= x <= 1e6
                    for x in values[i + 1 : i + 9]
                )
                or min(values[i + 7 : i + 9]) < 0
            ):
                raise ValueError("Invalid traction vector or wall field")
            previous = j
    elif profile.get("solver") == "Euler 3D":
        fields = fields | EULER_FIELDS
        extra = {"method"}
        if profile.get("schema") == DISPLACED_SCHEMA:
            motion = profile.get("motionM")
            if (
                not isinstance(motion, list)
                or not 0 < len(motion) <= count * 3
                or len(motion) % 3
                or any(type(x) not in (int, float) or not -1e4 <= x <= 1e4 for x in motion)
            ):
                raise ValueError("Invalid local Euler wall motion")
            extra.add("motionM")
        if (
            profile.get("schema") not in (PRESSURE_SCHEMA, DISPLACED_SCHEMA)
            or profile.get("method") not in EULER_METHODS
            or set(profile) != set(fields) | base | extra
            or (profile["method"] != "roe-projected" and profile["pressureGap"] != 0)
        ):
            raise ValueError("Invalid local Euler pressure field")
    elif profile.get("schema") == DISPLACED_SCHEMA:
        motion = profile.get("motionM")
        if (
            profile.get("solver") != "SU2 Euler"
            or profile.get("method") != "roe-muscl"
            or set(profile) != set(fields) | base | {"motionM", "method"}
            or not isinstance(motion, list)
            or not 0 < len(motion) <= count * 3
            or len(motion) % 3
            or any(type(x) not in (int, float) or not -1e4 <= x <= 1e4 for x in motion)
        ):
            raise ValueError("Invalid displaced Euler wall")
    elif (
        profile.get("schema") != PRESSURE_SCHEMA
        or profile.get("solver") != "SU2 Euler"
        or ("method" in profile and profile["method"] != "roe-muscl")
        or set(profile) - {"method"} != set(fields) | base
    ):
        raise ValueError("Invalid external pressure field")
    for k, (low, high) in fields.items():
        value = profile[k]
        if (
            type(value) not in (int, float)
            or not low <= value <= high
            or (k in ("iterations", "cells") and int(value) != value)
        ):
            raise ValueError(f"Invalid pressure metadata {k}")
    cp = profile["cp"]
    if (
        not isinstance(cp, list)
        or len(cp) != count
        or any(type(x) not in (int, float) or not -100 <= x <= 100 for x in cp)
    ):
        raise ValueError("Provide one finite pressure coefficient per triangle corner")
    return profile


@dataclass(frozen=True)
class Surface:
    """Closed triangle soup in x-aft, y-starboard, z-up coordinates, in metres."""

    triangles: array
    digest: str
    unit: str
    mass_kg: float
    area_m2: float
    pressure: dict | None = None
    tetra: bytes | None = None

    def metadata(self):
        return {
            "sha256": self.digest,
            "unit": self.unit,
            "massKg": self.mass_kg,
            "areaM2": self.area_m2,
        }

    @classmethod
    def load(
        cls,
        file,
        *,
        unit="m",
        mass_kg=0,
        area_m2=0,
        expected=None,
        pressure=None,
        tetra=None,
        expected_tetra=None,
    ):
        """Pass a path or STL bytes. Zero area selects the projected frontal area."""
        for value in (mass_kg, area_m2):
            if type(value) not in (float, int) or not 0 <= value <= 1e7 or not isfinite(value):
                raise ValueError("Mass and reference area must be finite values in 0..10000000")
        if not isinstance(unit, str) or unit not in UNITS:
            raise ValueError("Unknown STL length unit")
        if isinstance(file, bytes):
            raw = file
        else:
            with Path(file).open("rb") as handle:
                raw = handle.read(LIMIT + 1)
        if not raw or len(raw) > LIMIT:
            raise ValueError("Choose a non-empty STL file up to 32 MiB")
        digest = sha256(raw).hexdigest()
        if expected is not None and digest != expected:
            raise ValueError("STL digest mismatch. Provide the original file.")
        triangles = read_facets(raw, UNITS[unit])
        if pressure is not None:
            if not expected or area_m2 <= 0 or unit != "m":
                raise ValueError(
                    "A mapped pressure requires the matching STL in metres and a positive reference area"
                )
            check_pressure(pressure, 3 * (len(triangles) // 10))
            if "vectors" in pressure or "motionM" in pressure:
                unique = {}
                for j in range(3 * (len(triangles) // 10)):
                    offset = j // 3 * 10 + j % 3 * 3
                    unique.setdefault(tuple(triangles[offset : offset + 3]), j)
                if "motionM" in pressure and len(pressure["motionM"]) != 3 * len(unique):
                    raise ValueError("Require one CFD displacement per distinct STL vertex")
                if "vectors" in pressure and list(unique.values()) != pressure["vectors"][::9]:
                    raise ValueError("Require one traction per distinct STL vertex")
        if tetra is not None:
            if unit != "m" or (not pressure and not expected_tetra):
                raise ValueError("Use metres and supply the TET digest for a thermal response")
            if not isinstance(tetra, bytes):
                with Path(tetra).open("rb") as f:
                    tetra = f.read(10 * 1024**2 + 1)
            if (
                len(tetra) < 56
                or len(tetra) > 10 * 1024**2
                or tetra[:8] != b"AEROTET1"
                or tetra[8:40].hex() != digest
            ):
                raise ValueError("TET mesh does not match the STL")
            n, e, t, version = struct.unpack_from("<4I", tetra, 40)
            if (
                t != len(triangles) // 10
                or not 4 <= n <= 55000
                or not 1 <= e <= 260000
                or version != 1
                or len(tetra) != 56 + 24 * n + 16 * e + 12 * t
            ):
                raise ValueError("Invalid TET mesh")
            if expected_tetra and sha256(tetra).hexdigest() != expected_tetra:
                raise ValueError("TET file digest mismatch")
        return cls(triangles, digest, unit, mass_kg, area_m2, pressure, tetra)


def wall_motion(triangles, motion):
    """Expand the first-occurrence order to three XYZ triples per facet."""
    ids = {}
    out = array("d")
    for j in range(3 * (len(triangles) // 10)):
        k = j * 3 + j // 3
        start = ids.setdefault(tuple(triangles[k : k + 3]), 3 * len(ids))
        out.extend(motion[start : start + 3])
    if 3 * len(ids) != len(motion):
        raise ValueError("Invalid wall motion length")
    return out
