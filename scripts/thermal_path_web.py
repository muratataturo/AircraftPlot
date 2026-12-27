"""Check the free-body response histories and expose small per-airframe CSVs."""

import gzip
import json
import math
from collections import defaultdict
from hashlib import sha256

from .sizing_web import key_check, rows, write

PEAKS = ("cellC", "maxMisesMPa", "misesP99MPa", "maxDispMm")
COLS = (
    "step",
    "leg",
    "seconds",
    "cellC",
    "minC",
    "meanC",
    "maxC",
    "maxMisesMPa",
    "misesP99MPa",
    "maxDispMm",
    "minJ",
    "strainEnergyJ",
    "relative",
)


def timeline(raw, ends, *, pack, grid, expected=None):
    path = rows(raw)
    if not 2 <= len(path) <= 20001 or tuple(path[0]) != COLS or not ends:
        raise ValueError("Unexpected response trace")
    cases = []
    last = None
    legs = []
    for i, row in enumerate(path):
        a = {k: float(v) for k, v in row.items()}
        if not (
            all(math.isfinite(v) for v in a.values())
            and i == a["step"]
            and int(a["leg"]) == a["leg"]
            and 0 <= a["misesP99MPa"] <= a["maxMisesMPa"]
            and a["maxDispMm"] >= 0
            and a["minC"] - 1e-8 <= a["meanC"] <= a["maxC"] + 1e-8
            and 0 <= a["relative"] <= 1e-8
            and a["minJ"] > 0
        ):
            raise ValueError("Invalid thermal deformation record")
        if i == 0:
            if not (
                a["leg"] == -1
                and a["seconds"] == 0
                and a["maxMisesMPa"] == 0
                and a["maxDispMm"] == 0
                and a["minJ"] == 1
            ):
                raise ValueError("Missing initial stress-free state")
        elif not (
            0 < a["seconds"] - last["seconds"] <= 5 + 1e-8
            and 0 <= a["leg"] < len(ends)
            and 0 <= a["leg"] - last["leg"] <= 1
        ):
            raise ValueError("Incorrect time step")
        if i and (i == len(path) - 1 or row["leg"] != path[i + 1]["leg"]):
            end = ends[len(legs)]
            if not (
                int(end["leg"]) == a["leg"] == len(legs)
                and end["tetraSHA256"] == grid
                and all(int(end[k]) == int(pack[k]) for k in ("series", "parallel"))
                and all(end[k] == row[k] for k in COLS if k != "step")
                and all(
                    0 <= float(end[k]) <= 1e-7
                    for k in (
                        "cauchyMPa",
                        "nodalForceL2",
                        "fluxErrorWm2",
                        "wallForceN",
                        "nodeErrorK",
                    )
                )
            ):
                raise ValueError("Static field and time-series endpoints differ")
            legs.append({"kind": end["kind"], "step": i})
        last = a
        cases.append(a)
    peaks = {k: max(range(len(cases)), key=lambda i: cases[i][k]) for k in PEAKS}
    if len(legs) != len(ends) or not math.isclose(
        cases[peaks["cellC"]]["cellC"], pack["peaks"][10], abs_tol=1e-9
    ):
        raise ValueError("Cell peak or leg count differs from the selected mission")
    digest = sha256(raw).hexdigest()
    if expected and not (
        digest == expected["sha256"]
        and len(cases) - 1 == int(expected["steps"])
        and all(
            peaks[k] == int(expected[k + "Step"]) and cases[peaks[k]][k] == float(expected[k])
            for k in PEAKS
        )
        and 0 <= float(expected["maxForceError"]) <= 1.1e-8
        and 0 <= float(expected["maxStressErrorMPa"]) <= 1e-7
        and int(expected["checked"]) == len(set(peaks.values()))
    ):
        raise ValueError("Published time-series peak review failed")
    return {
        "series": int(pack["series"]),
        "parallel": int(pack["parallel"]),
        "steps": len(cases) - 1,
        "legs": legs,
        "peaks": peaks,
        "sha256": digest,
    }


def reference_check(report, payload, info):
    """Validate the independent reporting times, including the first sub-interval."""
    path = rows(payload)
    first = float(path[1]["seconds"])
    peak = info["peaks"]["maxMisesMPa"]
    baseline = set(info["peaks"].values())
    measured = {}
    early = []
    last = -1.0
    columns = ("cellC", "minC", "maxC", "maxMisesMPa", "misesP99MPa", "maxDispMm")
    for r in report:
        i = int(r["step"])
        t = float(r["seconds"])
        ref = {k: float(r["bdf_" + k]) for k in columns}
        if not (
            info["sha256"] == r["sha256"]
            and 0 <= float(r["bdf_relative"]) <= 1e-8
            and all(math.isfinite(v) for v in ref.values())
            and ref["minC"] <= ref["maxC"]
            and ref["maxDispMm"] >= 0
            and 0 <= ref["misesP99MPa"] <= ref["maxMisesMPa"]
            and t > last
        ):
            raise ValueError("Bad peak-time reference result")
        last = t
        if i == -1:
            if not (
                0 < t < first
                and int(r["leg"]) == 0
                and not r["nodeInfK"]
                and not any(r[k] for k in columns)
            ):
                raise ValueError("Unexpected startup sample")
            early.append([t, ref["maxMisesMPa"]])
            continue
        if not (
            0 <= i < len(path)
            and i not in measured
            and int(r["leg"]) == int(path[i]["leg"])
            and math.isclose(float(path[i]["seconds"]), t, abs_tol=1e-7)
            and all(float(r[k]) == float(path[i][k]) for k in columns)
        ):
            raise ValueError("Peak-time reference and thermal trace do not match")
        if i in baseline:
            error = float(r["nodeInfK"])
            if not (
                math.isfinite(error)
                and error >= 0
                and all(abs(ref[k] - float(r[k])) <= error + 1e-8 for k in ("minC", "maxC"))
            ):
                raise ValueError("Temperature difference inconsistent with the reported extrema")
        measured[i] = ref
    times = (0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 3, 4)
    if set(measured) != baseline | {1} or [t for t, _ in early] != [
        t for t in times if t < first - 1e-8
    ]:
        raise ValueError("Missing peak-time or startup reference")
    return {
        "early": early,
        "first": measured[1]["maxMisesMPa"],
        "atPeak": measured[peak]["maxMisesMPa"],
        "minC": measured[1]["minC"],
    }


def publish(lib, src, out, dist, archive, margin, solved):
    catalog = lib.catalog(archived=True)
    result = {}
    lookup = defaultdict(list)
    raw = (src / "expansion.csv").read_bytes()
    write(archive, "expansion.csv", raw)
    for end in rows(raw):
        lookup[key_check(end["id"])].append(end)
    checked = (src / "peaks.csv").read_bytes()
    write(archive, "peaks.csv", checked)
    selected = [k for k, m in margin.items() if m["state"] == "ok"]
    if set(lookup) != set(selected):
        raise ValueError("Missing thermal deformation case")
    folder = out / "expansion"
    folder.mkdir(exist_ok=True, parents=True)
    contrasts = defaultdict(list)
    references = (src / "peak-checks.csv").read_bytes()
    for item in rows(references):
        contrasts[key_check(item["id"])].append(item)
    if set(contrasts) != set(selected):
        raise ValueError("Incomplete reference study")
    write(archive, "peak-checks.csv", references)
    (folder / "peak-checks.csv").write_bytes(references)
    for key, rec in zip(selected, rows(checked), strict=True):
        if key != rec["id"] or rec["tetraSHA256"] != solved[key]["tetraSHA256"]:
            raise ValueError("Unexpected thermal history")
        path = key + ".csv"
        payload = gzip.decompress((src / "response" / (path + ".gz")).read_bytes())
        info = timeline(
            payload, lookup[key], pack=margin[key], grid=rec["tetraSHA256"], expected=rec
        )
        item = catalog[key]
        label = item["name"]
        if item.get("variant") and item["variant"] not in label:
            label += " · " + item["variant"]
        d = lib.design(key, archived=True)
        result[key] = {
            **info,
            "label": [item.get("ja") or label, label],
            "input": [d["mass"], d["span"]],
            "checks": reference_check(contrasts[key], payload, info),
        }
        (folder / path).write_bytes(payload)
    if dist:
        (dist / "expansion.json").write_text(
            json.dumps(result, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf-8"
        )
    return result
