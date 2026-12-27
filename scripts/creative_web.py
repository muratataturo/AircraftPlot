"""Build static, independently attributed datasets and translate the Python core.

The generated modules are only inputs for Vite. No Python runtime or API
is needed in a deployed site. Python and browser parity is checked in CI.
"""

import importlib.metadata as meta
import inspect
import json
import shutil
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import pscript

from scripts.airframe_web import publish as publish_airframes
from scripts.balance_web import publish as publish_balance
from scripts.engineering_web import build_engineering
from scripts.placement_web import publish as publish_placement
from scripts.pressure_web import publish as publish_pressure
from scripts.quadratic_web import publish as publish_quadratic
from scripts.refinement_web import publish as publish_refined
from scripts.rotor_web import publish as publish_rotors
from scripts.s10_web import publish as publish_s10
from scripts.sources.literature import EXCLUDE, RULES
from scripts.volume_web import build_volume
from scripts.wake_web import publish as publish_wake

BASE = Path(__file__).resolve().parents[1]
DIST = BASE / "web/src/generated"
PUBLIC = BASE / "web/public"


def translate(module, functions, declarations):
    src = inspect.getsource(module).split("import math as Math\n", 1)[1]
    out = str(pscript.py2js(src, docstrings=False))
    file = DIST / module.__name__.split(".")[-1]
    file.with_suffix(".js").write_text(
        "// Python source: "
        + module.__name__
        + " · PScript (BSD) · licenses/pscript.txt\n"
        + out
        + "\nexport { "
        + ", ".join(functions)
        + " }\n",
        encoding="utf8",
    )
    file.with_suffix(".d.ts").write_text(declarations + "\n", encoding="utf8")


def encode(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()


def blocks(origin, rows, output):
    """Allow one aircraft to open before the entire world table arrives."""
    if origin == "world":
        rows = sorted(rows, key=lambda row: int(row["id"][1:].split("-")[0]))
    prefix = rows[0]["id"].split("-")[0] + "-" if origin != "world" else "w"
    index = 0
    sizes = []
    while index < len(rows):
        end = min(index + 1450, len(rows))
        # Keep all variants from one article in a single request.
        while end < len(rows) and origin == "world" and rows[end]["rev"] == rows[end - 1]["rev"]:
            end += 1
        group = rows[index:end]
        columns = list(dict.fromkeys(k for row in group for k in row if k != "origin"))
        data = encode(
            {
                "origin": origin,
                "fields": columns,
                "values": [[row.get(k) for k in columns] for row in group],
            }
        )
        filename = origin + "-" + sha256(data).hexdigest()[:12] + ".json"
        (output / filename).write_bytes(data)
        sizes.append(
            {
                "file": filename,
                "count": len(group),
                "prefix": prefix,
                "first": int(group[0]["id"][1:].split("-")[0]) if origin == "world" else 0,
                "last": int(group[-1]["id"][1:].split("-")[0]) if origin == "world" else 0,
            }
        )
        index = end
    return sizes


def publish_examples(lib):
    """Keep the downloadable starting designs, models and sweep in sync."""
    import importlib

    cli = importlib.import_module(lib.__name__ + ".__main__")
    glb = importlib.import_module(lib.__name__ + ".glb").glb
    folder = BASE / "examples"
    output = PUBLIC / "examples"
    output.mkdir(parents=True, exist_ok=True)
    sweep = output / "box-600.csv"
    cases = (("box", d) for d in lib.explore(lib.design("box"), "table6"))
    with sweep.open("w", encoding="utf-8-sig", newline="") as f:
        cli.batch(f, cases=cases)
    with ZipFile(output / "creative-examples.zip", "w", compression=ZIP_DEFLATED) as bundle:
        bundle.write(folder / "README.md", "README.md")
        bundle.write(sweep, sweep.name)
        for key in ("box", "bwb", "evlift", "solar", "freya"):
            data = folder / (key + ".json")
            item = cli.report(key)
            if json.loads(data.read_text(encoding="utf8"))["design"] != item["design"]:
                raise ValueError(f"Outdated starting design in {data.name}")
            shutil.copyfile(data, output / data.name)
            bundle.write(data, data.name)
            model = output / (key + ".glb")
            model.write_bytes(glb(item["design"], item["paint"], item["name"], item["source"]))
            bundle.write(model, model.name)


def build(lib):
    DIST.mkdir(parents=True, exist_ok=True)
    publish_examples(lib)
    build_engineering(lib, BASE, DIST, PUBLIC)
    build_volume(lib, BASE, DIST, PUBLIC)
    publish_rotors(lib, BASE, DIST, PUBLIC)
    publish_wake(lib, BASE, DIST, PUBLIC)
    publish_s10(lib, BASE, DIST, PUBLIC)
    publish_balance(lib, BASE, DIST, PUBLIC)
    publish_placement(lib, BASE, DIST, PUBLIC)
    publish_airframes(
        BASE / "examples/volume/prisms/airframes", PUBLIC / "examples/airframes", DIST
    )
    publish_refined(BASE / "examples/volume/prisms/refined", PUBLIC / "examples/refined", DIST)
    publish_quadratic(
        BASE / "examples/volume/prisms/quadratic", PUBLIC / "examples/quadratic", DIST
    )
    publish_pressure(
        BASE / "examples/volume/prisms/pressure", PUBLIC / "examples/pressure", generated=DIST
    )
    licenses = PUBLIC / "licenses"
    licenses.mkdir(parents=True, exist_ok=True)
    entry = next(p for p in meta.files("pscript") if str(p).endswith("/LICENSE"))
    shutil.copyfile(entry.locate(), licenses / "pscript.txt")
    for name in ["FAST-LICENSE.txt", "GPL-3.0.txt", "SOURCES.md"]:
        shutil.copyfile(lib.DATA / name, licenses / name)
    translate(
        lib.kernel,
        ["evaluate", "air", "box_mass", "lifting_line", "variations", "mass_balance"],
        """import type {Design, Results} from '../creative/types'
export function evaluate(input: Design): Results
export type Balance = {state:'input'|'unsupported'|'domain'|'limit';trace:number[][]} | {state:'ok';mass:number;storage:number;energy:number;trace:number[][]}
export function mass_balance(input:Design,fixedKg:number,usable:number):Balance
export function variations(input: Design, mode:'grid'|'ideas'|'table6',seed:number): Partial<Design>[]
export function air(alt: number): [number,number]
export function box_mass(b: number,s: number,w: number,taper: number): number | null
export function lifting_line(b: number,s: number,taper: number,twist: number,cl: number): [number,number]""",
    )
    import importlib

    incidence = importlib.import_module(lib.__name__ + ".volume.incidence")
    translate(
        incidence,
        ["next_trial", "resultant", "seeded"],
        """export type SearchState = 'sample'|'matched'|'unbracketed'|'resolution'|'limit'
export function next_trial(lo:number,hi:number,tol:number,limit:number,points:number[][]):[SearchState,number]
export function seeded(lo:number,hi:number,tol:number,limit:number,points:number[][],initial:number|null):[SearchState,number]
export function resultant(scale:number,length:number,angle:number,beta:number,cl:number,cd:number,cmy:number,mass:number,ax:number,ay:number,az:number,armX:number,armZ:number):[number,number,number,number,number|null,number]""",
    )

    loft = importlib.import_module(lib.__name__ + ".loft")
    translate(
        loft,
        ["surfaces"],
        """import type {Design} from '../creative/types'
export type Bundle=[string,string,number,number[],number[]]
export function surfaces(d: Design, detailed?: boolean, seal?: boolean):Bundle[]""",
    )
    from importlib import import_module

    rotor = import_module(lib.__name__ + ".rotor")
    catalog = lib.catalog()
    archived = lib.catalog(archived=True)
    replay = []
    for key in rotor.REFERENCES:
        old = archived[key]
        replay.append(
            {
                **old,
                "base": lib.design(key, archived=True),
                "link": lib.reference(old),
                "grade": lib.grade(old),
                "snapshot": "v1.8",
            }
        )
    (DIST / "survey-replay.json").write_bytes(encode(replay))
    (DIST / "rotor.json").write_bytes(encode(rotor.study()))
    (DIST / "rotor-settings.json").write_bytes(encode(rotor.pack_options()))
    files = {}
    demos = []
    fields = list(lib.design())
    models = PUBLIC / "models"
    models.mkdir(exist_ok=True)
    for origin in [*lib.SOURCES, "new"]:
        rows = []
        for key, r in catalog.items():
            if origin != r["origin"]:
                continue
            d = lib.design(key)
            if origin in ("studies", "new"):
                demos.append(r | {"base": d, "grade": origin, "link": lib.reference(r)})
            else:
                rows.append(
                    {
                        **r,
                        **({"link": lib.reference(r)} if origin == "openap" else {}),
                        "grade": lib.grade(r),
                        "base": [d[x] for x in fields],
                    }
                )
        if not rows:
            continue
        files[origin] = {
            "blocks": blocks(origin, rows, models),
            "count": len(rows),
            "link": lib.reference(rows[0]) if origin != "world" else "",
        }
    papers_path = lib.DATA / "papers.json"
    papers = json.loads(papers_path.read_text(encoding="utf8")) if papers_path.exists() else []
    paper_bytes = encode(papers)
    paper_file = "papers-" + sha256(paper_bytes).hexdigest()[:12] + ".json"
    (models / paper_file).write_bytes(paper_bytes)
    (DIST / "themes.json").write_bytes(encode({"rules": RULES, "exclude": EXCLUDE.pattern}))
    config = {
        "papers": {"file": paper_file, "count": len(papers)},
        "analyses": json.loads((lib.DATA / "analyses.json").read_text(encoding="utf-8")),
        "profiles": lib.PROFILES,
        "limits": lib.LIMITS,
        "options": lib.OPTIONS,
        "demos": demos,
        "files": files,
        "fields": fields,
    }
    (DIST / "creative.json").write_bytes(encode(config))
    examples = []
    for r in demos:
        d = r["base"]
        examples.append([d, lib.analyze(d)])
        if r.get("pair"):
            d = d | r["pair"]
            examples.append([d, lib.analyze(d)])
    for d in [
        lib.design("w173462", solver="line"),
        lib.design("w1491866"),
        lib.design("fast-a320-214"),
        lib.design("w7045"),
        lib.design("box", span=28),
        lib.design("new-sail", solver="line", speed=16),
    ]:
        examples.append([d, lib.analyze(d)])
    for key in rotor.REFERENCES:
        d = lib.design(key)
        examples.append([d, lib.analyze(d)])
    (DIST / "parity.json").write_bytes(encode(examples))
