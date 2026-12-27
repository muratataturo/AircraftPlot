"""Replay the incidence search from the recorded CFD points before publishing."""

import csv
import gzip
import io
import json
import math
from hashlib import sha256
from importlib import import_module
from pathlib import Path
from shutil import copyfile

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "examples/volume/prisms/lift"
VOLUME = ("iaea" if (ROOT / "iaea").is_dir() else "aircraftplot") + ".creative.volume"
lift = import_module(VOLUME + ".rans.lift")
grid = lift.grid
NTF = {
    "CL": 0.5,
    "angle": 2.791,
    "CD": 0.02489,
    "CMy": -0.06313,
    "source": "https://www.aiaa-dpw.org/Workshop4/wind_tunnel_data_4.html",
}
CELLS = {"222": 159744, "212": 319488, "131": 425984, "L1": 1277952}
FLOW = {"mach": 0.85, "reynolds": 5000000, "temperature": 310.9277778, "sideslip": 0}
LIMITS = {"CD": 1e-5, "CL": 1e-4, "CMy": 1e-4, "CSF": 1e-5, "CFy": 1e-5, "CMx": 1e-4, "CMz": 1e-4}


def read(f):
    return json.loads(f.read_bytes())


def history(raw, a):
    """Independently check continuity and the last 100 iterations of all histories."""
    reader = csv.reader(io.StringIO(raw.decode("utf-8-sig")), skipinitialspace=True)
    keys = [k.strip().strip('"') for k in next(reader)]
    tail = []
    for i, cells in enumerate(reader):
        row = dict(zip(keys, map(float, cells), strict=True))
        if row["Inner_Iter"] != i or not all(map(math.isfinite, row.values())):
            raise ValueError("Invalid iteration history")
        tail.append(row)
        if len(tail) > 100:
            tail.pop(0)
    if len(tail) != 100:
        raise ValueError("Too few iterations")
    last = tail[-1]
    if (
        last["Inner_Iter"] + 1 != a["iterations"]
        or last["rms[Rho]"] != a["logRho"]
        or last["rms[nu]"] != a["logNu"]
        or any(last[k] != v for k, v in a["full"].items())
    ):
        raise ValueError("Final state differs from history")
    for k, limit in LIMITS.items():
        vals = [r[k] for r in tail]
        span = max(vals) - min(vals)
        if span > limit or span != a["range100"][k]:
            raise ValueError("Unexpected last-100 coefficient range")


def csv_bytes(rows):
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return out.getvalue().encode()


def verify(folder, key):
    result = read(folder / "lift.json")
    mesh = read(folder / "grid.json")
    level = "full-" + key
    if (
        result["level"] != level
        or mesh["level"] != level
        or result["flow"] != FLOW
        or result["meshSHA256"] != grid.MESHES[level]
        or mesh["meshSHA256"] != grid.MESHES[level]
        or mesh["sourceSHA256"] != grid.UGRID
        or mesh["halfDomain"]
        or mesh["cells"] != CELLS[key]
        or mesh["minVolumeM3"] <= 0
        or mesh["minGaussRatio"] <= 0
    ):
        raise ValueError("Unexpected grid or flow condition")

    def recorded(i, angle):
        prefix = f"run-{i:02d}"
        a = read(folder / (prefix + "-audit.json"))
        c = a["configuration"]
        opts = {k: v for k, v in c.items() if k != "level"}
        cfg = (folder / (prefix + "-wing.cfg")).read_bytes()
        raw = gzip.decompress((folder / (prefix + "-history.csv.gz")).read_bytes())
        if (
            c["angle"] != angle
            or c["level"] != level
            or c["restart"]
            or not c["full"]
            or any(c[k] != v for k, v in FLOW.items())
            or a["gridSHA256"] != grid.UGRID
            or a["refLengthM"] != grid.CHORD
            or a["refAreaM2"] != grid.AREA
            or a["momentCenterM"] != list(grid.ORIGIN)
            or cfg != grid.configuration(**opts).encode()
            or sha256(cfg).hexdigest() != a["sourceSHA256"]["wing.cfg"]
            or sha256(raw).hexdigest() != a["sourceSHA256"]["history.csv"]
        ):
            raise ValueError("Unmatched CFD operating point")
        history(raw, a)
        return lift.summarize(a, mesh["cells"])

    search = result["search"]
    if (
        search["targetCL"] != NTF["CL"]
        or search["tolerance"] > 0.0005
        or search["upper"] != NTF["angle"]
    ):
        raise ValueError("Unexpected lift target or fixed-incidence comparison")
    replay = lift.seek(
        recorded,
        search["lower"],
        search["upper"],
        NTF["CL"],
        tolerance=search["tolerance"],
        limit=search["limit"],
    )
    if (
        replay["state"] != "met"
        or len(replay["points"]) < 2
        or any(result[k] != v for k, v in replay.items())
        or csv_bytes(replay["points"]) != (folder / "points.csv").read_bytes()
    ):
        raise ValueError("The reported lift search differs from the solver histories")
    return replay


def collect(src):
    cases = []
    rows = []
    for key in CELLS:
        folder = src / key
        if not folder.exists():
            continue
        data = verify(folder, key)
        for p in data["points"]:
            rows.append(
                {
                    "level": key,
                    "selected": int(p["index"] == data["selected"]),
                    **p,
                    "deltaAngle": p["angle"] - NTF["angle"],
                    "deltaCDCounts": 10000 * (p["CD"] - NTF["CD"]),
                    "deltaCMy": p["CMy"] - NTF["CMy"],
                }
            )
        solid = "sa-cl-" + key.lower()
        if (src.parent / solid / "study.json").exists():
            final = data["points"][data["selected"]]
            a = read(src.parent / solid / "audit.json")
            if lift.summarize(a, final["cells"]) != {
                k: v for k, v in final.items() if k not in ("index", "errorCL")
            }:
                raise ValueError("Wrong operating point transferred to the structure")
        else:
            solid = None
        cases.append({"level": key, "solid": solid, **data})
    return {"ntf": NTF, "flow": FLOW, "cases": cases}, csv_bytes(rows) if rows else b""


def publish(src, target, dist):
    data, raw = collect(src)
    if raw:
        if raw != (src / "comparison.csv").read_bytes():
            raise ValueError("The matched-lift comparison table changed")
        for path in sorted(src.rglob("*")):
            if path.is_file() and not path.name.startswith("."):
                out = target / path.relative_to(src)
                out.parent.mkdir(parents=True, exist_ok=True)
                if path.name.endswith("-history.csv.gz"):
                    out.with_suffix("").write_bytes(gzip.decompress(path.read_bytes()))
                else:
                    copyfile(path, out)
    (dist / "matched-lift.json").write_text(
        json.dumps(data, allow_nan=False, separators=(",", ":")), encoding="utf-8"
    )
