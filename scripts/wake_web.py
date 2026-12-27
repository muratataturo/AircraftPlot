"""Check compressed display fields, discrete force balance and thermal shares.

The website does not need SciPy or a solver installation at build time.
"""

from __future__ import annotations

import csv
import gzip
import importlib
import io
import json
import math
import struct
from hashlib import sha256
from zipfile import ZIP_DEFLATED, ZipFile

PRIMARY = ["kolibri", "offboard1", "matrice300"]
SENSITIVITY = ["n12", "n8", "n16", "n20", "p30", "p120", "wide"]
EXTRA = ["small_dt", "central", "low_mix", "high_mix", "wide", "full", "n20"]


def export_csv(rows):
    f = io.StringIO()
    writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return f.getvalue().encode("utf-8-sig")


def match_forces(data, frame):
    forces = list(struct.iter_unpack("<ddd", data))
    if not len(forces) == frame["nodes"]:
        raise ValueError("Mismatched actuator force count")
    b = frame["balance"]
    target = (*b["lateralN"], b["weightN"])
    if any(
        not math.isclose(math.fsum(v), ref, rel_tol=1e-11, abs_tol=1e-10)
        for v, ref in zip(zip(*forces, strict=True), target, strict=True)
    ):
        raise ValueError("Actuator loads do not balance")


def display(src, output, key, d, frame=None):
    nx, ny, nz = d["shape"]
    words = 4 * nx * ny * nz + nx * ny + nx * nz + ny * nz
    if not (
        0 < d["maxError"] <= 1e-4
        and 2 * words == d["bytes"]
        and 0 < d["bytes"] <= 8 * 1024**2
        and len(d["factors"]) == 4
        and all(0 < v < 2.1e-4 for v in d["factors"])
        and d["quarter"] == (frame is None)
    ):
        raise ValueError("Incorrect wake display dimensions or resolution")

    def unpack(spec, name):
        if spec["file"] != name:
            raise ValueError("Incorrect wake field ID")
        raw = gzip.decompress((src / (name + ".gz")).read_bytes())
        if len(raw) != spec["bytes"] or sha256(raw).hexdigest() != spec["sha256"]:
            raise ValueError("Stale or truncated display field " + name)
        (output / name).write_bytes(raw)
        return raw

    unpack(d, key + ".bin")
    if frame is not None:
        match_forces(unpack(d["forces"], key + "-loads.bin"), frame)


def check_flow(c):
    f = c.get("flow") or c["run"]
    if not (
        f["pressureCells"] == math.prod(f["shape"])
        and f["t"] == c["settings"]["time"]
        and 0 < f["steps"] <= 120000
        and 0 < f["diskSpeed"] < 3
        and max(f["netFluxMax"], f["meanDivMax"], f["divMax"], f["impulseErrorMax"]) < 1e-8
        and abs(f["endMomentum"] + f["outgoingImpulse"] + f["bodyImpulse"] - f["appliedImpulse"])
        < 1e-8
    ):
        raise ValueError("Failed to balance the staggered wake")
    if "balance" in c:
        b, p = c["balance"], c["power"]
        if not (
            abs(b["weightN"] + b["dragN"] - b["requiredN"]) < 1e-9
            and abs(b["requiredN"] * b["speedMS"] * f["diskSpeed"] - b["diskPowerW"]) < 1e-8
            and abs(p["adjustedW"] * p["driveEfficiency"] - p["assumedLossW"] - b["diskPowerW"])
            < 1e-8
            and all(abs(v) < 1e-8 for v in c["checks"].values())
        ):
            raise ValueError("Airframe and power balance failed")


def plan(eng, setting, watts):
    return eng.study(
        {**setting, "profile": "manual", "cooldownMin": 10},
        [{"minutes": 2.5, "powerKw": watts / 1000, "ambientC": 15} for _ in range(2)],
    )


def packs(eng, formats, key, c, d, files=None, inputs=None):
    for fmt, settings in formats.items():
        p = c["packs"][fmt]
        cfg = plan(eng, settings, c["power"]["adjustedW"])
        candidates = eng.run(d, cfg, ["battery"])["battery"]["candidates"]
        feasible = {}
        for s in candidates:
            for n in range(s["minParallel"], s["maxParallel"] + 1):
                total = n * s["series"]
                feasible[total] = min(feasible.get(total, (s["series"], n)), (s["series"], n))
        ts = p["trials"]
        passed = p["state"] == "ok"
        if not (
            p["limitC"] == 50
            and [row["cells"] for row in ts] == sorted(feasible)[: len(ts)]
            and all(
                (row["series"], row["parallel"]) == feasible[row["cells"]]
                and ((row["peakCellC"] <= 50) == (passed and i == len(ts) - 1))
                for i, row in enumerate(ts)
            )
            and p["initial"] == (ts[0] if ts else None)
            and p["selected"] == (ts[-1] if passed else None)
            and (passed or (p["state"] == "infeasible" and len(ts) == len(feasible)))
        ):
            raise ValueError(f"Check hover cell acceptance for {key} {fmt}")
        if files is None:
            continue
        filename = key + "/" + fmt + ".json"
        raw = (inputs / filename).read_bytes()
        design = json.loads(raw)
        if not (
            design["schema"] == "aero-design/1"
            and design["id"] == key
            and design["design"] == d
            and design["engineering"] == cfg
            and design["name"]
            and design["paint"]
        ):
            raise ValueError("Check hover input " + filename)
        files[filename] = raw
        if not passed:
            continue
        trace = p["trace"]
        if not (
            p["thermalCheck"]["cellErrorK"] < 0.005
            and p["thermalCheck"]["solidErrorK"] < 0.005
            and [x[0] for x in trace] == [5 * i for i in range(181)]
            and max(r[1] for r in trace) == ts[-1]["peakCellC"]
            and set(p["response"]) == {"mechanical", "thermal", "combined"}
        ):
            raise ValueError("Unverified 300 s structural load")
        for r in p["response"].values():
            if not (
                r["minJ"] > 0
                and r["fixedNodes"] == 0
                and r["relative"] <= 1e-7
                and r["check"]["cauchyMPa"] < 1e-7
                and r["check"]["nodalForceL2"] < 1.1e-7
                and 0 <= r["misesP99MPa"] <= r["maxMisesMPa"]
                and r["maxDispMm"] >= 0
            ):
                raise ValueError("TET4 verification failed for " + key)


def publish(lib, root, dist, public):
    rotor = importlib.import_module(lib.__name__ + ".rotor")
    eng = importlib.import_module(lib.__name__ + ".engineering")
    src = root / "examples/wake"
    output = public / "examples/wake"
    output.mkdir(parents=True, exist_ok=True)
    raw = (src / "wake.json").read_bytes()
    data = json.loads(raw)
    meta = json.loads(
        (root / lib.__name__.split(".")[0] / "creative/volume/wake/measurements.json").read_bytes()
    )
    original = json.loads((root / "examples/rotor/packs.json").read_bytes())["cases"]
    expected = (
        [k + "-" + v for k in PRIMARY for v in ("n8", "n12", "n16", "long8")]
        + ["matrice300-" + v for v in EXTRA]
        + [k + "-n12" for k in rotor.REFERENCES]
        + ["w79963777-" + v for v in SENSITIVITY if v != "n12"]
    )
    if not (
        data["schema"] == "aero-hover-wake/1"
        and list(data["laboratory"]) == PRIMARY
        and data["primary"] == "matrice300"
        and data["reference"] == meta
        and data["order"] == expected
        and data["sensitivityCase"] == "w79963777"
        and sorted(data["sensitivity"]) == sorted(SENSITIVITY)
        and list(data["frames"]) == list(rotor.REFERENCES)
    ):
        raise ValueError("Missing hover comparison or reference")
    return materialize(lib, rotor, eng, src, dist, output, raw, data, meta, original)


def observation_rows(meta):
    points = []
    for c in meta["cases"]:
        key = c["id"]
        if c["cant"] != "flat":
            continue
        for s, u in c["offset"]:
            points.append((key, "offset", s, None, u))
        for r, u in c["median"]:
            points.append((key, "profile", 3.0, r, u))
        for s, w, u in c["stations"]:
            points.append((key, "width", s, None, w))
            points.append((key, "center", s, None, u))
    return points


def materialize(lib, rotor, eng, src, dist, output, raw, data, meta, original):
    output.mkdir(parents=True, exist_ok=True)
    files = {}
    records = []
    samples = []
    expected = observation_rows(meta)
    for key, entry in data["laboratory"].items():
        ids = {key, "offboard2"} if key == "offboard1" else {key}
        names = [name.split("-")[1] for name in data["order"] if name.startswith(key + "-")]
        if list(entry["versions"]) != names:
            raise ValueError("Missing disk grid " + key)
        display(src, output, key, entry["display"])
        for grid, variant in entry["versions"].items():
            check_flow(variant)
            if [
                tuple(r[k] for k in ("case", "kind", "s", "r", "observed"))
                for r in variant["points"]
            ] != [p for p in expected if p[0] in ids]:
                raise ValueError("Misaligned probe data for " + key)
            for row in variant["points"]:
                known = row["kind"] != "offset" and row["s"] >= 2.5
                if (row["jet"] is not None) != known or (
                    row["cfd"] is None and row["s"] <= variant["mesh"]["depth"]
                ):
                    raise ValueError("Unexpected missing or extrapolated probe")
                samples.append({"run": grid, **row})
    configs = rotor.pack_options()
    baselines = {a["id"]: a for a in original}
    for key, entry in data["frames"].items():
        d = lib.design(key)
        if not (
            d == entry["design"]
            and d["minutes"] == 5
            and d["alt"] == 0
            and entry["tetraSHA256"] == baselines[key]["tetraSHA256"]
            and math.isclose(
                entry["power"]["baselineW"] / 1000, lib.analyze(d)["hoverKw"], rel_tol=1e-6
            )
        ):
            raise ValueError("Rotor data changed for " + key)
        check_flow(entry)
        display(src, output, key, entry["display"], entry)
        packs(eng, configs, key, entry, d, files, src / "inputs")
        for fmt, p in entry["packs"].items():
            old = baselines[key]["packs"][fmt]
            if p["previous"] != (old["trials"][-1] if old["state"] == "ok" else None):
                raise ValueError("Baseline hover selection changed")
            r = p["selected"] or {}
            base = p["previous"] or {}
            stats = p.get("response", {}).get("combined", {})
            records.append(
                {
                    "id": key,
                    "model": rotor.REFERENCES[key]["name"],
                    "format": fmt,
                    "massKg": d["mass"],
                    "diagonalM": entry["plan"]["length"],
                    "diameterM": d["diameter"],
                    "thrustN": entry["balance"]["requiredN"],
                    "downN": entry["balance"]["dragN"],
                    "baseW": entry["power"]["baselineW"],
                    "adjustedW": entry["power"]["adjustedW"],
                    "baseCells": base.get("cells"),
                    "state": p["state"],
                    **{k: r.get(k) for k in ("cells", "kg", "peakCellC", "endSoc")},
                    "elements": entry["elements"],
                    **{
                        k: stats.get(k) for k in ("maxDispMm", "maxMisesMPa", "misesP99MPa", "minJ")
                    },
                }
            )
    for entry in data["sensitivity"].values():
        check_flow(entry)
        packs(eng, configs, data["sensitivityCase"], entry, lib.design(data["sensitivityCase"]))
    for name, content in [
        ("wake.json", raw),
        ("probes.csv", export_csv(samples)),
        ("aircraft.csv", export_csv(records)),
    ]:
        (output / name).write_bytes(content)
        files[name] = content
    with ZipFile(output / "examples.zip", "w", compression=ZIP_DEFLATED) as z:
        for name, content in files.items():
            z.writestr(name, content)
    (dist / "wake-index.json").write_text(
        json.dumps({"sha256": sha256(raw).hexdigest(), "bytes": len(raw)}), encoding="utf-8"
    )
    return records
