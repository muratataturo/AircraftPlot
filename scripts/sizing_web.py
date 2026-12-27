"""Validate the discrete 3D sizing search and publish the candidate histories."""

import csv
import io
import math
import re
from hashlib import sha256
from importlib import import_module
from zipfile import ZIP_DEFLATED, ZipInfo


def rows(data):
    return list(csv.DictReader(io.StringIO(data.decode("utf-8"))))


def table(src, name):
    return rows((src / name).read_bytes())


def write(archive, name, data):
    if archive is not None:
        archive.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)


def key_check(key):
    if not re.fullmatch(r"[A-Za-z0-9_-]+", key):
        raise ValueError("Unexpected sizing key")
    return key


def store(origin, dest):
    payload = (origin / "sizing.csv").read_bytes()
    cases = rows(payload)
    logs = {}
    for r in cases:
        key = key_check(r["id"])
        raw = (origin / key / "evaluations.csv").read_bytes()
        if sha256(raw).hexdigest() != r["tableSHA256"]:
            raise ValueError("Search log differs from summary")
        logs[key] = raw
    (dest / "sizing").mkdir(exist_ok=True)
    for key, data in logs.items():
        (dest / "sizing" / (key + ".csv")).write_bytes(data)
    (dest / "sizing.csv").write_bytes(payload)


def ordered(eng, design, largest):
    result = eng.run(design, modules=["battery"])["battery"]
    # All feasible factorizations up to the recorded count, independently of
    # heap-based iteration in the solver. Tie-break by series count.
    eligible = {}
    for a in sorted(result["candidates"], key=lambda a: a["series"]):
        s = a["series"]
        for p in range(a["minParallel"], min(largest // s, a["maxParallel"]) + 1):
            eligible.setdefault(p * s, (s, p))
    return [(n, *eligible[n]) for n in sorted(eligible)]


def publish(lib, src, solved, archive=None):
    eng = import_module(lib.__name__ + ".engineering")
    source = (src / "sizing.csv").read_bytes()
    write(archive, "sizing.csv", source)
    entries = rows(source)
    needed = [k for k, v in solved.items() if float(v["peakCellC"]) > float(v["targetC"])]
    if needed != [v["id"] for v in entries]:
        raise ValueError("Search coverage differs from survey")
    outputs = {}
    for item in entries:
        key = key_check(item["id"])
        prior = solved[key]
        design = lib.design(key, archived=True)
        name = "sizing/" + key + ".csv"
        raw = (src / name).read_bytes()
        log = rows(raw)
        target = float(prior["targetC"])
        if (
            len(log) != int(item["evaluations"])
            or len(log) < 2
            or sha256(raw).hexdigest() != item["tableSHA256"]
            or float(item["targetC"]) != target
            or any(
                float(log[0][k]) != float(prior[v]) or float(item[w]) != float(prior[v])
                for k, v, w in (
                    ("series", "series", "initialS"),
                    ("parallel", "parallel", "initialP"),
                    ("kg", "packKg", "initialKg"),
                    ("peakCellC", "peakCellC", "initialPeakC"),
                )
            )
            or any(float(item[k]) != float(log[-1][k]) for k in log[-1])
            or float(log[-2]["peakCellC"]) != float(item["previousPeakC"])
            or int(log[-2]["cells"]) != int(item["previousCells"])
            or not 0 <= float(item["cellErrorK"]) < 0.001
            or not 0 <= float(item["solidErrorK"]) < 0.02
        ):
            raise ValueError("Check the search history for " + key)
        for r, expected in zip(log, ordered(eng, design, int(item["cells"])), strict=True):
            if not (
                tuple(int(r[k]) for k in ("cells", "series", "parallel")) == expected
                and all(math.isfinite(float(v)) for v in r.values())
                and 0 < float(r["kg"]) < design["mass"]
                and math.isclose(
                    float(r["kg"]) / expected[0], float(prior["packKg"]) / int(log[0]["cells"])
                )
                and float(r["marginK"]) == target - float(r["peakCellC"])
                and (float(r["peakCellC"]) <= target) == (r is log[-1])
            ):
                raise ValueError("Inconsistent candidate for " + key)
        outputs[key] = {
            k: float(item[k])
            for k in (
                "initialKg",
                "evaluations",
                "previousPeakC",
                "previousCells",
                "series",
                "parallel",
                "kg",
                "peakCellC",
                "marginK",
                "endSoc",
                "lossKwh",
                "cellErrorK",
                "solidErrorK",
            )
        }
        write(archive, name, raw)
    return outputs
