"""Verify the placement study and the modal survey without the development dependencies."""

import csv
import gzip
import io
import json
import math
from collections import Counter
from hashlib import sha256
from pathlib import Path
from shutil import copyfile

from .sensitivity_web import SAMPLES
from .sizing_web import write


def load(path):
    return json.loads(path.read_bytes())


def table(payload):
    return list(csv.DictReader(io.StringIO(payload.decode("utf-8"))))


def digest(lib):
    return sha256((Path(lib.__file__).parent / "volume/modes.wasm").read_bytes()).hexdigest()


def box_inputs(lib):
    designs = list(lib.explore(lib.design("box"), "table6"))
    if len(designs) != 600:
        raise ValueError("Expected the entire box-wing grid")
    payload = json.dumps(designs, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    return payload, [
        {"index": str(i), "id": f"box-{i + 1:03}", "grossKg": str(d["mass"]), "design": d}
        for i, d in enumerate(designs)
    ]


def validate_survey(lib, src, grids, archive, *, boxes=False):
    stem = "box-modes" if boxes else "modes"
    if boxes:
        payload, grids = box_inputs(lib)
        source = sha256(payload).hexdigest()
    else:
        source = load(src / "report.json")["tableSHA256"]
    data = gzip.decompress((src / (stem + ".csv.gz")).read_bytes())
    report = load(src / (stem + ".json"))
    rows = table(data)
    if not (
        report["schema"] == "aero-free-survey/1"
        and report["sourceSHA256"] == source
        and report["modesSHA256"] == digest(lib)
        and report["tableSHA256"] == sha256(data).hexdigest()
        and report["count"] == len(grids) == len(rows)
        and report["states"] == Counter(r["state"] for r in rows)
        and report["settings"]
        == {"young_gpa": 70, "nu": 0.30, "count": 4, "tolerance": 1.0e-6, "limit": 96}
    ):
        raise ValueError("Modal results need the same geometry, inputs and kernel")
    summary = []
    for g, r in zip(grids, rows, strict=True):
        if not (
            all(g[k] == r[k] for k in ("id", "index", "grossKg"))
            and int(r["nodes"]) > 3
            and int(r["solidCells"]) > 0
            and len(r["tetraSHA256"]) == 64
            and (
                boxes
                or (
                    g["solidNodes"] == r["nodes"]
                    and g["solidCells"] == r["solidCells"]
                    and g["tetraSHA256"] == r["tetraSHA256"]
                )
            )
        ):
            raise ValueError("Modal and thermal grids differ")
        if r["state"] == "stopped" and int(r["stop"]) < 0:
            summary.append(None)
            continue
        hz = [float(r[f"hz{i}"]) for i in range(1, 5)]
        if not (
            r["state"] == "ok"
            and not r["stop"]
            and 4 <= int(r["basis"]) <= 96
            and hz == sorted(hz)
            and hz[0] > 0
            and math.isfinite(hz[-1])
            and 0 <= float(r["residual"]) <= 1.05e-6
            and 0 <= float(r["rigidError"]) < 1.0e-9
            and 0 <= float(r["orthogonality"]) < 1.0e-9
        ):
            raise ValueError("Modal residual or constraints differ")
        for i in range(1, 5):
            parts = [float(r[f"{axis}{i}"]) for axis in "xyz"]
            if min(parts) < 0 or not math.isclose(sum(parts), 1.0, abs_tol=1.0e-9):
                raise ValueError("Invalid modal energy fractions")
        summary.append([round(f, 6) for f in hz])
    write(archive, stem + ".csv", data)
    write(archive, stem + ".json", (src / (stem + ".json")).read_bytes())
    return summary


def placement(lib, src, target, dist):
    """Check that all three physical placements keep the same flight and pack."""
    data = load(src / "placement.json")
    perf = load(src / "performance.json")
    kg = perf["selection"]["selected"]["kg"]
    positions = {"uniform": (42, 0), "center": (42, 0), "aft": (65, 0), "pair": (42, 38)}
    series = {}
    macs = {}
    expected = {(n, k) for n in (24, 32, 48) for k in positions}
    hashes = {}
    cases = data["modal"]
    if (
        data["schema"] != "aero-placement/1"
        or data["kernel"] != digest(lib)
        or len(cases) != len(expected)
        or {(r["resolution"], r["site"]) for r in cases} != expected
    ):
        raise ValueError("Incomplete free-vibration cases")
    for trial, csv_row in zip(cases, table((src / "modes.csv").read_bytes()), strict=True):
        n, k = trial["resolution"], trial["site"]
        m = trial["summary"]
        x, y = positions[k]
        sha = m["tetraSHA256"]
        checks = trial["checks"]
        reference = checks["referenceHz"]
        mac = trial["mac"]
        if not (
            m["schema"] == "aero-free-modes/1"
            and m["fixed"] == 0
            and m["rigid"] == 6
            and m["dofs"] == 3 * m["nodes"]
            and m["nu"] == 0.30
            and m["youngGPa"] == 70
            and m["grossKg"] == perf["grossKg"]
            and m["payloadKg"] == (kg if k != "uniform" else 0)
            and m["center"] == [x / 100, y / 100, 0.5]
            and m["symmetric"] == bool(y)
            and m["radius"] == 0.12
            and len(m["modes"]) == len(reference) == 4
            and 0 <= checks["residual"] < 1.05e-6
            and 0 <= checks["orthogonality"] < 1.0e-9
            and 0 <= checks["rigidError"] < 1.0e-9
            and checks["frequencyError"]
            == max(abs(v["hz"] / f - 1) for v, f in zip(m["modes"], reference, strict=True))
            and checks["frequencyError"] < 1.0e-7
            and len(mac) == 4
            and all(len(row) == 4 and all(0 <= z <= 1 + 1.0e-10 for z in row) for row in mac)
            and csv_row["site"] == k
            and int(csv_row["resolution"]) == n
            and csv_row["tetraSHA256"] == hashes.setdefault(n, sha) == sha
            and all(v["hz"] == float(csv_row[f"hz{i}"]) for i, v in enumerate(m["modes"], 1))
        ):
            raise ValueError("Different mode, grid or payload")
        macs.setdefault(k, {})[n] = mac
        series.setdefault(k, {})[n] = [v["hz"] for v in m["modes"]]
    if hashes[32] != perf["job"]["tetraSHA256"] or len(set(hashes.values())) != 3:
        raise ValueError("Missing matched reference solid")
    by_site = {}
    for r, record in zip(data["samples"], table((src / "placement.csv").read_bytes()), strict=True):
        k = r["site"]
        point = tuple(r[v] for v in ("resolution", "film", "maxStepS", "contactScale"))
        if (
            r["tetraSHA256"] != hashes[r["resolution"]]
            or any(str(v) != record[key] for key, v in r.items())
            or r["steps"] <= 0
            or not 0 <= r["imbalanceJ"] < 0.01
            or point in by_site.setdefault(k, {})
        ):
            raise ValueError("Different placement sample")
        by_site[k][point] = r
    placements = {}
    for r in data["placement"]:
        k = r["site"]
        response = r["response"]
        cfg = response["settings"]
        stats = response["stats"]
        x, y = positions[k]
        detail = by_site[k]
        if not (
            set(detail) == set(SAMPLES)
            and r["cellC"] == detail[(32, 25, 5, 1)]["peakCellC"]
            and r["solidC"] == detail[(32, 25, 5, 1)]["peakSolidC"]
            and r["highC"] == max(p["peakCellC"] for p in detail.values())
            and cfg["payloadKg"] == kg
            and cfg["payloadXPct"] == x
            and cfg["payloadYPct"] == y
            and cfg["payloadZPct"] == 50
            and cfg["payloadRadiusPct"] == 12
            and cfg["payloadLayout"] == ("pair" if y else "single")
            and response["recipeSHA256"] == perf["wallSHA256"]
            and response["tetraSHA256"] == hashes[32]
            and stats["minJ"] > 0
            and max(r["checks"]["response"].values()) < 1.0e-6
            and r["checks"]["cellErrorK"] < 1.0e-3
            and r["checks"]["solidErrorK"] < 0.05
            and (k != "center" or response == perf["response"])
        ):
            raise ValueError("Different placement or thermal load")
        placements[k] = {
            **{p: r[p] for p in ("highC", "cellC", "solidC")},
            "mm": stats["maxDispMm"],
            "mpa": stats["maxMisesMPa"],
        }
    if list(placements) != list(positions)[1:] or len(data["placement"]) != 3:
        raise ValueError("Missing a battery placement")
    for name in ("modes.csv", "placement.csv", "placement.json"):
        copyfile(src / name, target / name)
    summary = {
        "hz": series,
        "mac": macs,
        "thermal": placements,
        "kg": kg,
        "grids": hashes,
        "limitC": perf["selection"]["limitC"],
    }
    (dist / "placement.json").write_text(
        json.dumps(summary, separators=(",", ":"), allow_nan=False)
    )
