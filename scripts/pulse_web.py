"""Verify immutable snapshots without importing any optional numerical packages."""

import csv
import gzip
import io
import json
import math
from hashlib import sha256


def validate(case, table, pulse):
    if sha256(table).hexdigest() != case["historySHA256"]:
        raise ValueError("Wrong dynamic history digest")
    rows = list(csv.DictReader(io.StringIO(table.decode("ascii"))))
    count = pulse["steps"]
    trials = case["trials"]
    checks = case["refinement"]
    modes = case["modes"]
    if not (
        len(rows) == count + 1
        and [x["count"] for x in trials] == [1, 2, 4, 6, 8]
        and [x["steps"] for x in checks] == [240, 480, 960, count, count]
        and [x["law"] for x in checks] == ["neo-Hookean"] * 4 + ["linear"]
        and modes["dofs"] == 8832
        and modes["solidCells"] == 9290
        and modes["payloadKg"] == 423.9375
        and modes["grossKg"] == 850
        and modes["rigid"] == 6
        and modes["fixed"] == 0
        and len(modes["modes"]) == len(case["frequencies"]) == len(case["loadsN"]) == 8
        and all(
            math.isclose(f, m["hz"]) and f > 0 and 0 <= m["relative"] <= 1e-6
            for f, m in zip(case["frequencies"], modes["modes"], strict=True)
        )
        and case["frequencyError"] < 1e-7
        and all(
            x["minJ"] > 0
            and max(x["check"].values()) < 1.01e-8
            and 0 <= x["relativeResidual"] <= 1.01e-8
            and 0 <= x["relativeEnergyError"] < 1e-6
            and math.isclose(x["steps"] * x["dtS"], pulse["end_s"])
            for x in checks
        )
        and checks[-2]["maxima"] == case["maxima"]
    ):
        raise ValueError("Check elastic modes and dynamic convergence")
    for i, row in enumerate(rows):
        t = pulse["end_s"] * i / count
        load = pulse["height"] * math.sin(math.pi * t / pulse["width_s"]) ** 2
        if not (
            int(row["step"]) == i
            and math.isclose(float(row["timeS"]), t, abs_tol=1e-14)
            and math.isclose(float(row["load"]), load if t < pulse["width_s"] else 0, abs_tol=1e-13)
            and all(math.isfinite(float(v)) for v in row.values())
        ):
            raise ValueError("Invalid pulse sampling")
    for record in [case, *trials]:
        suffix = str(record.get("count", ""))
        for key, peak in record["maxima"].items():
            values = [float(row[key + suffix]) for row in rows]
            if not (
                min(values) >= 0
                and max(values) == peak["value"]
                and values.index(max(values)) == peak["step"]
            ):
                raise ValueError("Inconsistent dynamic maximum")
        if suffix:
            for key, expected in record["traceErrors"].items():
                norm = sum(float(row[key]) ** 2 for row in rows)
                err = sum((float(row[key]) - float(row[key + suffix])) ** 2 for row in rows)
                if not math.isclose(math.sqrt(err / norm), expected, abs_tol=1e-10):
                    raise ValueError("Inconsistent modal discrepancy")


def publish(src, target, dist):
    folder = src / "pulse"
    output = target / "pulse"
    output.mkdir(exist_ok=True, parents=True)
    raw = (folder / "study.json").read_bytes()
    report = json.loads(raw)
    pulse = report["pulse"]
    if not (
        report["schema"] == "aero-pulse-study/1"
        and pulse
        == {"width_s": 0.003, "end_s": 0.012, "height": 0.25, "damping": 0.02, "steps": 1920}
        and [c["site"] for c in report["cases"]] == ["center", "aft", "pair"]
    ):
        raise ValueError("Check the pulse and battery locations")
    for filename in ("loads.json", "loads.stl", "loads.tet"):
        data = (src / "sa-electric32" / filename).read_bytes()
        if report["sha256"][filename] != sha256(data).hexdigest():
            raise ValueError("Pulse inputs no longer match the fixed wall")
    for case in report["cases"]:
        if case["modes"]["tetraSHA256"] != report["sha256"]["loads.tet"]:
            raise ValueError("Pulse mesh does not match mode shapes")
        name = case["site"] + ".csv"
        table = gzip.decompress((folder / (name + ".gz")).read_bytes())
        validate(case, table, pulse)
        (output / name).write_bytes(table)
    (output / "study.json").write_bytes(raw)
    (dist / "pulse.json").write_bytes(raw)
