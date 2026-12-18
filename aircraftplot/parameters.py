"""Reader for the three AircraftData CSV schemas. All lengths are metres."""

from __future__ import annotations

import csv
from math import isfinite, radians, tan
from pathlib import Path
from types import SimpleNamespace

DATA = Path(__file__).with_name("data")
if not DATA.is_dir():
    DATA = Path(__file__).resolve().parents[1] / "AircraftData"

PRESETS = ("a320", "a320_dist", "drone")
BODY = "huc hlc wc hlf huf wf hau wa l1 l2 l3 uk"
WINGS = """ctip croot b theta jmx jmz pm tcm chtip chroot bh thetah jhx jhz ph tch
           cvtip cvroot bv thetav jvx jvz pv tcv rein reout tein le tcx tcy tcz thetae"""
FANS = "rfin rfout tfin nfan lfan tfz tfx thetaf"
ROTOR = "txs angles radius pr lp zdiffp k arm_r"
MOUNTS = ("lower_mainwing", "upper_mainwing", "upper_cabin")


class Parameters(SimpleNamespace):
    """Attribute access for legacy component functions and custom CSV experiments."""

    @property
    def length(self):
        return self.l1 + self.l2 + self.l3

    def updated(self, **changes):
        if unknown := changes.keys() - vars(self).keys():
            raise ValueError(f"Unknown parameter(s): {', '.join(sorted(unknown))}")
        updated = Parameters(**(vars(self) | changes))
        updated.validate()
        return updated

    def validate(self):
        drone = self.kind == "drone"
        keys = BODY + " " + (ROTOR if drone else WINGS)
        if self.kind == "distributed":
            keys += " " + FANS
        for key in keys.split():
            value = getattr(self, key, None)
            if value is None:
                raise ValueError(f"Missing parameter: {key}")
            numbers = value if key in ("txs", "angles") else (value,)
            if not numbers or any(not isfinite(v) or abs(v) > 1e5 for v in numbers):
                raise ValueError(f"Invalid {key}")
        positive = "l1 l2 l3 huf hlf wf wc"
        positive += (
            " radius pr lp arm_r"
            if drone
            else " ctip croot b bh bv chroot chtip cvtip cvroot rein reout le"
        )
        if self.kind == "distributed":
            positive += " rfin rfout lfan"
            if int(self.nfan) != self.nfan or not 1 <= self.nfan <= 24:
                raise ValueError("nfan must be an integer from 1 to 24")
        for key in positive.split():
            if getattr(self, key) <= 0:
                raise ValueError(f"{key} must be positive")
        if not 0 < self.uk < 1:
            raise ValueError("uk must be in (0, 1)")
        if drone:
            if len(self.txs) != len(self.angles) or len(self.txs) > 24:
                raise ValueError("txs and angles must match and have at most 24 entries")
            if any(not 0 <= t <= 1 for t in self.txs):
                raise ValueError("txs must be in [0,1]")
        else:
            if (
                self.b <= 2 * self.wf
                or max(abs(self.theta), abs(self.thetah), abs(self.thetav)) >= 85
            ):
                raise ValueError("Invalid wing span or sweep angle")
            for key in ["pm", "ph", "pv", "tcm", "tch", "tcv"]:
                if not 0 < getattr(self, key) < 1:
                    raise ValueError(f"{key} must be in (0, 1)")
            for key in ("engine_settings", "dist_fan_settings"):
                if getattr(self, key, MOUNTS[0]) not in MOUNTS:
                    raise ValueError(f"Unsupported {key}")


def load(source: str | Path = "a320") -> Parameters:
    """Load a packaged case name or one user-supplied, single-record CSV file."""
    name = str(source).lower()
    path = DATA / (name + ".csv") if name in PRESETS else Path(source)
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = [r for r in csv.reader(stream) if r]
    if len(rows) != 2 or len(rows[0]) != len(rows[1]) or len(set(rows[0])) != len(rows[0]):
        raise ValueError("Expected a CSV header and one aircraft row with matching columns")
    values = dict(zip(rows[0][1:], rows[1][1:], strict=True))
    drone = "angles" in values or "txs" in values
    kind = "drone" if drone else "distributed" if "nfan" in values else "jet"
    p = Parameters(
        name=path.stem,
        kind=kind,
        aircraft_type="drone" if drone else "normal",
        engine_type={"jet": "turbofan", "distributed": "distributed fan", "drone": "propeller"}[
            kind
        ],
    )
    for key, raw in values.items():
        if key in ("txs", "angles"):
            setattr(p, key, tuple(float(x) for x in raw.split("/")))
        elif key in ("engine_settings", "core_engine_settings", "dist_fan_settings"):
            setattr(p, key, raw.strip().replace("main_wing", "mainwing"))
        elif key in (BODY + " " + WINGS + " " + FANS + " " + ROTOR).split():
            setattr(p, key, float(raw))
    if kind == "distributed":
        p.engine_settings = getattr(p, "core_engine_settings", "lower_mainwing")
        if not hasattr(p, "dist_fan_settings"):
            raise ValueError("Missing dist_fan_settings")
    if not drone and not hasattr(p, "engine_settings"):
        raise ValueError("Missing engine_settings")
    p.validate()
    return p


def defaults(p: Parameters) -> dict[str, float]:
    """The independent controls exposed by the CLI and browser."""
    if p.kind == "drone":
        return {"length": p.length, "reach": p.radius, "rotor": p.pr, "stagger": p.zdiffp}
    return {"length": p.length, "span": p.b, "sweep": p.theta, "dihedral": 4.0, "root": p.croot}


def coordinates(p: Parameters, settings: dict[str, float]) -> dict[str, float]:
    """Affine shape coordinates used to build compact browser morph targets."""
    if p.kind == "drone":
        return settings.copy()
    half = settings["span"] / 2
    return {
        "length": settings["length"],
        "span": settings["span"],
        "setback": half * tan(radians(settings["sweep"])),
        "rise": half * tan(radians(settings["dihedral"])),
        "root": settings["root"],
    }
