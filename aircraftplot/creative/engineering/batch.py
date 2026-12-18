"""One portable, flat row per concept for comparing designs or an entire source."""

import csv
import json

from .. import catalog, design, grade, reference
from ..__main__ import spreadsheet
from . import run, validate_study

# A stable schema even if a whole source is out of scope for a module.
COLUMNS = {
    "mission": "state energyKwh peakKw minutes",
    "thermal": "state peakC peakCaseC peakMinute endC marginC generatedKwh rejectedKwh storedKwh",
    "restraint": "state peakMpa endMpa plasticPct accumulatedPct",
    "structure": (
        "state beamKg shearKn rootKnm peakMpa tipMm tipPct utilization "
        "strainEnergyJ slenderness excessMass"
    ),
    "plasticity.coupon": "yieldPct peakMpa residualPct accumPct",
    "plasticity.section": (
        "state stationM targetKnm yieldKnm peakPct peakMpa yieldedPct residualCurvature "
        "residualMpa failedKnm lastKnm"
    ),
    "battery": "state feasible checks space",
    "battery.best": (
        "series parallel cells kg liters nominalKwh lossKwh minBusV peakA peakC endSoc"
    ),
    "resize": "state grossKg deltaKg packKg energyKwh peakCellC peakCoreC peakMpa tipMm",
}


def summarize(out):
    """Numeric summary with explicit domain failures, no traces or imputed zeros."""
    for path, fields in COLUMNS.items():
        group = out
        for component in path.split("."):
            group = group.get(component, {})
        for key in fields.split():
            yield path.replace(".", "_") + "_" + key, group.get(key)


def batch_rows(inputs=None, modules=None, *, source=None, cases=None):
    """Yield comparisons. With no filters, include the research and template records too.

    Pass an iterable of (source ID, design) pairs to compare variants. Standard
    defaults are resolved separately on each design before applying overrides.
    """
    cfg = validate_study(inputs)
    items = catalog()
    if source is not None and (
        cases is not None or source not in {r["origin"] for r in items.values()}
    ):
        raise ValueError("Choose a valid source or supply scenarios")
    if cases is None:
        cases = (
            (k, design(k)) for k, r in items.items() if source is None or r["origin"] == source
        )
    for index, (key, d) in enumerate(cases):
        r = items[key]
        if r["layout"] != d["layout"]:
            raise ValueError("Design layout and source must match")
        out = run(d, cfg, modules)
        yield {
            "index": index,
            "id": key,
            "name": r["name"],
            "origin": r["origin"],
            "variant": r.get("variant", ""),
            "coverage": grade(r),
            "source": reference(r),
            "omitted": r.get("omitted", ""),
            **dict(summarize(out)),
            **{"design_" + k: v for k, v in d.items()},
            **{"assumed_" + k: v for k, v in out["settings"].items()},
            "segments": json.dumps(cfg["segments"], separators=(",", ":")),
        }


def write_batch(stream, rows):
    """Stream rows in catalog order and preserve small quantities at full precision."""
    writer = None
    for row in rows:
        if writer is None:
            writer = csv.DictWriter(stream, fieldnames=tuple(row))
            writer.writeheader()
        writer.writerow({k: spreadsheet(v) if isinstance(v, str) else v for k, v in row.items()})
    if writer is None:
        raise ValueError("No designs in range")
