"""Source records, explicit design assumptions and SI screening calculations."""

import json
import math
from functools import lru_cache
from pathlib import Path

from .kernel import air, evaluate, mass_balance, variations

DATA = Path(__file__).with_name("data")
SOURCES = ("studies", "openap", "haw", "fast", "faa", "world")


def _read(name):
    return json.loads((DATA / (name + ".json")).read_text(encoding="utf-8"))


PROFILES = _read("profiles")
LIMITS = _read("limits")
OPTIONS = {
    "layout": list(PROFILES),
    "energy": ["fuel", "battery", "hydrogen", "glide"],
    "solver": ["polar", "line"],
    "drive": ["prop", "fan", "none", "rotor"],
}


@lru_cache(maxsize=2)
def catalog(*, archived=False):
    """Current reference points, or the frozen v1.8 survey. Never mutate entries."""
    if not archived:
        from .rotor import REFERENCES, source_entry

        result = catalog(archived=True).copy()
        for key in REFERENCES:
            result[key] = source_entry(result[key])
        return result
    result = {}
    for origin in SOURCES:
        for row in _read(origin):
            if row["id"] in result:
                raise ValueError("Duplicate catalog ID " + row["id"])
            result[row["id"]] = {**row, "origin": origin}
    for key, p in PROFILES.items():
        result["new-" + key] = {
            "id": "new-" + key,
            "name": p["en"],
            "ja": p["ja"],
            "layout": key,
            "origin": "new",
        }
    return result


def raw(r):
    if r["origin"] == "studies":
        return r["source"]
    return r if r["origin"] != "new" else {}


def reference(r):
    """Direct record or source archive. The per-row locator is stored separately."""
    if r["origin"] == "openap":
        return (
            "https://github.com/junzis/openap/blob/a19a1cd559aa51c2ff385a71ee1884a53d866a33/openap/data/aircraft/"
            + r["code"].lower()
            + ".yml"
        )
    if "link" in r:
        return r["link"]
    if r.get("rev"):
        return "https://en.wikipedia.org/w/index.php?oldid=" + str(r["rev"])
    return {
        "faa": "https://www.faa.gov/airports/engineering/aircraft_char_database",
        "fast": "https://github.com/ideas-um/FAST/blob/482e77b921d616d00d9cdb5c0c673d55f511c52b/%2BDatabasePkg/EAP_Databases_Offline.xlsx",
        "haw": "https://doi.org/10.7910/DVN/YAHODP",
    }.get(r["origin"], "")


def grade(r):
    """What is present in the source, independent of any filled-in scenario."""
    if r["origin"] in ("studies", "new"):
        return r["origin"]
    kind = r["layout"]
    weight = r.get("gross") or r.get("mtow")
    if kind == "blimp":
        return "geometry" if r.get("volume") else "partial"
    if kind in ("helo", "tandem", "multi", "gyro"):
        if weight and r.get("diameter") and r.get("rotors"):
            return "loaded"
        return "geometry" if r.get("diameter") else "partial"
    if r.get("span") and r.get("area"):
        if not weight:
            return "geometry"
        return "cruise" if r.get("speed") or r.get("mach") else "loaded"
    return "geometry" if r.get("span") and r.get("length") else "partial"


def validate(d):
    if not isinstance(d, dict) or set(d) != set(LIMITS) | set(OPTIONS):
        raise ValueError("Provide one complete Creative Mode design")
    for k, allowed in OPTIONS.items():
        if d[k] not in allowed:
            raise ValueError(f"Invalid {k}")
    for k, (lo, hi) in LIMITS.items():
        x = d[k]
        if (
            type(x) not in (int, float)
            or not lo <= x <= hi
            or (k in ("engines", "rotors") and not float(x).is_integer())
        ):
            raise ValueError(f"{k} must be within {lo}..{hi}")
    if d["energy"] == "glide" and d["layout"] in (
        "helo",
        "tandem",
        "multi",
        "gyro",
        "tilt",
        "lift",
        "blimp",
    ):
        raise ValueError("Gliding requires an unpowered fixed wing")
    return d


def design(key="box", *, archived=False, **changes):
    """Copy known inputs into a hypothetical point, with explicit survey replay."""
    from .rotor import REFERENCES, assumptions

    r = (catalog(archived=True) if archived else catalog())[key]
    obs = raw(r)
    if not archived and key in REFERENCES:
        obs = obs | assumptions(key)
    k = r["layout"]
    p = PROFILES[k]
    span = obs.get("span")
    length = obs.get("length")
    ar = obs.get("ar", p["ar"])
    if not span:
        if obs.get("area"):
            span = math.sqrt(obs["area"] * ar)
        elif length:
            span = length * p["span"] / p["length"]
        else:
            span = p["span"]
    length = length or (span * p["length"] / p["span"])
    area = obs.get("area", span**2 / ar)
    alt = obs.get("alt", p["alt"])
    if obs.get("ceiling") and "alt" not in obs:
        alt = min(alt, obs["ceiling"] * 0.7)
    rho, sound = air(alt)
    mass = obs.get("mass") or obs.get("gross")
    if not mass and obs.get("mtow"):
        # Keep the scenario between the listed empty and maximum masses.
        mass = max(0.85 * obs["mtow"], (obs.get("empty", 0) + obs["mtow"]) / 2)
    if not mass and obs.get("empty"):
        mass = obs["empty"] * 1.25
    mass = mass or p["mass"] * (length / p["length"]) ** 2
    speed = obs.get("speed") or (obs.get("mach", 0) * sound)
    if not speed:
        speed = p["speed"]
        if r["origin"] not in ("studies", "new") and p["group"] not in ("rotor", "buoyant"):
            # A moderate illustrative lift coefficient when no cruise speed is listed.
            target = 0.55 if p["drive"] == "fan" else 0.68
            speed = math.sqrt(2 * mass * 9.80665 / (rho * area * target))
            if obs.get("maximum"):
                speed = min(speed, 0.78 * obs["maximum"])
            speed = min(0.8 * sound, speed)
    rotors = obs.get("rotors", {"tandem": 2, "multi": 4, "tilt": 2, "lift": 8}.get(k, 1))
    diam = obs.get(
        "diameter",
        length
        * {
            "multi": 0.6,
            "tilt": 0.46,
            "lift": 0.36,
            "blimp": 0.25,
            "tandem": 0.76,
            "gyro": 1.65,
        }.get(k, 0.87),
    )
    volume = obs.get("volume", math.pi * length * diam**2 / 6)
    energy = "battery" if obs.get("plant") == "Electric" else p["energy"]
    d = {a: p[a] for a in ("engines", "drive", "sweep", "dihedral", "taper", "cd0", "e")}
    d.update(
        layout=k,
        span=span,
        length=length,
        area=area,
        width=length * p["widthRatio"],
        energy=energy,
        diameter=diam,
        rotors=rotors,
        volume=volume,
        twist=-1.5,
        attach=0.54,
        gap=0.265,
        mass=mass,
        alt=alt,
        speed=speed,
        eta=0.8 if energy == "battery" else 0.32,
        fm=0.72,
        minutes=5,
        km=500 if p["drive"] == "fan" else 100,
        pack=280,
        sun=5,
        solarEff=0.23,
        coverage=0.75,
        load=5,
        solver="polar",
    )
    for a in (
        "engines",
        "sweep",
        "width",
        "taper",
        "dihedral",
        "attach",
        "pack",
        "e",
        "load",
        "cd0",
        "fm",
        "twist",
    ):
        if a in obs:
            d[a] = obs[a]
    if r["origin"] == "openap":
        # Match CD=CD0+k*CL² exactly at the source geometry.
        # Hold the equivalent e fixed under design changes.
        d.update(cd0=obs["cd0"], e=area / (math.pi * span**2 * obs["k"]))
    if k == "sail" and obs.get("engines"):
        d.update(drive="prop", energy="fuel")
    if k == "multi":
        d.update(
            rotors=obs.get(
                "rotors", obs.get("engines") if obs.get("engines") in (4, 6, 8, 12, 18) else 4
            )
        )
    if k == "helo" and d["rotors"] > 1:
        # Model coaxial/unknown arrangements as one effective disk.
        d["rotors"] = 1
    d.update(r.get("set", {}))
    for a, (lo, hi) in LIMITS.items():
        if archived and a == "area":
            lo = 0.01  # The v1.8 scenario floor predates the 50.8 mm propeller.
        d[a] = round(min(hi, max(lo, d[a])), 7)
    return validate(d | changes)


def explore(d, mode="grid", seed=1):
    """Generate valid trial designs. The Table 6 grid varies total mass."""
    validate(d)
    if mode not in ("grid", "ideas", "table6") or mode == "table6" and d["layout"] != "box":
        raise ValueError("Choose grid, ideas, or table6 (box wing only)")
    if type(seed) is not int or not 1 <= seed < 2147483647:
        raise ValueError("Use an integer seed from 1 to 2147483646")
    for delta in variations(d, mode, seed):
        if all(LIMITS[k][0] <= value <= LIMITS[k][1] for k, value in delta.items()):
            yield validate(d | delta)


def balance(d, fixed_kg, usable=1.0):
    """Iterate gross mass with fixed airframe and payload. See result state before using."""
    return mass_balance(validate(d), fixed_kg, usable)


def analyze(d):
    """Validate a design and return geometry, aerodynamic and energy metrics."""
    return evaluate(validate(d))
