"""Validate and publish the S10 experiment, cached numerical fields and CSV.

This stage intentionally uses only the standard library. It checks both
topology and field digests before the site build and never solves an FE model.
"""

import csv
import gzip
import json
import shutil
from hashlib import sha256
from io import StringIO
from pathlib import Path
from zipfile import ZipFile


def validate(data, table):
    if data["schema"] != "s10-study/1" or data["tableSHA256"] != sha256(table).hexdigest():
        raise ValueError("Unmatched S10 results table")
    designs = data["designs"]
    baseline = data["observations"]["cases"]
    if len(baseline) != 35 or len({v["id"] for v in baseline}) != 35:
        raise ValueError("Expected 35 distinct static trials")
    expected = [1.95, 2.1, 2.25, 2.4, 2.55, 2.7, 3.0]
    if [v["sparMm"] for v in designs] != expected:
        raise ValueError("Missing S10 variant")
    csv_rows = iter(csv.DictReader(StringIO(table.decode("utf-8"))))
    for i, d in enumerate(designs):
        mm = d["sparMm"]
        if d["tag"] != f"t{round(mm * 100):03}":
            raise ValueError("Unexpected thickness label")
        for key in ("TE", "LE"):
            G = data["ground"][key]["gauges"][i]
            if (
                G["configuration"] != key
                or G["sparMm"] != mm
                or G["nodes"] != 6975
                or G["reducedDof"] != 39798
                or max(G["residual"]) >= 3e-5
                or len(G["distanceM"]) != 32
                or (key == "TE" and G["mass"]["totalKg"] != d["kg"])
            ):
                raise ValueError("Invalid S10 vibration test")
        for r, t in zip(d["wind"], baseline, strict=True):
            row = next(csv_rows)
            if not (
                row["case"] == r["id"] == t["id"]
                and float(row["tip_ratio"]) == r["tipRatio"]
                and float(row["CL"]) == r["cl"]
                and float(row["spar_mm"]) == mm == r["sparMm"]
                and r["qPa"] == t["qPa"]
                and r["angleDeg"] == t["alphaDeg"]
                and row["test_tip_ratio"] == (str(t["tipRatio"]) if mm == 2.25 else "")
                and r["negatives"] == 0
                and r["pivot"] > 0
                and r["span"] == 60
                and r["chord"] == 10
                and r["forceError"] < 2e-6
                and r["momentError"] < 2e-6
                and r["residual"] <= max(5e-8, 1e-6 * r["loadNorm"])
                and r["noPenetration"] < 1e-8
            ):
                raise ValueError("Invalid cached wind-tunnel result")
            if len(r["branches"]["roots"]) != 3:
                raise ValueError("Missing response")
    if next(csv_rows, None):
        raise ValueError("Unexpected S10 CSV rows")


def unpack(source, out, fields, notice):
    with ZipFile(source) as z:
        names = [v["file"] for v in fields]
        if len(set(names)) != len(names) or sorted(z.namelist()) != sorted([*names, "DATA.txt"]):
            raise ValueError("Unexpected fields in S10 archive")
        if z.read("DATA.txt") != notice:
            raise ValueError("Missing data attribution")
        for spec in fields:
            name = spec["file"]
            expected = (6975 * 3 + 671 * 3 + 600 + 1733 * 4) * 4
            if name.startswith("nodes-"):
                expected = (6975 * 3 + 6710 * 4 + 168 * 3 + 971 * 2 + 6878 * 2) * 4
            if name.startswith("modes-"):
                expected = 6975 * 3 * 3 * 4
            if (
                Path(name).name != name
                or not name.endswith(".bin")
                or z.getinfo(name).file_size != expected
                or spec["bytes"] != expected
            ):
                raise ValueError("Unexpected field size")
            raw = z.read(name)
            if sha256(raw).hexdigest() != spec["sha256"]:
                raise ValueError("Invalid S10 field")
            (out / name).write_bytes(raw)


def publish(lib, root, generated, public):
    src = root / "examples/s10"
    out = public / "examples/s10"
    out.mkdir(parents=True, exist_ok=True)
    original = Path(lib.__file__).parent / "volume/s10/data"
    notice = (original / "DATA.txt").read_bytes()
    raw = gzip.decompress((src / "study.json.gz").read_bytes())
    table = (src / "comparison.csv").read_bytes()
    data = json.loads(raw)
    validate(data, table)
    if data["observations"] != json.loads((original / "measurements.json").read_bytes()):
        raise ValueError("Different S10 observations")
    modes = []
    for conf in ("TE", "LE"):
        test = data["ground"][conf]
        modes.extend([test["geometry"], *[a["field"] for a in test["gauges"]]])
    unpack(src / "geometry.zip", out, modes, notice)
    for d in data["designs"]:
        unpack(src / (d["tag"] + ".zip"), out, [r["field"] for r in d["wind"]], notice)
    data["pressure"] = pressure(src, out, data["designs"])
    raw = json.dumps(data, allow_nan=False, ensure_ascii=False, separators=(",", ":")).encode(
        "utf-8"
    )
    (out / "study.json").write_bytes(raw)
    (out / "comparison.csv").write_bytes(table)
    for name in ("DATA.txt", "measurements.json", "Nastran_FE_models_S10.zip"):
        shutil.copyfile(original / name, out / name)
    idx = {"file": "study.json", "bytes": len(raw), "sha256": sha256(raw).hexdigest()}
    idx["motion"] = dynamic(src, out, original)
    idx["sensors"] = instruments(src, out)
    idx["optical"] = optical(src, out, data["observations"]["cases"], data["designs"][2])
    (generated / "s10-index.json").write_text(json.dumps(idx), encoding="utf-8")


def dynamic(source, out, original):
    """Check all public movement records. This is independent of the native solver."""
    raw = gzip.decompress((source / "motion.json.gz").read_bytes())
    data = json.loads(raw)
    c = data["clip"]
    x = (source / "motion.bin").read_bytes()
    t = gzip.decompress((source / "motion.csv.gz").read_bytes())
    csvdata = (source / "crossings.csv").read_bytes()
    if not (
        data["schema"] == "s10-motion/1"
        and c["frameCount"] == 2972
        and c["rateHz"] == 240
        and c["field"]["file"] == "motion.bin"
        and len(x) == 2972 * 99 * 4 == c["field"]["bytes"]
        and c["field"]["sha256"] == sha256(x).hexdigest()
        and c["csvSHA256"] == sha256(t).hexdigest()
        and len(t.splitlines()) == 2973
        and sorted(c["markerIndex"]) == list(range(32))
        and [i for i, n in enumerate(c["repeatedEdges"]) if n == 2971] == [2]
        and data["csvSHA256"] == sha256(csvdata).hexdigest()
        and len(csvdata.splitlines()) == 12
        and c["peakBin"] == 365
        and abs(c["peakHz"] - c["peakBin"] * 240 / 2972) < 1e-9
        and len(c["scores"]) == 3
    ):
        raise ValueError("Invalid S10 motion record")
    matched = json.loads((original / "measurements.json").read_bytes())["normalizedFlutter"]
    trials = data["flutter"]
    with ZipFile(source / "sensors.zip") as archive:
        sensors = json.loads(archive.read("sensors.json"))["runs"]
    for match, sensor in zip(trials, sensors, strict=True):
        test = match["test"]
        if not (
            sensor["run"] == test["run"]
            and sensor["original"] == test["sha256"]
            and sensor["timesS"] == test["timesS"]
        ):
            raise ValueError("Different raw sources for the flutter and sensor data")
    if len(trials) != 11:
        raise ValueError("Expected 11 S10 time windows")
    for side in ("TE", "LE"):
        series = [r for r in trials if r["test"]["side"] == side]
        for v, (bend, rel), a in zip(
            series, matched[side], [0, 1, 3, 5, 7] + ([10] if side == "LE" else []), strict=True
        ):
            r, d = v["test"], v["simulation"]
            if not (
                r["angle"] == a
                and r["publishedBend"] == bend
                and r["publishedRelativeQ"] == rel
                and r["qPa"] > 0
                and r["referenceS"] == sorted(t[0] for t in r["timesS"])[1]
            ):
                raise ValueError("Different flutter reference")
            if d["status"] != "bracketed":
                if "checks" in d or "deltaPa" in v:
                    raise ValueError("Invalid unresolved result")
                continue
            states = {s["qPa"]: s["roots"] for s in d["samples"]}
            p, q = d["loPa"], d["hiPa"]
            if not (
                0 < q - p <= d["tolerancePa"]
                and d["agreement"] >= 0.95
                and len(states[p]) == len(states[q]) == 3
                and all(states[p])
                and all(states[q])
                and max(t["growth"] for t in states[p]) < 0 <= states[q][d["modeHi"] - 1]["growth"]
                and abs(0.5 * (p + q) - r["qPa"] - v["deltaPa"]) < 1e-8
            ):
                raise ValueError("Inconsistent stability bracket")
            for k in ["roots", "fewer", "long", "lowerGrid", "damped"]:
                if len(d["checks"][k]) != 3 or not all(
                    u is None or u["residual"] < 1e-5 for u in d["checks"][k]
                ):
                    raise ValueError("Incomplete sensitivity record")
    for f, blob in [
        ("motion.json", raw),
        ("motion.bin", x),
        ("motion.csv", t),
        ("crossings.csv", csvdata),
    ]:
        (out / f).write_bytes(blob)
    shutil.copyfile(source / "MOTION.txt", out / "MOTION.txt")
    return {"file": "motion.json", "bytes": len(raw), "sha256": sha256(raw).hexdigest()}


def instruments(source, out):
    """Unpack only known S10 sensor fields with validated axes, lengths and hashes."""
    with ZipFile(source / "sensors.zip") as z:
        raw = z.read("sensors.json")
        runs = json.loads(raw)
        if runs["schema"] != "s10-sensors/1" or [r["run"] for r in runs["runs"]] != [
            *range(4020, 4025),
            *range(4030, 4036),
        ]:
            raise ValueError("Invalid S10 instrumentation index")
        if z.read("MOTION.txt") != (source / "MOTION.txt").read_bytes():
            raise ValueError("Missing instrument attribution")
        expect = ["MOTION.txt", "sensors.json"]
        for run in runs["runs"]:
            ticks = run["ticks"]
            if len(run["qPa"]) != ticks or not 50 <= ticks <= 240 or len(run["groups"]) != 4:
                raise ValueError("Invalid S10 instrument time span")
            for kind, rate, width in [
                ("camera", 240, 32),
                ("strain", 1000, 30),
                ("gyro", 650, 4),
                ("accel", 650, 6),
            ]:
                g = run["groups"][kind]
                spec = g["field"]
                name = f"{kind}-{run['run']}.bin"
                expected = ticks * (rate // 10) * len(g["ids"]) * 4
                if not (
                    g["rate"] == rate
                    and g["count"] == width
                    and 0 < len(g["ids"]) <= width
                    and sorted(g["ids"] + g["missing"] + g["constant"]) == list(range(width))
                    and spec["file"] == name
                    and z.getinfo(name).file_size == expected == spec["bytes"]
                    and all(0 <= i < ticks and 0 <= k < width and n > 0 for i, k, n in g["events"])
                    and all(g["reference"][str(w)]["frames"] == 1 + ticks - w for w in (5, 10, 20))
                ):
                    raise ValueError("Invalid S10 instrument field")
                data = z.read(name)
                if sha256(data).hexdigest() != spec["sha256"]:
                    raise ValueError("Corrupt S10 instrument packet")
                (out / name).write_bytes(data)
                expect.append(name)
        if sorted(expect) != sorted(z.namelist()):
            raise ValueError("Unexpected instrument field")
    (out / "sensors.json").write_bytes(raw)
    return {"file": "sensors.json", "bytes": len(raw), "sha256": sha256(raw).hexdigest()}


def optical(source, out, observations, design):
    raw = gzip.decompress((source / "optical.json.gz").read_bytes())
    table = (source / "optical.csv").read_bytes()
    info = json.loads(raw)
    if not (
        info["schema"] == "s10-optical/1"
        and info["csvSHA256"] == sha256(table).hexdigest()
        and len(table.splitlines()) == 29 * 32 + 1
        and len(info["roots"]) == 3
        and len(info["cases"]) == len(observations) == 35
        and design["sparMm"] == 2.25
    ):
        raise ValueError("Different S10 optical dataset")
    for sample, model in zip(observations, design["wind"], strict=True):
        record = info["cases"][sample["id"]]
        if not (
            record["raw"] == sample["sha256"]
            and record["field"] == model["field"]["sha256"]
            and len(record["coupled"]) == len(record["linear"]) == len(record["measured"]) == 32
            and all(record["measured"][i] for i in info["roots"])
        ):
            raise ValueError("Mismatched measurements or displacement field")
        seen = set()
        for m in record["measured"]:
            if m is None:
                continue
            if m["track"] in seen or m["distance"] >= 0.015 or m["gap"] <= 0.005:
                raise ValueError("Ambiguous optical match")
            seen.add(m["track"])
        if len(seen) + record["ambiguous"] + record["constant"] != sample["completeTracks"]:
            raise ValueError("Optical track count mismatch")
    (out / "optical.json").write_bytes(raw)
    (out / "optical.csv").write_bytes(table)
    return {"file": "optical.json", "bytes": len(raw), "sha256": sha256(raw).hexdigest()}


def pressure(source, out, designs):
    """Attach independently bracketed TE 7° pressure scans to each gauge."""
    raw = gzip.decompress((source / "pressure.json.gz").read_bytes())
    report = json.loads(raw)
    table = (source / "pressure.csv").read_bytes()
    if not (
        report["schema"] == "s10-pressure-design/1"
        and report["tableSHA256"] == sha256(table).hexdigest()
        and report["configuration"] == "TE"
        and report["angle"] == 7.0
        and report["density"] == 1.225
        and len(report["gauges"]) == len(designs) == 7
    ):
        raise ValueError("Different S10 pressure design study")

    def maximum(roots):
        if len(roots) != 3:
            raise ValueError("Wrong branch count in spar pressure scan")
        for p in roots:
            if p is not None and not (
                0 < p["hz"] < 5000 and 0 <= p["residual"] < 1e-5 and abs(p["growth"]) < 10000
            ):
                raise ValueError("Invalid spar pressure root")
        return max(p["growth"] for p in roots) if all(roots) else None

    expected = 0
    for design, gauge in zip(designs, report["gauges"], strict=True):
        if design["sparMm"] != gauge["sparMm"]:
            raise ValueError("Wrong S10 thickness for pressure scan")
        rows = {p["qPa"]: p for p in gauge["samples"]}
        expected += 6 * len(rows)
        used = set()
        for k, ratio in [("roots", 0.0), ("damped", 0.01)]:
            scan = gauge["search"][k]
            grid = scan["pressures"]
            used.update(grid)
            if not (
                scan["damping"] == ratio
                and scan["tolerancePa"] == 5
                and grid == sorted(set(grid))
                and grid[0] == 400
                and grid[-1] <= 5000
                and all(q in rows for q in grid)
            ):
                raise ValueError("Wrong S10 pressure trace")
            rates = {q: maximum(p[k]) for q, p in rows.items()}
            if scan["status"] == "bracketed":
                lo, hi = scan["loPa"], scan["hiPa"]
                if not (
                    0 < hi - lo <= 5
                    and lo in grid
                    and hi in grid
                    and scan["agreement"] >= 0.95
                    and 1 <= scan["modeHi"] <= 3
                    and all(rates[q] is not None for q in grid)
                    and all(rates[q] < 0 for q in grid if q <= lo)
                    and all(rates[q] >= 0 for q in grid if q >= hi)
                    and rows[hi][k][scan["modeHi"] - 1]["growth"] == rates[hi]
                ):
                    raise ValueError("Wrong sign or branch in design pressure search")
            elif scan["status"] == "no_crossing":
                if grid[-1] != 5000 or not all(rates[q] is not None and rates[q] < 0 for q in grid):
                    raise ValueError("Incomplete S10 scan without crossing")
            elif scan["status"] not in ("positive_at_start", "branch_change", "unresolved"):
                raise ValueError("Unknown pressure result")
        if sorted(used) != [p["qPa"] for p in gauge["samples"]]:
            raise ValueError("Unexpected pressure sample")
        for q, row in rows.items():
            if not (
                abs(row["speedMps"] ** 2 * report["density"] / 2 - q) < 1e-6
                and abs(row["cl"]) < 4
                and abs(row["tipRatio"]) < 1
            ):
                raise ValueError("Different S10 pressure loading")
    if len(table.splitlines()) != expected + 1:
        raise ValueError("Missing S10 pressure rows")
    (out / "pressure.csv").write_bytes(table)
    return report
