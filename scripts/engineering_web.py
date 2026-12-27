"""Generate the shared web kernel, test cases and downloadable studies."""

import importlib
import inspect
import json
from zipfile import ZIP_DEFLATED, ZipFile

import pscript

from . import x57_web


def _json(path, data):
    path.write_text(
        json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")),
        encoding="utf8",
    )


def build_engineering(lib, root, dist, public):
    namespace = lib.__name__ + ".engineering"
    e = importlib.import_module(namespace)
    cli = importlib.import_module(namespace + ".__main__")
    batch = importlib.import_module(namespace + ".batch")
    parts = []
    for name in (
        "mission",
        "thermal",
        "structure",
        "beam_grid",
        "plasticity",
        "restraint",
        "battery",
        "analysis",
    ):
        module = importlib.import_module(namespace + "." + name)
        parts.append(inspect.getsource(module).split("# Shared with the browser", 1)[1])
    js = pscript.py2js("\n".join(parts), docstrings=False)
    external = {k for k in js.meta["vars_unknown"] if not k.startswith("Math.")}
    if external != {"evaluate"}:
        raise RuntimeError(f"Unexpected engineering kernel references: {external}")
    (dist / "engineering.js").write_text(
        "// " + namespace + " · generated with PScript · licenses/pscript.txt\n"
        "import { evaluate } from './kernel.js'\n"
        + str(js)
        + "\nexport { engineering_defaults, engineering_analysis, beam_grid, vtk_text, pack_trial }\n",
        encoding="utf8",
    )
    (dist / "engineering.d.ts").write_text(
        """import type { Design, Results } from '../creative/types'
import type { Config, Segment, Analysis, Module, Beam, Pack } from '../creative/engineering/types'
export type Grid = {points:number[][];cells:number[][]}
export function pack_trial(legs:Segment[], c:Config, series:number, parallel:number, detail:boolean): Pack | {state:'current'|'temperature'|'power'|'reserve'|'voltage'}
export function beam_grid(d: Design, b: Beam, c: Config): Grid
export function vtk_text(grid:Grid): string
export function engineering_defaults(d: Design, o: Results, base: Config): Config
export function engineering_analysis(d: Design, o: Results, c: Config, legs: Segment[], modules: Module[]): Analysis
""",
        encoding="utf8",
    )
    directory = root / "examples/engineering"
    exercises = json.loads((directory / "conditions.json").read_text(encoding="utf8"))
    output = public / "examples/engineering"
    output.mkdir(parents=True, exist_ok=True)
    x57 = x57_web.publish(lib, directory / "x57", output, dist)
    _json(
        dist / "study.json",
        {
            "fields": e.FIELDS,
            "choices": e.CHOICES,
            "integers": e.INTEGER,
            "base": e.BASE,
            "modules": e.MODULES,
            "columns": {k: v.split() for k, v in batch.COLUMNS.items()},
            "limits": e.LEG_BOUNDS,
            "exercises": exercises,
            "x57": x57,
            "schema": e.SCHEMA,
        },
    )
    checks = []
    with ZipFile(output / "engineering-examples.zip", "w", compression=ZIP_DEFLATED) as z:
        for name in ("conditions.json", "duty.json", "README.md"):
            z.write(directory / name, name)
        z.write(root / "ENGINEERING.md", "ENGINEERING.md")
        z.write(root / "LICENSE", "LICENSE")
        sweep = output / "box-600-engineering.csv"
        cases = (("box", d) for d in lib.explore(lib.design("box"), "table6"))
        with sweep.open("w", encoding="utf-8-sig", newline="") as f:
            batch.write_batch(f, batch.batch_rows(cases=cases))
        z.write(sweep, sweep.name)
        for key, item in exercises.items():
            d = lib.design(key)
            cfg = e.study(item["settings"])
            result = e.run(d, cfg)
            if item["module"] not in e.MODULES:
                raise ValueError("Unknown study " + item["module"])
            _json(
                output / (key + ".json"),
                cli.report(key, d) | {"engineering": cfg, "analysis": result},
            )
            with (output / (key + ".csv")).open("w", encoding="utf-8-sig", newline="") as f:
                cli.write_csv(f, result)
            grid = cli.beam_grid(d, result["structure"], result["settings"])
            (output / (key + ".vtk")).write_text(cli.vtk_text(grid), encoding="ascii")
            for ext in (".csv", ".json", ".vtk"):
                z.write(output / (key + ext), key + ext)
            checks.append([d, cfg, result])
    for key, settings in [
        ("new-multi", {"objective": "loss", "coolingW": 0}),
        ("new-helo", {"reversal": "reverse"}),
        ("new-gyro", {}),
        ("new-sail", {}),
        ("new-jet", {"profile": "electric"}),
        (
            "evlift",
            {
                "elements": 48,
                "podKg": 50,
                "podPct": 35,
                "gLoad": -1.8,
                "momentScale": 3.2,
                "reversal": "reverse",
            },
        ),
        ("x57", {"budgetKg": 1}),
        ("box", {"momentScale": 3, "hardeningGpa": 0}),
        ("box", {"distribution": "uniform", "momentScale": 1.2, "elements": 16}),
        ("solar", {"profile": "manual", "cellMohm": 0, "cellUA": 0, "ambientShift": -5}),
    ]:
        custom = (
            [
                {"powerKw": 0.15, "minutes": 5, "ambientC": 30},
                {"powerKw": 0, "minutes": 15, "ambientC": -5},
            ]
            if settings.get("profile") == "manual"
            else []
        )
        cfg = e.study(settings, custom)
        d = lib.design(key)
        checks.append([d, cfg, e.run(d, cfg)])
    _json(dist / "engineering-parity.json", checks)
