"""Published multirotor configurations and a leave-one-aircraft-out hover check.

A projected disk represents one shaft axis. Electrical energy divided by
ideal induced work is not a measured motor efficiency or a safe reserve.
"""

import argparse
import csv
import io
import json
import math
import statistics
from pathlib import Path

RHO = 1.225
GRAVITY = 9.80665
DISKS = 4
BASELINE = 0.72 * 0.80
SOURCE = json.loads((Path(__file__).parent / "data" / "multirotors.json").read_text("utf-8"))
REFERENCES = {r["id"]: r for r in SOURCE["records"]}


def geometry(row):
    """A symmetric illustration. Do not interpret the envelope as measured hub spacing."""
    d = row["diameterMm"] / 1000
    size = row["sizeMm"]
    # Use a published hub diagonal where possible. A square inscribed around
    # the disks with a 7% blade gap is the fallback for unknown geometry.
    minimum = 1.07 * math.sqrt(2) * d
    nominal = (row["diagonalMm"] or 0) / 1000
    delta = max(minimum, nominal)
    # Coupled to the generic arm rule in loft.surfaces, not an estimate of
    # the physical body width. Avoid treating a travel size as deployed.
    width = (delta - d) / 1.47
    length = max(width / 0.48, 0.75 * delta, 0.1)
    if size and row["propellerState"] == "excluded":
        length = max(length, size[0] / 1000)
    return {
        "diameter": d,
        "hubDiagonalM": delta,
        "hubBasis": "clearance" if not nominal else "raised-gap" if nominal < minimum else "given",
        "span": d + delta / math.sqrt(2),
        "length": length,
        "width": width,
        "area": DISKS * math.pi * (d / 2) ** 2,
    }


def source_entry(original):
    """Keep the article locator. Use one consistent configuration for analysis."""
    r = REFERENCES[original["id"]]
    return {
        **{k: original[k] for k in ("id", "origin", "rev", "variant", "ja") if k in original},
        "name": r["name"],
        "layout": "multi",
        "plant": "Electric",
        "gross": r["grossKg"],
        "diameter": r["diameterMm"] / 1000,
        "rotors": DISKS,
        "engines": 8 if r["coaxial"] else 4,
        "link": r["url"],
        "propSource": SOURCE["propellers"] if r["pitchMm"] else r["url"],
        "upperMass": r.get("upperMass", False),
        "energyWh": r["eachWh"] * r["batteries"],
        "hoverMin": r["hoverMin"],
    }


def assumptions(key):
    shape = geometry(REFERENCES[key])
    return {
        **{k: shape[k] for k in ("span", "area", "length", "width")},
        # Generic reference speed for forward flow tools only. It is never
        # used to calculate static hover, nor is it a published cruise point.
        "speed": 5,
    }


def pack_options():
    """Two hypothetical formats. Keep voltage, budgets and specific energy unchanged."""
    fraction = 1 / 7
    return {
        "standard": {},
        "compact": {
            "cellAh": 4.5 * fraction,
            "cellGrams": 70 * fraction,
            "cellMl": 25 * fraction,
            "cellAmps": 25 * fraction,
            "cellMohm": 12 / fraction,
            "cellUA": 0.08 * fraction ** (2 / 3),
        },
    }


def ideal_watts(kg, diameter_mm, rho=RHO):
    """Uniform loading on four non-overlapping disks, out of ground effect."""
    if any(
        type(v) not in (int, float) or not math.isfinite(v) or v <= 0
        for v in (kg, diameter_mm, rho)
    ):
        raise ValueError("Expected positive finite mass, diameter and air density")
    area = DISKS * math.pi * (diameter_mm / 2000) ** 2
    return (kg * GRAVITY) ** 1.5 / math.sqrt(2 * rho * area)


def fit(samples, exclude):
    """Fit logit(work / nameplate energy) to log(mass / 1 kg), excluding one ID."""
    xy, train, ratios = [], [], []
    for row in samples:
        if row["id"] == exclude or row["hoverMin"] is None:
            continue
        if row["id"] in train:
            raise ValueError("Only one baseline per aircraft is allowed")
        kg = row["grossKg"]
        energy = row["eachWh"] * row["batteries"]
        z = ideal_watts(kg, row["diameterMm"]) * row["hoverMin"] / (60 * energy)
        if not 0 < z < 1:
            raise ValueError("Inconsistent ideal work or energy")
        ratios.append(z)
        train.append(row["id"])
        xy.append((math.log(kg), math.log(z / (1 - z))))
    if len(xy) < 3:
        raise ValueError("Too few independent hover references")
    slope, a = statistics.linear_regression(*zip(*xy))
    return {
        "train": train,
        "intercept": a,
        "slope": slope,
        "median": statistics.median(ratios),
        "minimumKg": math.exp(min(x for x, y in xy)),
        "maximumKg": math.exp(max(x for x, y in xy)),
    }


def compare(r, model, mass, published, condition):
    energy = r["batteries"] * r["eachWh"]
    watts = ideal_watts(mass, r["diameterMm"])
    area = geometry(r)["area"]
    ratio = 1 / (1 + math.exp(-model["intercept"] - model["slope"] * math.log(mass)))
    ideal = 60 * energy / watts
    return {
        "id": r["id"],
        "condition": condition,
        "massKg": mass,
        "energyWh": energy,
        "areaM2": area,
        "loadingPa": mass * GRAVITY / area,
        "inducedMps": watts / (mass * GRAVITY),
        "idealW": watts,
        "baselineW": watts / BASELINE,
        "effectiveRatio": ratio,
        "observedRatio": None if published is None else published / ideal,
        "publishedMin": published,
        "baselineMin": ideal * BASELINE,
        "medianMin": ideal * model["median"],
        "estimateMin": ideal * ratio,
        "errorPct": None if published is None else 100 * (ideal * ratio / published - 1),
        "extrapolated": mass < model["minimumKg"] - 1e-9 or mass > model["maximumKg"] + 1e-9,
    }


def scores(rows):
    public = [r for r in rows if r["publishedMin"] is not None]
    report = {"n": len(public)}
    for method in ("baselineMin", "medianMin", "estimateMin"):
        delta = [r[method] - r["publishedMin"] for r in public]
        relative = [100 * abs(x) / r["publishedMin"] for x, r in zip(delta, public)]
        report[method] = {
            "maeMin": statistics.mean(map(abs, delta)),
            "biasMin": statistics.mean(delta),
            "mapePct": statistics.mean(relative),
            "maxAbsPct": max(relative),
        }
    return report


def study(samples=None):
    entries = SOURCE["records"] if samples is None else list(samples)
    if len({r["id"] for r in entries}) != len(entries):
        raise ValueError("Duplicate reference ID")
    cases, extra, models = [], [], {}
    for r in entries:
        model = fit(entries, r["id"])
        models[r["id"]] = model
        cases.append(compare(r, model, r["grossKg"], r["hoverMin"], "standard"))
        for i, (mass, minutes) in enumerate(r.get("comparisons", [])):
            extra.append(compare(r, model, mass, minutes, "load-" + str(i + 1)))
    return {
        "schema": "aero-rotor/1",
        "rhoKgM3": RHO,
        "baselineFactor": BASELINE,
        "disks": DISKS,
        "sources": {k: v for k, v in SOURCE.items() if k != "records"},
        "references": [{**r, "geometry": geometry(r)} for r in entries],
        "models": models,
        "cases": cases,
        "loaded": extra,
        "scores": scores(cases),
        "loadedScores": scores(extra) if extra else None,
    }


def table(report):
    out = io.StringIO(newline="")
    writer = csv.writer(out, lineterminator="\n")
    fields = list(report["cases"][0])
    writer.writerow(
        [
            *fields,
            "name",
            "diameterMm",
            "prop",
            "batteries",
            "eachWh",
            "upperMass",
            "coaxial",
            "fitIDs",
            "source",
            "diameterSource",
        ]
    )
    index = {r["id"]: r for r in report["references"]}
    for c in report["cases"] + report["loaded"]:
        r = index[c["id"]]
        writer.writerow(
            [
                *(c[k] for k in fields),
                r["name"],
                r["diameterMm"],
                r["prop"],
                r["batteries"],
                r["eachWh"],
                r.get("upperMass", False),
                r["coaxial"],
                " ".join(report["models"][c["id"]]["train"]),
                r["url"],
                report["sources"]["propellers"] if r["pitchMm"] else r["url"],
            ]
        )
    return out.getvalue()


def main(argv=None):
    parser = argparse.ArgumentParser(description="Rebuild the multirotor hover comparison")
    parser.add_argument("output", type=Path, help="Output directory")
    dest = parser.parse_args(argv).output
    result = study()
    dest.mkdir(parents=True, exist_ok=True)
    (dest / "hover.json").write_text(
        json.dumps(result, indent=2, allow_nan=False, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    (dest / "hover.csv").write_text(table(result), encoding="utf-8-sig", newline="")
    print(json.dumps(result["scores"], indent=2))


if __name__ == "__main__":
    main()
