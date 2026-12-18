"""Load cases for inertia relief with a bonded skin on the synthetic CRM + fin."""

import argparse
import csv
import json
from hashlib import sha256
from importlib import import_module
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
PKG = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
v = import_module(PKG + ".creative.volume")
cuts = import_module(v.__name__ + ".sections")
export = import_module(v.__name__ + ".export")
BASE = ROOT / "examples/volume/vertical"
STUDIES = {
    "held": {"support": "clamp"},
    "uniform": {},
    "fuselage": {"payloadKg": 10000, "payloadXPct": 48, "payloadYPct": 0, "payloadZPct": 30},
    "both": {
        "payloadKg": 10000,
        "payloadXPct": 52,
        "payloadYPct": 48,
        "payloadZPct": 26,
        "payloadLayout": "pair",
    },
    "left": {"payloadKg": 10000, "payloadXPct": 52, "payloadYPct": -48, "payloadZPct": 26},
    "right": {"payloadKg": 10000, "payloadXPct": 52, "payloadYPct": 48, "payloadZPct": 26},
}


def save(path, obj):
    path.write_text(json.dumps(obj, allow_nan=False, indent=2) + "\n", encoding="utf-8")


def read(path):
    return json.loads(path.read_bytes())


def table(path, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def setup(code, level):
    inp = read(BASE / "fin85p.json")
    s = {
        **inp["volume"]["settings"],
        "steps": 2,
        "support": "inertia",
        "skinThicknessMm": 2,
        "inertiaKg": 233000,
        "payloadRadiusPct": 8,
        **STUDIES[code],
    }
    if level == "scaled":
        s["pressurePa"] = 12000
    return s


def prepare():
    r = read(BASE / "fin85p.json")
    return v.Surface.load(
        BASE / "loads.stl",
        expected=r["geometry"]["sha256"],
        area_m2=r["geometry"]["areaM2"],
        pressure=r["pressure"],
        tetra=BASE / "loads.tet",
        expected_tetra=r["tetraSha256"],
    )


def solve(body, dest, code, level):
    import numpy as np

    out = dest / (level + "-" + code)
    if out.exists():
        raise ValueError("Use a fresh folder for " + out.name)
    settings = setup(code, level)
    study = v.solve(body, settings, budget=384)
    f, a = study.fields, study.stats
    if (
        a["relative"] > 1e-6
        or a["minJ"] <= 0
        or a["solidState"] != "converged"
        or (code == "held") != (a["fixedNodes"] > 0)
    ):
        raise ValueError("Invalid equilibrium")
    if code != "held" and (
        any(f["Held"])
        or any(f["Reaction"])
        or abs(a["inertialMassKg"] - 233000) > 1e-5
        or a["balanceN"] > 1e-5
        or a["balanceNm"] > 1e-4
        or max(a["frameShiftM"], a["frameTwistRad"]) > 1e-10
    ):
        raise ValueError("Mass frame check failed")
    x, u = (np.asarray(f[k]).reshape(-1, 3) for k in ("Points", "Disp"))
    tips = {}
    for label, side in (("left", -1), ("right", 1)):
        y = x[:, 1] * side
        tip = y >= 0.99 * y.max()
        tips[label + "Zmm"] = float(u[tip, 2].mean() * 1e3)
        if code != "held":
            m = np.array(f["Payload"])
            free = np.array(f["Inertia"]).reshape(-1, 3)
            weight = (1 + np.sign(y)) / 2
            tips[label + "MassKg"] = float(m @ weight)
            tips[label + "InertiaZ_N"] = float(free[:, 2] @ weight)
        else:
            tips[label + "MassKg"] = tips[label + "InertiaZ_N"] = None
    out.mkdir(exist_ok=False, parents=True)
    save(out / "settings.json", study.inputs)
    save(out / "stats.json", a)
    save(out / "tips.json", tips)
    table(out / "sections.csv", cuts.stations(study))
    (out / "history.csv").write_text(export.histories(study), encoding="utf-8-sig")
    for kind in ("solid", "skin"):
        (out / (kind + ".vtk")).write_bytes(study.vtk(kind))
    print(
        out.name,
        a["maxDispMm"],
        a["maxMisesMPa"],
        a["relative"],
        a["balanceNm"],
        tips["leftZmm"],
        tips["rightZmm"],
        flush=True,
    )


def matrix():
    for level in ("scaled", "original"):
        for code in STUDIES:
            yield code, level


def study(source, destination):
    """Reconstruct the load, elastic response and inertial loads from each pair of VTKs."""
    from .verify_relief import verify

    rows = []
    sections = []
    checks = []
    recipes = {}
    if destination.exists():
        raise ValueError("Choose an unused destination")
    for code, level in matrix():
        name = level + "-" + code
        folder = source / name
        s = read(folder / "settings.json")
        if s != v.settings(setup(code, level)):
            raise ValueError("Wrong analysis settings for " + name)
        a = read(folder / "stats.json")
        tips = read(folder / "tips.json")
        if a["relative"] > s["tolerance"] or a["minJ"] <= 0:
            raise ValueError("Unconverged reference at " + name)
        recipes[name] = setup(code, level)
        tags = {"name": name, "code": code, "level": level}
        checks.append(
            {
                **tags,
                **verify(folder),
                **{
                    k + "SHA256": sha256((folder / (k + ".vtk")).read_bytes()).hexdigest()
                    for k in ("solid", "skin")
                },
            }
        )
        rows.append(
            {
                **tags,
                "pressurePa": s["pressurePa"],
                "support": s["support"],
                **{
                    k: a[k]
                    for k in (
                        "fixedNodes",
                        "maxDispMm",
                        "maxMisesMPa",
                        "misesP99MPa",
                        "skinMisesMPa",
                        "skinMassKg",
                        "relative",
                        "newton",
                        "minJ",
                        "strainEnergyJ",
                        "balanceNm",
                        "fx",
                        "fy",
                        "fz",
                        "rx",
                        "ry",
                        "rz",
                    )
                },
                **{
                    k: a[k] if code != "held" else None
                    for k in (
                        "inertialMassKg",
                        "coreMassKg",
                        "payloadKg",
                        "cgX",
                        "cgY",
                        "cgZ",
                        "accelX",
                        "accelY",
                        "accelZ",
                        "alphaX",
                        "alphaY",
                        "alphaZ",
                        "frameShiftM",
                        "frameTwistRad",
                        "balanceN",
                    )
                },
                **tips,
            }
        )
        with (folder / "sections.csv").open(encoding="utf-8-sig", newline="") as f:
            stations = list(csv.DictReader(f))
        if len(stations) != 82:
            raise ValueError("Incomplete section data")
        sections.extend({**tags, **r} for r in stations)
        print(name, checks[-1]["forceRelL2"], flush=True)
    destination.mkdir(parents=True)
    table(destination / "comparison.csv", rows)
    table(destination / "sections.csv", sections)
    table(destination / "checks.csv", checks)
    save(destination / "recipes.json", recipes)


def package(source, destination):
    """Include every structural result plus the shared pressure input."""
    files = {f"vertical/{f}": BASE / f for f in ("loads.stl", "loads.tet", "fin85p.json")}
    for code, level in matrix():
        name = level + "-" + code
        for f in (
            "settings.json",
            "history.csv",
            "sections.csv",
            "tips.json",
            "stats.json",
            "solid.vtk",
            "skin.vtk",
        ):
            files[name + "/" + f] = source / name / f
    with ZipFile(destination, "x", compression=ZIP_DEFLATED, compresslevel=6) as z:
        manifest = []
        for key, p in files.items():
            data = p.read_bytes()
            z.writestr(key, data)
            manifest.append(sha256(data).hexdigest() + "  " + key + "\n")
        z.writestr("SHA256SUMS.txt", "".join(manifest))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=("run", "study", "package"))
    p.add_argument("cases", type=Path)
    p.add_argument("--only", choices=tuple(STUDIES))
    p.add_argument("--level", choices=("scaled", "original"))
    p.add_argument("--output", type=Path)
    args = p.parse_args()
    if args.action == "run":
        body = prepare()
        for code, level in matrix():
            if args.only and args.only != code or args.level and args.level != level:
                continue
            solve(body, args.cases, code, level)
    elif not args.output:
        p.error("Specify --output for tables or the ZIP file")
    elif args.action == "study":
        study(args.cases, args.output)
    else:
        package(args.cases, args.output)


if __name__ == "__main__":
    main()
