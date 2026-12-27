"""Reconstruct each CFD and wind tunnel comparison before publishing. No solver or network needed."""

import gzip
import json
import struct
from hashlib import sha256
from importlib import import_module
from itertools import pairwise
from shutil import copyfile
from statistics import fmean

from .lift_web import CELLS, SRC, VOLUME, csv_bytes, read, verify

pressure = import_module(VOLUME + ".rans.pressure")
OBSERVATIONS = "2ac1fb5edd3663c8b0deeed5d67de91a8ca14e6d9ae7d2f9e0f02b0e8da42e4d"


AMES_OBSERVATIONS = "5bd224af2b0b5145772d96abe0229a202ddfe0abf86ebef46a5f41f1764b387e"


def observed(root, ames=False):
    key = "ames-" if ames else ""
    raw = gzip.decompress((root / f"{key}observations.json.gz").read_bytes())
    if sha256(raw).hexdigest() != (AMES_OBSERVATIONS if ames else OBSERVATIONS):
        raise ValueError("Changed tunnel measurements or station layout")
    return json.loads(raw)


def branch(records):
    """Filter original rows before interpolation. Both coordinates must increase."""
    values = []
    for r in records:
        pts = [p for p in r["points"] if 0.9 <= p["alpha"] <= 3.6]
        if any(a["point"] + 1 != b["point"] for a, b in pairwise(pts)):
            raise ValueError("Do not bridge missing pressure runs")
        values.append({"run": r["run"], "points": pts})
    return values


def check_panel(panel, station):
    c = panel["chord"]
    if not 20 <= panel["le"] < 46 or abs(c / station["nominalChord"] - 1) > 0.003:
        raise ValueError("Check chord length and leading edge")
    heights = []
    for side in ("upper", "lower"):
        rows = panel[side]
        if (
            not 20 <= len(rows) <= 80
            or rows[0][0] != 0
            or rows[-1][0] != 1
            or not all(0 <= s <= 1 and 2 <= z <= 9 and -4 < p < 2 for s, z, p in rows)
            or any(a[0] >= b[0] for a, b in pairwise(rows))
        ):
            raise ValueError("Invalid projected wall segment")
        a, b = next((u, v) for u, v in pairwise(rows) if u[0] <= 0.5 < v[0])
        heights.append(a[1] + (b[1] - a[1]) * (0.5 - a[0]) / (b[0] - a[0]))
    if heights[0] <= heights[1] or any(panel["upper"][k] != panel["lower"][k] for k in (0, -1)):
        raise ValueError("Upper and lower wing cuts must close in the correct order")


def compare(item, layout, series):
    for panel, station in zip(item["profiles"], layout, strict=True):
        check_panel(panel, station)
    cp = pressure.sample(layout, item["profiles"])
    deltas = [
        x - y for x, y in zip(cp, item["bilinear"], strict=True) if x is not None and y is not None
    ]
    q1 = pressure.stats(deltas)
    if (
        q1["n"] != 218
        or q1["max"] > 0.001
        or not 0 <= item["maxInverseM"] <= 1e-10
        or any((x is None) != (y is None) for x, y in zip(cp, item["bilinear"], strict=True))
    ):
        raise ValueError("Check bilinear transfer onto pressure taps")
    out = {"computed": cp, "q1": q1}
    for mode, field in (("alpha", "angle"), ("lift", "CL")):
        tunnel = pressure.match(series, mode, item["point"][field])
        score = pressure.score(layout, cp, tunnel["taps"])
        if score["all"]["n"] != (218 if series[0]["run"] in pressure.AMES else 213):
            raise ValueError("Check comparable interior readings")
        out[mode] = {**tunnel, **score}
    return {**item, **out}


def wall(root, item):
    spec = item["wall"]
    name = f"wall-{item['level']}-{item['point']['index']:02d}.bin"
    if spec["file"] != name:
        raise ValueError("Unexpected pressure file")
    b = gzip.decompress((root / (name + ".gz")).read_bytes())
    if len(b) != spec["bytes"] or sha256(b).hexdigest() != spec["sha256"]:
        raise ValueError("Pressure field differs from the solver export")
    n, m = struct.unpack_from("<II", b)
    if (
        not 1000 <= m <= 30000
        or n != m + 2
        or len(b) != 8 + 16 * (n + m)
        or max(struct.unpack_from(f"<{m * 4}I", b, 8 + 16 * n)) >= n
    ):
        raise ValueError("Invalid full-span mesh")
    for x, y, z, p in struct.iter_unpack("<ffff", b[8 : 8 + 16 * n]):
        if not (2 < x < 66 and -30 < y < 30 and 2 < z < 9 and -10 < p < 5):
            raise ValueError("Invalid CRM pressure field")
    return b


def facility(root, published, ames):
    data = observed(root, ames)
    prefix = "ames-" if ames else ""
    records = branch(data["records"])
    cases = []
    for key in CELLS:
        src = published / key
        archive = root / f"{prefix}{key}.json.gz"
        if not archive.exists() and not src.exists():
            continue
        replay = verify(src, key)
        fields = json.loads(gzip.decompress(archive.read_bytes()))
        for i, (p, item) in enumerate(zip(replay["points"], fields, strict=True)):
            audit = read(src / f"run-{i:02d}-audit.json")
            if (
                item["level"] != key
                or p != item["point"]
                or item["selected"] != (replay["selected"] == i)
                or not 0 <= item["maxMirror"] <= 1e-5
                or not 0 <= item["maxVtu"] <= 2e-6
                or item["source"]
                != {n: audit["sourceSHA256"][n] for n in ("surface.csv", "surface.vtu")}
            ):
                raise ValueError("Wall not matched to the selected RANS calculation")
            wall(root, item)
            cases.append(compare(item, data["layout"], records))
    if not cases:
        raise ValueError("Missing pressure cases")
    return {
        "layout": data["layout"],
        "records": records,
        "cases": cases,
        "sources": data["sources"],
        "panel": pressure.PANEL,
        "database": pressure.DATABASE,
    }


def single_tables(data):
    runs = tuple(r["run"] for r in data["records"])
    lab = "Ames" if runs == pressure.AMES else "NTF"
    """Emit tables with run weights and flags, in original pressure-file order."""
    samples = []
    summary = []
    weights = []
    for case in data["cases"]:
        p = case["point"]
        for key in ("lift", "alpha"):
            comp = case[key]
            ref = {
                "level": case["level"],
                "index": p["index"],
                "selected": int(case["selected"]),
                "alpha": p["angle"],
                "CL": p["CL"],
                "matched": key,
            }
            for w in comp["weights"]:
                weights.append({**ref, **{lab + "_" + k: v for k, v in w.items()}})
            for label, res in [
                ("all", comp["all"]),
                *((s["eta"], q) for s, q in zip(data["layout"], comp["byStation"], strict=True)),
            ]:
                summary.append({**ref, "eta": label, "runs": len(comp["weights"]), **res})
            for s in data["layout"]:
                for i, tap in enumerate(s["taps"], s["start"]):
                    f = case["computed"][i]
                    repeats = {
                        w["run"]: r[i] for w, r in zip(comp["weights"], comp["taps"], strict=True)
                    }
                    obs = fmean(repeats.values()) if None not in repeats.values() else None
                    delta = f - obs if f is not None and obs is not None else None
                    reason = "missing" if obs is None else "edge" if f is None else "compared"
                    samples.append(
                        {
                            **ref,
                            "slot": i,
                            "eta": s["eta"],
                            "yM": s["y"],
                            "xOverC": tap["x"],
                            "branch": tap["side"],
                            "status": reason,
                            "computed": f,
                            **{f"r{r}": repeats.get(r) for r in runs},
                            "mean": obs,
                            "error": delta,
                            "bilinear": case["bilinear"][i],
                        }
                    )
    return {
        "comparisons.csv": csv_bytes(summary),
        "taps.csv": csv_bytes(samples),
        "weights.csv": csv_bytes(weights),
    }


def publish(root, target, published=SRC, *, generated=None):
    data = collect(root, published)
    target.mkdir(parents=True, exist_ok=True)
    for case in data["cases"]:
        (target / case["wall"]["file"]).write_bytes(wall(root, case))
    for name, raw in tables(data).items():
        if raw != (root / name).read_bytes():
            raise ValueError("Pressure comparison differs from the archived tables")
        (target / name).write_bytes(raw)
    for name in ("observations", *dict.fromkeys(a["level"] for a in data["cases"])):
        copyfile(root / f"{name}.json.gz", target / f"{name}.json.gz")
        copyfile(root / f"ames-{name}.json.gz", target / f"ames-{name}.json.gz")
    (target / "study.json").write_text(
        json.dumps(data, allow_nan=False, separators=(",", ":")), encoding="ascii"
    )

    if generated is not None:
        raw = (target / "study.json").read_bytes()
        (generated / "pressure-index.json").write_text(
            json.dumps(
                {
                    "file": "study.json",
                    "sha256": sha256(raw).hexdigest(),
                    "bytes": len(raw),
                },
                separators=(",", ":"),
            ),
            encoding="ascii",
        )


def slots(data):
    """Identify taps by physical station, face and coordinate, never file offset."""
    out = {}
    for s in data["layout"]:
        for i, t in enumerate(s["taps"], s["start"]):
            k = s["eta"], t["side"], t["x"]
            if k in out:
                raise ValueError("Duplicate tap after aggregation")
            out[k] = i
    return out


def paired_means(r):
    return [fmean(xs) if None not in xs else None for xs in zip(*r["taps"], strict=True)]


def join(data, other):
    left, right = slots(data), slots(other)
    pair = [[a, right[k]] for k, a in left.items() if k in right]
    before = None
    for a, b in zip(data["cases"], other["cases"], strict=True):
        if any(a[k] != b[k] for k in ("level", "point", "wall", "profiles", "selected", "source")):
            raise ValueError("Tunnel comparisons must use the same CFD wall")
        for m in ("lift", "alpha"):
            langley = paired_means(a[m])
            ames = paired_means(b[m])
            common = [
                [i, j]
                for i, j in pair
                if langley[i] is not None and ames[j] is not None and a["computed"][i] is not None
            ]
            if (before is not None and common != before) or len(common) != 209:
                raise ValueError("The two facility summaries must use 209 common taps")
            before = common
            if any(a["computed"][i] != b["computed"][j] for i, j in pair):
                raise ValueError("CFD sampling changed across the two facilities")
            a[m]["shared"] = {
                "ntf": pressure.stats([a["computed"][i] - langley[i] for i, j in common]),
                "ames": pressure.stats([b["computed"][j] - ames[j] for i, j in common]),
                "spread": pressure.stats([ames[j] - langley[i] for i, j in common]),
            }
    return before


def collect(root, published=SRC):
    a = facility(root, published, False)
    b = facility(root, published, True)
    return {**a, "pairs": join(a, b), "ames": b}


def tables(data):
    ames = data["ames"]
    items = single_tables(data)
    items.update({"ames-" + k: v for k, v in single_tables(ames).items()})
    joint = []
    labels = {v: k for k, v in slots(data).items()}
    for a, b in zip(data["cases"], ames["cases"], strict=True):
        for m in ("lift", "alpha"):
            ntf_values = paired_means(a[m])
            ames_values = paired_means(b[m])
            for i, j in data["pairs"]:
                eta, branch, x = labels[i]
                cp = a["computed"][i]
                v, w = ntf_values[i], ames_values[j]
                joint.append(
                    {
                        "level": a["level"],
                        "index": a["point"]["index"],
                        "matched": m,
                        "eta": eta,
                        "side": branch,
                        "xOverC": x,
                        "ntfSlot": i,
                        "amesSlot": j,
                        "CFD": cp,
                        "NTF": v,
                        "Ames": w,
                        "CFD_NTF": cp - v,
                        "CFD_Ames": cp - w,
                        "Ames_NTF": w - v,
                    }
                )
    items["shared.csv"] = csv_bytes(joint)
    items["strips.csv"] = csv_bytes(list(strip_rows(data)))
    return items


def strip_rows(data, start=0.04, end=0.85):
    """Compare common taps with every cut vertex over the same window."""
    positions = dict(data["pairs"])
    for a, b in zip(data["cases"], data["ames"]["cases"], strict=True):
        for mode in ("lift", "alpha"):
            ntf, ames = paired_means(a[mode]), paired_means(b[mode])
            for panel, s in zip(a["profiles"], data["layout"], strict=True):
                curves = {side: [(x, p) for x, _, p in panel[side]] for side in ("upper", "lower")}
                dense, mesh_gap = pressure.strip_load(**curves, start=start, end=end)
                readings = {}
                sizes = {}
                for facility in ("CFD", "NTF", "Ames"):
                    traces = {"upper": [], "lower": []}
                    for i, t in enumerate(s["taps"], s["start"]):
                        if i not in positions:
                            continue
                        cp = {
                            "NTF": ntf[i],
                            "Ames": ames[positions[i]],
                            "CFD": a["computed"][i],
                        }
                        traces[t["side"]].append((t["x"], cp[facility]))
                    value, gap = pressure.strip_load(**traces, start=start, end=end)
                    readings[facility] = value
                    sizes = {k + "Count": len(v) for k, v in traces.items()}
                yield {
                    "level": a["level"],
                    "index": a["point"]["index"],
                    "matched": mode,
                    "eta": s["eta"],
                    "xStart": start,
                    "xEnd": end,
                    **sizes,
                    "largestTapGap": gap,
                    "largestCutGap": mesh_gap,
                    "cutCFD": dense,
                    "tapCFD": readings["CFD"],
                    "NTF": readings["NTF"],
                    "Ames": readings["Ames"],
                    "tapMinusCut": readings["CFD"] - dense,
                    "tapMinusNTF": readings["CFD"] - readings["NTF"],
                    "tapMinusAmes": readings["CFD"] - readings["Ames"],
                }
