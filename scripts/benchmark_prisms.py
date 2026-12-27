"""Verify a completed full-span solution and publish only reproducible study files."""

import argparse
import csv
import gzip
import importlib
import json
import shutil
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

import meshio
import numpy as np

from . import prism_levels
from .verify_prisms import verify
from .verify_wall_heat import check as verify_heat

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "iaea" if (ROOT / "iaea").exists() else "aircraftplot"
V = importlib.import_module(PACKAGE + ".creative.volume")
J = importlib.import_module(V.__name__ + ".hybrid.job")
mission = importlib.import_module(V.__name__ + ".hybrid.mission")
DATA = ROOT / "examples/volume"
MODELS = {
    "cl-131": ("CRM · 等揚力 131", "CRM · matched lift 131", "rans", "bwb"),
    "cl-l1": ("CRM · 等揚力 L1", "CRM · matched lift L1", "rans", "bwb"),
    "fin-fsi": ("CRM · 尾翼付き全機", "CRM · WBNPTV", "vertical", "bwb"),
    "yaw": ("CRM · 主翼・胴体", "CRM · wing–body", "rans", "bwb"),
    "body": ("揚力胴体", "Lifting body", "su2", "bwb"),
    "fin": ("CRM · 尾翼付き全機", "CRM · WBNPTV", "vertical", "bwb"),
    "bwb": ("翼胴一体型", "Blended wing", "custom", "bwb"),
    "bwb24": ("翼胴一体型 · 24", "Blended wing · 24", "", "bwb"),
    "bwb24-fixed": ("翼胴一体型 · 24 · 固定", "Blended wing · 24 · fixed", "", "bwb"),
    "evlift24": ("電動垂直離着陸機 · 24", "Electric VTOL · 24", "", "evlift"),
    "electric32": ("電動の翼胴一体型 · 850 kg", "Electric blended wing · 850 kg", "", "new-bwb"),
    "evlift32": ("電動垂直離着陸機 · 32", "Electric VTOL · 32", "", "evlift"),
    "evlift48": ("電動垂直離着陸機 · 48", "Electric VTOL · 48", "", "evlift"),
    "evlift24-fixed": ("電動垂直離着陸機 · 24 · 固定", "Electric VTOL · 24 · fixed", "", "evlift"),
    "box24-fixed": ("箱翼 · 24 · 固定", "Box wing · 24 · fixed", "", "box"),
    "bwb32": ("翼胴一体型 · 32", "Blended wing · 32", "", "bwb"),
    "box24": ("箱翼 · 24", "Box wing · 24", "", "box"),
    "box32": ("箱翼 · 32", "Box wing · 32", "", "box"),
    "tube24": ("旅客機型 · 24", "Transport · 24", "", "oa-a320"),
    "tube32": ("旅客機型 · 32", "Transport · 32", "", "oa-a320"),
}
STATS = (
    "meanLift",
    "meanDrag",
    "meanSide",
    "maxDispMm",
    "maxMisesMPa",
    "minJ",
    "relative",
    "transferN",
    "transferNm",
)
BASE = "prisms"


def read(path):
    return json.loads(path.read_bytes())


def save(path, payload):
    path.write_text(
        json.dumps(payload, ensure_ascii=False, allow_nan=False, indent=2) + "\n", encoding="utf-8"
    )


def solve_parts(source, rec):
    p = rec["pressure"]
    body = V.Surface.load(
        source / "loads.stl",
        area_m2=rec["geometry"]["areaM2"],
        pressure=p,
        expected=rec["geometry"]["sha256"],
        tetra=source / "loads.tet",
        expected_tetra=rec["tetraSha256"],
    )
    results = {}
    for mode in ("pressure", "shear", "total"):
        s = V.solve(
            body, dict(rec["volume"]["settings"], wallLoad=mode), budget=384, fields=False
        ).stats
        if s["solidState"] != "converged" or not s["minJ"] > 0:
            raise ValueError("Unsettled structural benchmark")
        results[mode] = {k: s[k] for k in STATS}
    return results, int(s["solidCells"])


def preview(source, dest, *, heat_id=None):
    """Small display-only wall for the interactive gallery, built from both VTKs."""
    skin = meshio.read(source / "skin.vtk")
    solid = meshio.read(source / "solid.vtk")
    f = skin.point_data
    nodes = {tuple(p): i for i, p in enumerate(solid.points)}
    rows = np.array([nodes[tuple(p)] for p in skin.points])
    magnitude = np.linalg.norm(solid.point_data["displacement_m"][rows], axis=1) * 1000
    positions = skin.points + f.get("CFD_wall_displacement_m", np.zeros_like(skin.points))
    data = np.column_stack(
        (
            positions,
            f["steady_temperature_C" if heat_id else "interpolated_Cp"],
            f["interpolated_Cf_magnitude"],
            f["interpolated_y_plus"],
            magnitude,
        )
    ).astype("<f4")
    if not np.isfinite(data).all() or data.shape[1] != 7:
        raise ValueError("Invalid surface field")
    points, indices = np.unique(data, axis=0, return_inverse=True)
    tri = indices.reshape(-1)[skin.cells_dict["triangle"]]
    raw = points.tobytes() + tri.astype("<u4").tobytes()
    name = f"{heat_id}.bin.gz" if heat_id else "wall.bin.gz"
    (dest / name).write_bytes(gzip.compress(raw, mtime=0))
    return {
        "schema": "aero-heated-preview/1" if heat_id else "aero-wall-preview/1",
        "points": len(points),
        "triangles": len(tri),
        "bytes": len(raw),
        "sha256": sha256(raw).hexdigest(),
    }


def bundle(source, name, target, *, archive=None, power=None, leg=None, draft=None):
    ja, en, geom, design = MODELS[name]
    study = target / ("sa-" + name)
    if study.exists():
        raise FileExistsError(study)
    check = verify(source)
    rec = read(source / "loads.json")
    p = rec["pressure"]
    audit = read(source / "audit.json")
    parts, tets = solve_parts(source, rec)
    moved = p["schema"] == "aero-viscous-fsi/1"
    if not (
        audit["settled"]
        and p["logRho"] <= -9
        and p["logNu"] <= -7
        and abs(parts["total"]["meanLift"] - audit["full"]["CL"]) < 2e-8
        and abs(parts["total"]["meanDrag"] - audit["full"]["CD"]) < 2e-8
    ):
        raise ValueError("Unverified RANS or load transfer")
    report = {
        "id": study.name,
        "ja": ja,
        "en": en,
        "geometry": geom,
        "design": design,
        "coupled": moved,
        "solidCells": tets,
        "parts": parts,
        "verification": check,
    }
    if draft:
        lib = importlib.import_module(PACKAGE + ".creative")
        raw = read(draft)
        d = lib.validate(raw["design"])
        if (
            raw["schema"] != "aero-design/1"
            or raw["id"] != design
            or lib.catalog()[design]["layout"] != d["layout"]
            or not archive
            or geom
        ):
            raise ValueError("Check the custom design file")
        report["draft"] = {
            "id": design,
            "name": raw["name"],
            "paint": raw["paint"],
            "d": d,
            "engineering": lib.engineering.validate_study(raw.get("engineering")),
        }
        job = J.Job.read(archive)
        if mission.cruise(d, angle=job.conditions.angle, resolution=32).metadata != job.metadata:
            raise ValueError("Regenerated cruise grid or conditions differ")
    settings = V.settings(rec["volume"]["settings"])
    if settings["thermalLoad"] != "off":
        report["thermal"] = verify_heat(source / "solid.vtk", source / "skin.vtk", settings)
        stats = read(source / "stats.json")
        report["thermal"].update(
            {k: stats[k] for k in ("inputW", "rejectedW", "minC", "meanC", "maxC", "heatResidual")}
        )
    if (power is None) != (leg is None):
        raise ValueError("Use --power and --leg together")
    target.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=target) as tmp:
        dest = Path(tmp) / "result"
        dest.mkdir()
        for fn in ("loads.stl", "loads.tet"):
            if geom:
                if (DATA / geom / fn).read_bytes() != (source / fn).read_bytes():
                    raise ValueError("Geometry mismatch")
            else:
                shutil.copyfile(source / fn, dest / fn)
        for fn in ("loads.json", "audit.json", "flow.vtk.gz", "flow.fields.json"):
            shutil.copyfile(source / fn, dest / fn)
        if geom == "rans":
            for fn in ("history.csv", "wing.cfg", "grid.json"):
                shutil.copyfile(source / fn, dest / fn)
        else:
            if not archive:
                raise ValueError("Provide the input job for this case")
            j = J.Job.read(archive)
            if j.metadata != read(source.parent / "coupling.json")["job"]:
                raise ValueError("Different input")
            j.write(dest / "job.zip")
            if power is not None:
                data = read(power)
                pack = mission.from_report(power, j, leg)
                if (
                    data["design"] != design
                    or data["state"] != j.conditions.scales
                    or any(settings[k] != v for k, v in pack.items())
                ):
                    raise ValueError("The power segment does not match the mechanical inputs")
                if draft:
                    b = data["battery"]["pack"]
                    actual = mission.battery(
                        d, report["draft"]["engineering"], arrangement=(b["series"], b["parallel"])
                    )
                    if actual != data["battery"]:
                        raise ValueError("Cannot reproduce the selected battery")
                report["leg"] = leg
                save(dest / "power.json", data)
            for i in range(1, len(audit["stages"]) + 1):
                for fn in ("history.csv", "wing.cfg"):
                    full = f"stage-{i:02d}-{fn}"
                    shutil.copyfile(source / full, dest / full)
            for fn in ("coupling.json", "coupling.csv"):
                shutil.copyfile(source.parent / fn, dest / fn)
        report["preview"] = preview(source, dest)
        save(dest / "study.json", report)
        dest.rename(study)
    return report


def comparison(target):
    rows = []
    for folder in sorted(target.glob("sa-*/study.json")):
        study = read(folder)
        a = read(folder.parent / "audit.json")
        rec = read(folder.parent / "loads.json")
        p = rec["pressure"]
        scale = p["dynamicPa"] * a["refAreaM2"]
        mass = (
            None
            if study["geometry"]
            else importlib.import_module(PACKAGE + ".creative").design(study["design"])["mass"]
        )
        if "draft" in study:
            mass = study["draft"]["d"]["mass"]
        for mode, part in study["parts"].items():
            rows.append(
                {
                    "case": study["id"],
                    "coupled": study["coupled"],
                    "wallLoad": mode,
                    "mach": p["mach"],
                    "angle": p["angle"],
                    "sideslip": p["sideslip"],
                    "reynolds": p["reynolds"],
                    "dynamicPa": p["dynamicPa"],
                    "areaM2": a["refAreaM2"],
                    "velocityMS": a["scales"]["velocityMS"],
                    "liftN": scale * a["full"]["CL"],
                    "dragN": scale * a["full"]["CD"],
                    "grossKg": mass,
                    "liftWeightRatio": scale * a["full"]["CL"] / (9.80665 * mass) if mass else None,
                    "weightCL": 9.80665 * mass / scale if mass else None,
                    "fluidCells": p["cells"],
                    "prisms": a.get("prisms", 0),
                    "solidCells": study["solidCells"],
                    "iterations": p["iterations"],
                    "logRho": p["logRho"],
                    "logNu": p["logNu"],
                    "medianYPlus": a["yPlus"]["median"],
                    "maxYPlus": a["yPlus"]["max"],
                    "packKg": rec["volume"]["settings"].get("payloadKg", 0),
                    "heatW": study.get("thermal", {}).get("inputW", 0),
                    "maxC": study.get("thermal", {}).get("maxC", ""),
                    **a["full"],
                    **part,
                }
            )
    with (target / "comparison.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("name", choices=tuple(MODELS))
    p.add_argument("source", type=Path, help="Converged result folder")
    p.add_argument("--output", type=Path, default=DATA / BASE)
    p.add_argument("--job", type=Path)
    p.add_argument("--power", type=Path, help="Original cruise report")
    p.add_argument("--leg", type=int)
    p.add_argument("--draft", type=Path, help="Edited cruise design for the N=32 example")
    a = p.parse_args()
    result = bundle(
        a.source, a.name, a.output, archive=a.job, power=a.power, leg=a.leg, draft=a.draft
    )
    comparison(a.output)
    _, levels = prism_levels.table(a.output)
    if levels:
        (a.output / "levels.csv").write_bytes(levels)
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
