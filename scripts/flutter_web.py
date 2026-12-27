"""Check and publish the frequency-domain wing study using the standard library."""

import csv
import gzip
import itertools
import json
import math
import struct
from hashlib import sha256


def validate(study, tracks, fields, design):
    result = study["analysis"]
    [onset] = result["neutral"]
    pressure = study["model"]["pressurePa"]
    dry = study["structure"]
    points = study["resolution"]
    n = result["modes"]
    if not (
        study["schema"] == "aero-flutter/1"
        and dry["nodes"] == 10936
        and dry["free"] == 65028
        and dry["held"] == 588
        and dry["maxOrthogonalityError"] < 1e-7
        and len(dry["modes"]) == n == 20
        and all(0 <= m["residual"] < 1e-5 and m["frequencyHz"] > 0 for m in dry["modes"])
        and len(result["lengths"]) == n
        and len(pressure) == 251
        and pressure[0] == 0
        and all(a < b for a, b in itertools.pairwise(pressure))
        and study["model"]["mach"] == 0.85
        and result["panels"] == 500
        and result["maxResidual"] < 1e-7
        and result["minStepMAC"] >= 0.95
        and onset["growthBelowPerS"] < 0 < onset["growthAbovePerS"]
        and onset["minOverlap"] > 0.9999
        and onset["maxPoleDelta"] < 1e-5
        and onset["forwardLength"] + onset["reverseLength"] == len(pressure)
        and not result["divergencePa"]
        and [g["panels"] for g in points] == [125, 500, 1125, 2000]
        and points[1]["fullPressureError"] < 1e-8
        and all(
            g["workError"] < 1e-8
            and g["residual"] < 1e-8
            and g["mac"] > 0.95
            and math.isclose(g["pressurePa"], g["pressurePsi"] * study["model"]["psiPa"])
            and math.isclose(
                g["frequencyHz"] * math.pi * study["model"]["chordM"],
                study["model"]["velocityMps"] * g["k"],
            )
            for g in points
        )
        and all(
            math.isclose(points[1][key], onset[key], rel_tol=1e-5)
            for key in ("frequencyHz", "pressurePa")
        )
    ):
        raise ValueError("Check flutter model and neutral point")
    samples = list(csv.DictReader(tracks.decode("ascii").splitlines()))
    cursor = 0
    changes = []
    for branch, length in enumerate(result["lengths"], start=1):
        if not 1 <= length <= len(pressure):
            raise ValueError("Check branch length")
        prev = 0
        for i in range(length):
            row = samples[cursor]
            cursor += 1
            growth = float(row["growthPerS"])
            hz = float(row["frequencyHz"])
            if not (
                all(math.isfinite(float(v)) for v in row.values())
                and int(row["step"]) == i
                and int(row["branch"]) == branch
                and float(row["pressurePa"]) == pressure[i]
                and hz > 0
                and (i or math.isclose(hz, dry["modes"][branch - 1]["frequencyHz"]))
                and math.isclose(
                    float(row["decayRatio"]), -growth / math.hypot(2 * math.pi * hz, growth)
                )
                and 0.95 <= float(row["stepMAC"]) <= 1
                and 0 <= float(row["residual"]) < 1e-7
            ):
                raise ValueError("Inconsistent pressure continuation")
            if prev < 0 < growth:
                changes.append((branch, [i - 1, i]))
            prev = growth
    if (
        cursor != len(samples)
        or changes != [(onset["branch"], onset["bracket"])]
        or not pressure[onset["bracket"][0]] < onset["pressurePa"] < pressure[onset["bracket"][1]]
    ):
        raise ValueError("Check pressure bracket and pole identity")

    meta = study["design"]
    if not (
        len(study["sensitivity"]) == 30
        and len(meta["checks"]) == 12
        and len(meta["weights"]) == 4
        and max(meta["errors"].values()) < 1e-5
        and all(
            abs(t.get("relativePa", 0)) < 0.02 and abs(t.get("relativeHz", 0)) < 0.02
            for t in meta["checks"]
        )
        and len(design) == 8 * n * n * (17 + 4 * len(meta["k"]))
        and all(math.isfinite(v) for (v,) in struct.iter_unpack("<d", design))
    ):
        raise ValueError("Invalid design family")
    size = dry["nodes"]
    faces = study["model"]["elements"]
    count = 3 * (2 * faces[0] + faces[1])
    start = 12 * size
    entries = 3 * size * (1 + n + 2) + count + 2 * n * cursor + 14 * result["panels"]
    if (
        len(fields) != 4 * entries
        or max(v for (v,) in struct.iter_unpack("<I", fields[start : start + 4 * count])) >= size
    ):
        raise ValueError("Check wing field topology")
    if not all(math.isfinite(v) for (v,) in struct.iter_unpack("<f", fields)):
        raise ValueError("Invalid harmonic mode shapes")
    start = 4 * (3 * size * (n + 1) + count)
    if any(
        abs(sum(v * v for v in row) - 1) > 1e-5
        for row in struct.iter_unpack(f"<{2 * n}f", fields[start : start + 8 * n * cursor])
    ):
        raise ValueError("Mode coordinates are not normalized")


def publish(src, target, dist):
    raw = (src / "study.json").read_bytes()
    report = json.loads(raw)
    data = {}
    for name in ("tracks.csv", "fields.bin", "design.bin"):
        b = gzip.decompress((src / (name + ".gz")).read_bytes())
        if report["files"][name] != {"length": len(b), "sha256": sha256(b).hexdigest()}:
            raise ValueError(f"Unexpected flutter asset {name}")
        data[name] = b
    validate(report, data["tracks.csv"], data["fields.bin"], data["design.bin"])
    target.mkdir(exist_ok=True, parents=True)
    for name, b in data.items():
        (target / name).write_bytes(b)
    (target / "study.json").write_bytes(raw)
    (dist / "flutter.json").write_bytes(raw)
