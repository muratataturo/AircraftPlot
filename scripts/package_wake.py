"""Publish computed wake fields and structural results with per-file SHA-256."""

from __future__ import annotations

import argparse
from hashlib import sha256
from pathlib import Path

from .benchmark_wake import AIR_TEST, RUNS, af, read, rotor, study
from .package_prisms import archive
from .prepare_wake import points
from .verify_wake import field_check

NOTICE = """# Hover wake study

See examples/wake in the v1.11.0 source release for the numerical assumptions,
commands, data dictionary, units, sources and limitations. Verify SHA256SUMS
from this directory. These example files work in both IAEA and AircraftPlot.

The disk model has prescribed uniform thrust and no swirl. It omits blade
motion, ground effect and rotor-to-rotor interference within each coaxial
pair. All aircraft solids, thermal properties and cell data are schematic.
The mean equilibrates only the vertical force. No airworthiness, operational
safety, product endurance or thermal limit can be inferred from these runs.

The scalar comparisons use digitized figures and Table I of Bauersfeld et al.
(2024), DOI and sources in examples/wake, https://arxiv.org/abs/2403.13321v3.
Figure readings carry uncertainty. The PDF and raw measurements are absent.
"""

BASE = ("checks.json", "field/field.json", "field/staggered.npz", "history.csv")
SOLID = (
    "battery.json",
    "evaluations.csv",
    "loads.tet",
    "loads.stl",
    "mission/history.csv",
    "mission/transient.json",
    "mission/solid.vtk.series",
    *(f"mission/solid-{i:03}.vtk" for i in range(4)),
    *(
        kind + suffix
        for kind in ("mechanical", "thermal", "combined")
        for suffix in (".json", ".vtk")
    ),
)


def members(src, name, record):
    key, version = name.split("-")
    frame = key in rotor.REFERENCES
    f, settings, ratio = study.storage.read(src / "field")
    info = read(src / ("airframe.json" if frame else "experiment.json"))
    if study.fields.describe(f) != info["flow" if frame else "run"]:
        raise ValueError(f"Different encoded flow values for {name}")
    if settings != af.Settings(**info["settings"]) or f.mesh != af.Mesh(**info["mesh"]):
        raise ValueError(f"Different settings for {name}")
    files = list(BASE)
    body = None
    if frame:
        b = info["balance"]
        files.extend(("loads.tet", "airframe.json", "compact.json", "standard.json"))
        tetra = (src / "loads.tet").read_bytes()
        if sha256(tetra).hexdigest() != info["tetraSHA256"]:
            raise ValueError("Mismatched tetrahedral mesh")
        body = af.Immersed(f.mesh, af.Plan.of(info["design"]), tetra, penalty=b["resistance"])
        if af.trimmed(body, f, b["density"])[0] != b:
            raise ValueError("Mismatched force transfer")
        if version == "n12":
            base = record["frames"][key]
            files.extend(("air.vtk", "loads.csv", "loads.stl", "loads.bin"))
            forces = (src / "loads.bin").read_bytes()
            if sha256(forces).hexdigest() != base["display"]["forces"]["sha256"]:
                raise ValueError("Mismatched structural loading")
            for p, item in info["packs"].items():
                files.append(p + "/selection.json")
                if item["state"] == "ok":
                    files.extend(p + "/" + n for n in SOLID)
        else:
            if key != AIR_TEST:
                raise ValueError("Mismatched airframe comparison")
            base = record["sensitivity"][version]
        if (
            base["power"] != info["power"]
            or base["balance"] != b
            or any(
                item["selected"] != base["packs"][fmt]["selected"]
                for fmt, item in info["packs"].items()
            )
        ):
            raise ValueError("Web and archive powers or packs disagree")
    else:
        files.extend(("experiment.json", "probes.csv"))
        if version == "n16":
            files.extend(m["id"] + ".vtk" for m in info["models"])
        base = record["laboratory"][key]["versions"][version]
        if base["points"] != points(src / "probes.csv") or base["models"] != info["models"]:
            raise ValueError("Inconsistent paper comparison")
    field_check(f, ratio, body)
    return sorted(files)


def package(root: Path, record: Path, out: Path, group: str):
    data = read(record)
    if data["order"] != RUNS:
        raise ValueError("Check wake case index")
    with archive(out, notice=NOTICE) as add:
        for name in RUNS:
            frame = name.split("-")[0] in rotor.REFERENCES
            if (group == "frames") != frame:
                continue
            src = root / name
            for item in members(src, name, data):
                if (src / item).resolve() != root.resolve() / name / item:
                    raise ValueError("Unexpected archive input directory")
                add(name + "/" + item, src / item)
            print("packed", name, flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("results", type=Path)
    p.add_argument("record", type=Path)
    p.add_argument("archive", type=Path)
    p.add_argument("--group", choices=("frames", "laboratory"), required=True)
    args = p.parse_args()
    package(args.results, args.record, args.archive, args.group)
