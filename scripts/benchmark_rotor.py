"""Compare equivalent cell formats at fixed hover power on 13 multirotor models.

The full thermal histories, deformed fields and modal vectors are kept in a
separate directory for archival. Re-run only the selected models with --ids.
"""

import argparse
import importlib
import json
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

import meshio

from . import rotor_web, verify_modes
from .benchmark_expansion import V, X, lib, read, save, sizing, verify
from .package_prisms import archive
from .verify_transient import verify_history

rotor = importlib.import_module(lib.__name__ + ".rotor")
cli = importlib.import_module(lib.__name__ + ".__main__")
modes = importlib.import_module(V.__name__ + ".modes")


def solve_pack(path, pair, key, d, config):
    cfg = lib.engineering.study(config)
    design = cli.report(key, d) | {"engineering": cfg}
    save(path.with_suffix(".json"), design)
    electrical = lib.engineering.run(d, cfg, ["battery"])
    settings = electrical["settings"]
    search = electrical["battery"]
    info = {
        "state": search["state"],
        "feasible": search["feasible"],
        "massBudgetKg": settings["budgetKg"],
        "volumeBudgetL": settings["budgetL"],
        "lowerKg": search["minimum"]["kg"],
        "lowerL": search["minimum"]["liters"],
        "rejected": search["rejected"],
    }
    if not search["feasible"]:
        return info

    result = sizing.select(pair, key, d, cfg)
    sizing.save(path, pair, result)
    # Enumerate each distinct cell count once, checking even rejected counts.
    combos = {}
    for item in search["candidates"]:
        n = item["series"]
        for p in range(item["minParallel"], item["maxParallel"] + 1):
            combos[n * p] = min(combos.get(n * p, (n, p)), (n, p))
    tried = [r["cells"] for r in result.rows]
    if tried != sorted(combos)[: len(tried)] or any(
        combos[r["cells"]] != (r["series"], r["parallel"])
        or (r["peakCellC"] <= result.target) != (result.state == "ok" and r == result.rows[-1])
        for r in result.rows
    ):
        raise ValueError("Unexpected integer search order or limit")
    info.update(state=result.state, trials=result.rows)
    if result.state != "ok":
        if len(tried) != len(combos):
            raise ValueError("Exhaustive search stopped early")
        return info

    history, battery = result.history, result.battery
    heat = path / "mission"
    independent = verify_history(pair.tetra, battery, history.summary, heat)
    response = []
    for i, row in enumerate(history.summary["legEnds"][1:]):
        solid, meta = X.segment_end(pair, history, i)
        output = path / f"stress-{i + 1:03}.vtk"
        output.write_bytes(solid.vtk("solid"))
        thermal = meshio.read(heat / f"solid-{i + 1:03}.vtk")
        check = verify(output, meta, thermal, history.summary["parameters"]["initialC"])
        save(output.with_suffix(".json"), {**meta, "verification": check})
        response.append(
            {
                "leg": row["kind"],
                "seconds": row["seconds"],
                "cellC": row["cellC"],
                **{
                    k: meta["stats"][k]
                    for k in (
                        "maxDispMm",
                        "maxMisesMPa",
                        "misesP99MPa",
                        "relative",
                        "minJ",
                        "minC",
                        "maxC",
                    )
                },
                "checks": check,
            }
        )
    info.update(
        response=response,
        reference=independent,
        trace=[[v[k] for k in ("seconds", "cellC", "minC", "maxC")] for v in history.trace],
    )
    return info


def solve(key, dest):
    d = lib.design(key)
    with TemporaryDirectory(dir=dest) as tmp:
        folder = Path(tmp) / key
        folder.mkdir()
        pair = sizing.paired.generate(d, 24, scale=8)
        digest = sha256(pair.tetra).hexdigest()
        if digest != pair.report["tetraSHA256"]:
            raise ValueError("Missing solid grid")
        save(folder / "grid.json", pair.report)
        result = modes.solve(pair.tetra, d["mass"])
        residual = verify_modes.check(pair.tetra, result)
        (folder / "modes.vtk").write_bytes(result.vtk(pair.tetra))
        save(folder / "modes.json", result.summary | {"comparison": residual})
        cases = {}
        for name, config in rotor.pack_options().items():
            row = solve_pack(folder / name, pair, key, d, config)
            cases[name] = row
            print(key, name, row["state"], len(row.get("trials", [])), flush=True)
        item = {
            "id": key,
            "design": d,
            "tetraSHA256": digest,
            "modes": result.summary["modes"],
            "dofs": result.summary["dofs"],
            "elements": result.summary["solidCells"],
            "residual": residual,
            "packs": cases,
        }
        save(folder / "comparison.json", item)
        folder.rename(dest / key)
    return item


def package(folder, output):
    """Archive only the checked tables and fields needed to replay this study."""
    base = Path(__file__).resolve().parents[1]
    example = base / "examples/rotor"
    packs = read(folder / "packs.json")
    rotor_web.check_packs(lib, packs)
    notice = (example / "README.md").read_text("utf-8")
    with archive(output, notice=notice) as add:
        add("packs.json", folder / "packs.json")
        add("hover.csv", rotor.table(rotor.study()).encode("utf-8-sig"))
        add("multirotors.json", lib.DATA / "multirotors.json")
        for row in packs["cases"]:
            key = row["id"]
            case = folder / key
            if row != read(case / "comparison.json"):
                raise ValueError("Configuration mismatch")
            for name in ("grid.json", "comparison.json", "modes.json", "modes.vtk"):
                add(key + "/" + name, case / name)
            for label, entry in row["packs"].items():
                name = label + ".json"
                design = read(case / name)
                if design["design"] != row["design"]:
                    raise ValueError("Mismatched input")
                add(key + "/" + name, case / name)
                if entry["state"] != "ok":
                    continue
                pack = case / label
                fixed = (
                    "selection.json",
                    "evaluations.csv",
                    "battery.json",
                    "loads.stl",
                    "mission/history.csv",
                    "mission/solid.vtk.series",
                    "mission/transient.json",
                )
                for name in fixed:
                    add(key + "/" + label + "/" + name, pack / name)
                add(key + "/" + label + "/loads.tet", pack / "loads.tet", row["tetraSHA256"])
                for i in range(4):
                    name = f"mission/solid-{i:03}.vtk"
                    add(key + "/" + label + "/" + name, pack / name)
                    if not i:
                        continue
                    for ext in ("vtk", "json"):
                        name = f"stress-{i:03}." + ext
                        add(key + "/" + label + "/" + name, pack / name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--ids", nargs="+", choices=list(rotor.REFERENCES))
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--archive", type=Path, help="Verified ZIP after a full run")
    args = parser.parse_args()
    if args.archive and args.ids:
        parser.error("--archive requires all configurations")
    folder = args.directory
    folder.mkdir(parents=True, exist_ok=args.resume)
    rows = []
    for key in args.ids or rotor.REFERENCES:
        if args.resume and (folder / key).exists():
            row = read(folder / key / "comparison.json")
            if row["id"] != key or row["design"] != lib.design(key):
                raise ValueError("Stale design " + key)
            for name, cfg in rotor.pack_options().items():
                old = read(folder / key / (name + ".json"))
                if old["engineering"] != lib.engineering.study(cfg):
                    raise ValueError("Changed battery study " + key)
        else:
            row = solve(key, folder)
        rows.append(row)
    summary = {
        "schema": "aero-rotor-packs/1",
        "formats": rotor.pack_options(),
        "trace": ["seconds", "cellC", "minC", "maxC"],
        "cases": rows,
    }
    (folder / "packs.json").write_text(
        json.dumps(summary, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf-8"
    )
    if args.archive:
        package(folder, args.archive)


if __name__ == "__main__":
    main()
