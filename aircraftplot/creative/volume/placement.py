"""Balance lift and pitch by moving a battery in a flexible aircraft model.

Size one battery against the reference polar mission. For each proposed
station, rerun transient solid conduction and cell heating, transfer the
cruise-end temperatures, then match lift with a two-way Euler/TET4 solve.
This is a pair of scalar constraints, not a complete flight-trim model.
"""

import argparse
import csv
import math
from array import array
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np

from .. import analyze, design, validate
from ..engineering import study
from ..engineering.__main__ import load_input
from . import TemperatureFrame, equilibrium, matched, paired, su2
from .hybrid import mission, transient
from .incidence import next_trial

SCHEMA = "aero-battery-position/1"


@dataclass(frozen=True)
class Search:
    grid: int = 24
    front: float = 20
    rear: float = 75
    lateral: float = 0
    height: float = 45
    radius: float = 14
    lower: float = 1.5
    upper: float = 10
    lift_tolerance: float = 0.0002
    moment_tolerance: float = 0.0001
    trials: int = 10
    stations: int = 8
    young_gpa: float = 70
    skin_mm: float = 0.45
    alpha_micro: float = 23
    dt: float = 5
    startup: int = 4
    film: float = 25
    conductivity: float = 150
    contact_scale: float = 1

    def __post_init__(self):
        if not (
            all(type(v) in (int, float) and math.isfinite(v) for v in vars(self).values())
            and all(type(v) is int for v in (self.grid, self.startup, self.trials, self.stations))
            and self.grid in paired.LEVELS
            and 0 <= self.front < self.rear <= 100
            and 0 <= self.lateral <= 100
            and 0 <= self.height <= 100
            and 1 <= self.radius <= 100
            and -15 <= self.lower < self.upper <= 15
            and 1e-5 <= self.lift_tolerance <= 0.05
            and 1e-6 <= self.moment_tolerance <= 0.01
            and 2 <= self.trials <= 16
            and 2 <= self.stations <= 16
            and 0.001 <= self.young_gpa <= 1000
            and 0 < self.skin_mm <= 50
            and -50 <= self.alpha_micro <= 200
            and 0 <= self.contact_scale <= 100
        ):
            raise ValueError("Check grid, locations, angles, material, tolerances and trial counts")
        transient.Boundary(
            dt=self.dt, film=self.film, conductivity=self.conductivity, startup=self.startup
        )

    def boundary(self, station, pack):
        if not self.front <= station <= self.rear:
            raise ValueError("Position outside the search interval")
        return transient.Boundary(
            dt=self.dt,
            startup=self.startup,
            film=self.film,
            conductivity=self.conductivity,
            contactW=self.contact_scale * pack["thermal"]["cellUA"] * pack["pack"]["cells"],
            payloadLayout="pair" if self.lateral else "single",
            payloadXPct=station,
            payloadYPct=self.lateral,
            payloadZPct=self.height,
            payloadRadiusPct=self.radius,
        )


def environment(d):
    """Match the polar mission's dynamic pressure using Euler gas properties."""
    d = validate(d)
    if d["energy"] != "battery" or d["solver"] != "polar" or d["km"] <= 0:
        raise ValueError("Use a battery aircraft, positive route length and the polar model")
    a = mission.flight(d)
    mach = a["mach"]
    q = 0.5 * analyze(d)["rho"] * d["speed"] ** 2
    pressure = q / (0.7 * mach**2)
    if not (0.2 <= mach <= 0.95 and 1000 <= pressure <= 130000):
        raise ValueError(
            "Choose a wing-borne mission with Mach 0.20 to 0.95 and valid static pressure"
        )
    return {"mach": mach, "static_pa": pressure, "sideslip": 0, "method": "mirror"}


def station_heat(pair, key, battery, leg, search, x):
    bc = search.boundary(x, battery)
    sol = transient.on_pair(pair, key, battery, bc)
    row, values = sol.frames[leg + 1]
    balance = sol.summary
    contact = sol.contact
    if not (
        sol.trace[row]["leg"] == leg
        and math.isclose(float(contact.sum()), 1, abs_tol=1e-9)
        and min(contact) >= 0
        and balance["maxImbalanceJ"] <= 0.001 + 1e-7 * battery["pack"]["lossKwh"] * 3.6e6
    ):
        raise ValueError("Bad contact, heat balance or mission index")
    frame = TemperatureFrame(
        pair.report["tetraSHA256"],
        sol.trace[row]["seconds"],
        balance["parameters"]["initialC"],
        array("d", values),
    )
    heat = equilibrium.ThermalLoad(frame, search.alpha_micro, search.conductivity).freeze(
        pair.tetra
    )
    structure = {
        "support": "inertia",
        "inertiaKg": battery["grossKg"],
        "skinThicknessMm": search.skin_mm,
        "payloadKg": battery["pack"]["kg"],
        **{k: v for k, v in asdict(bc).items() if k.startswith("payload")},
        "steps": 2,
    }
    return sol, heat, structure


def advance(config, rows):
    sequence = [[row["stationPct"], row["momentRatio"]] for row in rows]
    return next_trial(config.front, config.rear, config.moment_tolerance, config.stations, sequence)


def record(index, x, sol, heat, fitted, battery, speed, pair):
    """Read only complete lift matches on the same thermal and inertial model."""
    target = fitted["target"]
    if not (
        fitted["state"] == "matched"
        and fitted["selected"] == len(fitted["points"]) - 1
        and target["temperature"] == heat.describe()
        and target["massKg"] == battery["grossKg"]
        and target["structure"]["payloadKg"] == battery["pack"]["kg"]
        and target["structure"]["payloadXPct"] == x
        and target["gridSHA256"] == pair.report["gridSHA256"]
        and target["tetraSHA256"] == pair.report["tetraSHA256"]
    ):
        raise ValueError("Missing or inconsistent lift solution")
    p = fitted["points"][-1]
    if abs(p["relative"]) > target["relativeTolerance"]:
        raise ValueError("Lift outside tolerance")
    xyz = np.frombuffer(pair.tetra, dtype="<f8", count=3 * len(sol.contact), offset=56).reshape(
        -1, 3
    )
    center = sol.contact @ xyz
    cruise = next(k for k in battery["legs"] if k["kind"] == "cruise")
    sec = heat.frame.seconds
    end = sol.summary["legEnds"][cruise["index"] + 1]
    if end["seconds"] != sec or end["kind"] != "cruise":
        raise ValueError("Wrong thermal load step")
    return {
        "index": index,
        "stationPct": x,
        "contactXM": float(center[0]),
        "contactYM": float(center[1]),
        "contactZM": float(center[2]),
        "trials": len(fitted["points"]),
        "selected": p["index"],
        "angle": p["angle"],
        "cl": p["cl"],
        "cd": p["cd"],
        "liftN": p["liftN"],
        "deltaN": p["deltaN"],
        "liftRatio": p["relative"],
        "pressureDragN": p["pressureDragN"],
        "sideN": p["sideN"],
        "pressureWorkKw": p["pressureDragN"] * speed / 1000,
        "cgX": p["cgX"],
        "cgZ": p["cgZ"],
        "cgShiftM": p["cgShiftM"],
        "pitchCgNm": p["pitchCgNm"],
        "momentRatio": p["pitchCgNm"] / (target["weightN"] * target["lengthM"]),
        "alphaY": p["alphaY"],
        "maxDispMm": p["maxDispMm"],
        "maxMisesMPa": p["maxMisesMPa"],
        "skinMisesMPa": p["skinMisesMPa"],
        "minJ": p["minJ"],
        "minFluidJ": p["minFluidJ"],
        "peakCellC": sol.summary["peakCellC"],
        "peakSolidC": sol.summary["peakSolidC"],
        "cellC": end["cellC"],
        "minC": end["minC"],
        "maxC": end["maxC"],
        "meanC": end["meanC"],
        "marginC": battery["thermal"]["maxCellC"] - sol.summary["peakCellC"],
        "energyErrorJ": sol.summary["maxImbalanceJ"],
        "thermalSeconds": sec,
        "fieldSHA256": heat.describe()["fieldSHA256"],
    }


def save(path, report):
    tmp = path / "placement.tmp"
    su2.dump(tmp, report)
    tmp.replace(path / "placement.json")
    rows = report["positions"]
    if rows:
        with (path / "placement.csv").open("w", newline="", encoding="utf-8") as fp:
            writer = csv.DictWriter(fp, fieldnames=list(rows[0]), lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)


def run(key, d, *, output=None, inputs=None, search=Search(), progress=None):
    """Recompute battery heat and static aeroelastic loads at each trial station."""
    d = validate(d.copy())
    flow = environment(d)
    if not isinstance(search, Search):
        raise TypeError("Expected Search controls")
    pack = mission.battery(d, study(inputs))
    if pack.get("state") != "ok" or pack["objective"] != "mass" or pack["grossKg"] != d["mass"]:
        raise ValueError("Use a feasible minimum-mass pack at gross aircraft mass")
    cruises = [leg for leg in pack["legs"] if leg["kind"] == "cruise"]
    if len(cruises) != 1 or not math.isclose(
        cruises[0]["ambientC"] + 273.15, mission.flight(d)["temperature"], abs_tol=0.01
    ):
        raise ValueError("Specify one cruise leg at the design altitude")
    leg = cruises[0]["index"]
    dest = Path(output) if output is not None else None
    if dest and dest.exists():
        raise FileExistsError(dest)
    pair = paired.generate(d, search.grid)
    q = su2.dynamic_pressure(flow["static_pa"], flow["mach"])
    target = {
        "id": key,
        "design": d,
        "settings": dict(inputs or {}),
        "mesh": pair.report,
        "flow": flow,
        "controls": asdict(search),
        "weightN": d["mass"] * matched.GRAVITY,
        "lengthM": pair.grid.length,
        "dynamicPa": q,
        "areaM2": pair.grid.area,
        "targetCL": d["mass"] * matched.GRAVITY / (q * pair.grid.area),
        "battery": pack,
        "cruiseIndex": leg,
    }
    if dest:
        dest.mkdir(parents=True)
        pair.write(dest / "mesh")
        su2.dump(dest / "battery.json", pack)
    rows = []
    result = {"schema": SCHEMA, "target": target, "positions": rows, "selected": None}
    while True:
        state, x = advance(search, rows)
        if state == "matched":
            if rows[-1]["marginC"] < 0:
                state = "temperature"
            else:
                result["selected"] = len(rows) - 1
        result.update(state=state, next=x if state == "sample" else None)
        if dest:
            save(dest, result)
        if state != "sample":
            return result
        index = len(rows)
        p = dest / f"position-{index:02}" if dest else None
        if p:
            p.mkdir()

        def send(item, index=index, x=x):
            if progress:
                progress({"position": index, "stationPct": x, **item})

        try:
            sol, heat, structure = station_heat(pair, key, pack, leg, search, x)
            if p:
                transient.save(p / "heat", pair, sol)
            send({"phase": "temperature", "peakCellC": sol.summary["peakCellC"]})
            # The fully settled angle from the previous placement is an initial
            # guess only. Restart the flow and displacement fields from zero.
            initial = rows[-1]["angle"] if rows else None
            if initial is not None and not search.lower < initial < search.upper:
                initial = None
            fitted = matched.run(
                pair.grid.data,
                pair.tetra,
                output=p / "lift" if p else None,
                structure=structure,
                mass_kg=d["mass"],
                lower=search.lower,
                upper=search.upper,
                tolerance=search.lift_tolerance,
                trials=search.trials,
                thermal=heat,
                initial=initial,
                young_gpa=search.young_gpa,
                **flow,
                progress=lambda row: send(
                    {"phase": "lift", "angle": row["angle"], "deltaN": row["deltaN"]}
                ),
            )
            if fitted["state"] != "matched":
                result.update(state="lift-" + fitted["state"], failedStation=x, next=None)
                if dest:
                    save(dest, result)
                return result
            row = record(index, x, sol, heat, fitted, pack, d["speed"], pair)
        except (ValueError, RuntimeError) as exc:
            result.update(state="failed", failedStation=x, next=None, reason=str(exc))
            if dest:
                save(dest, result)
            raise
        rows.append(row)
        send({"phase": "moment", **row})


def controls(raw, overrides):
    """Apply explicit CLI arguments after a saved Creative Mode scenario."""
    opts = {}
    if "placement" in raw:
        obj = raw["placement"]
        if (
            not isinstance(obj, dict)
            or set(obj) != {"schema", "controls"}
            or obj["schema"] != "aero-placement-settings/1"
            or not isinstance(obj["controls"], dict)
            or obj["controls"].keys() != vars(Search()).keys()
        ):
            raise ValueError("Use aero-placement-settings/1 with every placement control")
        # Fail on invalid saved settings even if an override would hide the error.
        opts = asdict(Search(**obj["controls"]))
    return Search(**{**opts, **overrides})


def main():
    import json

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="A new study folder")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--key", default="x57")
    source.add_argument("--read", type=Path, help="aero-design/1 with the polar mission model")
    parser.add_argument("--speed", type=float, help="Override cruise speed in m/s")
    parser.add_argument("--km", type=float, help="Override route length in km")
    defaults = Search()
    for name, value in vars(defaults).items():
        parser.add_argument(
            "--" + name.replace("_", "-"),
            type=int if name in ("grid", "trials", "stations", "startup") else float,
            default=argparse.SUPPRESS,
            help=f"Default {value} unless specified in the input file",
        )
    a = parser.parse_args()
    try:
        raw = {}
        if a.read:
            key, d, model, raw = load_input(a.read)
            if model["segments"]:
                raise ValueError("Use a mission defined by the aircraft design")
            inputs = model["settings"]
        else:
            key, d, inputs = a.key, design(a.key), {}
        if a.speed is not None:
            d["speed"] = a.speed
        if a.km is not None:
            d["km"] = a.km
        solution = run(
            key,
            d,
            inputs=inputs,
            output=a.output,
            search=controls(raw, {k: getattr(a, k) for k in vars(defaults) if hasattr(a, k)}),
            progress=lambda p: print(json.dumps(p, allow_nan=False), flush=True),
        )
    except (KeyError, ValueError, TypeError, OSError, RuntimeError) as exc:
        parser.error(str(exc))
    if solution["state"] != "matched":
        raise SystemExit(
            "No accepted placement (" + solution["state"] + "). Review placement.json."
        )


if __name__ == "__main__":
    main()
