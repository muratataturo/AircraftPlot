"""Prepare standalone V15 examples. Build-time inspection needs only the stdlib."""

import argparse
import csv
import gzip
import io
import json
import math
import shutil
import struct
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

MEMBER = "e5e99191830b2cf41e57aed886da1a51f69393c0cefaac1866d568a4cd7d8a13"
COUNTS = [21349, 6, 14134]
MODES = ("linear", "nonlinear")
CASES = ("gvw", "viscous", "normal")


def inspect(raw, report, law):
    """Cross-check order, units, topology and result fields before publication."""
    b = io.BytesIO(raw)
    offsets = {}

    def require(name):
        if b.readline() != name.encode() + b"\n":
            raise ValueError("Unexpected wingbox VTK section " + name)

    def read(name, count, kind):
        offsets[name] = b.tell()
        values = struct.unpack(f">{count}{kind}", b.read(count * struct.calcsize(">" + kind)))
        if b.read(1) != b"\n" or (kind == "d" and not all(map(math.isfinite, values))):
            raise ValueError("Invalid VTK values in " + name)
        return values

    def scalar(name, n, kind="i"):
        require(f"SCALARS {name} " + ("int" if kind == "i" else "double") + " 1")
        require("LOOKUP_TABLE default")
        return read(name, n, kind)

    require("# vtk DataFile Version 3.0")
    require("V15 wingbox - independent static study")
    require("BINARY")
    require("DATASET UNSTRUCTURED_GRID")
    if (
        report["counts"] != COUNTS
        or report["nodes"] != 13858
        or report["offsetBars"] != 4439
        or report["memberSHA256"] != MEMBER
    ):
        raise ValueError("Unexpected NASA V15 structural inventory")
    active = report["nodes"]
    n = active + 2 * report["offsetBars"]
    count = sum(COUNTS)
    width = sum(a * b for a, b in zip(COUNTS, (5, 4, 3), strict=True))
    require(f"POINTS {n} double")
    x = read("points", 3 * n, "d")
    require(f"CELLS {count} {width}")
    cells = read("cells", width, "i")
    require(f"CELL_TYPES {count}")
    types = read("types", count, "i")
    start = 0
    row = 0
    for size, num, vtk in zip((4, 3, 2), COUNTS, (9, 5, 3), strict=True):
        for _ in range(num):
            ids = cells[start + 1 : start + 1 + size]
            if (
                cells[start] != size
                or types[row] != vtk
                or min(ids) < 0
                or max(ids) >= n
                or len(set(ids)) != size
            ):
                raise ValueError("Invalid wingbox topology")
            row += 1
            start += size + 1
    require(f"POINT_DATA {n}")
    scalar("grid", n)
    if sum(scalar("beam_offset", n)) != n - active:
        raise ValueError("Incorrect number of offsets")
    if (
        sum(x.bit_count() for x in scalar("held_xyz", n)) != report["fixed"]
        or report["fixed"] != 476
    ):
        raise ValueError("Incorrect number of restraints")
    arrays = []
    for key in ("displacement_m", "rotation_rad", "applied_N", "reaction_N"):
        require(f"VECTORS {key} double")
        arrays.append(read(key, 3 * n, "d"))
    u, _, f, r = arrays
    require(f"CELL_DATA {count}")
    ids = scalar("eid", count)
    if len(set(ids)) != count:
        raise ValueError("Repeated element ID")
    scalar("prop", count)
    groups = scalar("category", count)
    if set(groups) != set(range(8)):
        raise ValueError("Missing wingbox components")
    energy = scalar("energy_J", count, "d")
    stress = scalar("shell_mean_membrane_equivalent_MPa", count, "d")
    axial = scalar("beam_axial_MPa", count, "d")
    if b.read(1):
        raise ValueError("Unknown VTK footer")
    a = report["results"][law]
    peak = max(math.hypot(*u[j : j + 3]) for j in range(0, 3 * active, 3))
    applied = [math.fsum(f[j::3]) for j in range(3)]
    if (
        not math.isclose(peak, a["maxDispM"], rel_tol=1e-11)
        or max(abs(a["loadN"][j] - applied[j]) for j in range(3)) > 1e-5
        or max(abs(math.fsum(r[j::3]) + applied[j]) for j in range(3)) > 2e-6 * sum(map(abs, f))
        or not math.isclose(sum(energy), a["strainEnergyJ"], rel_tol=1e-10)
        or max(stress) != a["shellMembranePeakMPa"]
        or max(axial) != a["beamAxialMaxMPa"]
        or min(axial) != a["beamAxialMinMPa"]
        or a["relativeResidual"] > 1e-6
        or a["relativeMoment"] > 2e-6
        or any(abs(v) > 1e-15 for v in f[3 * active :])
    ):
        raise ValueError("Inconsistent wingbox fields")
    # The two response types must use the same reference coordinates and loads.
    source = sha256()
    for vals, k in ((x, "d"), (cells, "i"), (f, "d")):
        source.update(struct.pack(f">{len(vals)}{k}", *vals))

    def percentile(vals):
        return sorted(vals)[math.ceil(0.99 * len(vals)) - 1]

    return {
        "offsets": offsets,
        "points": n,
        "active": active,
        "elements": count,
        "indices": width,
        "inputSHA256": source.hexdigest(),
        "bytes": len(raw),
        "sha256": sha256(raw).hexdigest(),
        "p99Energy": percentile(energy),
        "p99Shell": percentile(stress[: -COUNTS[-1]]),
        "p99Beam": percentile(list(map(abs, axial[-COUNTS[-1] :]))),
        **{
            key: a[key]
            for key in (
                "maxDispM",
                "maxVerticalM",
                "relativeResidual",
                "loadN",
                "strainEnergyJ",
                "energyByComponentJ",
                "shellMembranePeakMPa",
                "beamAxialMinMPa",
                "beamAxialMaxMPa",
            )
        },
    }


def collect(key, run, dest):
    report = json.loads((run / "report.json").read_bytes())
    dest.mkdir(exist_ok=True, parents=True)
    for law in MODES:
        for ext in (".vtk", "-nodes.csv"):
            name = law + ext
            raw = (run / name).read_bytes()
            if sha256(raw).hexdigest() != report["files"][name]:
                raise ValueError("Changed V15 results")
            if ext == ".vtk":
                inspect(raw, report, law)
            (dest / (key + "-" + name + ".gz")).write_bytes(
                gzip.compress(raw, compresslevel=8, mtime=0)
            )
    shutil.copyfile(run / "report.json", dest / (key + ".json"))


def build(root, output, dist, add):
    folder = root / "examples/volume/wingbox"
    target = output / "wingbox"
    target.mkdir(exist_ok=True)
    values = {}
    rans = sha256((root / "examples/volume/rans/rans.json").read_bytes()).hexdigest()
    with ZipFile(output / "wingbox-airframe.zip", "w") as archive:
        for name in ("LICENSE", "VOLUME.md"):
            add(archive, name, (root / name).read_bytes())
        for name in ("README.md", "checks.csv"):
            shutil.copyfile(folder / name, target / name)
            add(archive, name, (folder / name).read_bytes())
        for key in CASES:
            raw = (folder / (key + ".json")).read_bytes()
            report = json.loads(raw)
            loading = report["loading"]
            if key == "gvw":
                if loading != {"source": "GVW", "subcase": 2, "SPC": 2, "LOAD": 3}:
                    raise ValueError("Expected NASA V15 subcase 2")
            elif (
                loading["inputSHA256"] != rans
                or loading["wallLoad"] != ("total" if key == "viscous" else "pressure")
                or loading["neighbors"] != 48
            ):
                raise ValueError("Wingbox solution belongs to another pressure distribution")
            add(archive, key + "/report.json", raw)
            (target / (key + ".json")).write_bytes(raw)
            results = {}
            for law in MODES:
                for ext in (".vtk", "-nodes.csv"):
                    name = law + ext
                    data = gzip.decompress((folder / (key + "-" + name + ".gz")).read_bytes())
                    if sha256(data).hexdigest() != report["files"][name]:
                        raise ValueError("V15 file checksum mismatch")
                    add(archive, key + "/" + name, data)
                    if ext == ".vtk":
                        results[law] = inspect(data, report, law)
                        (target / (key + "-" + name)).write_bytes(data)
            if results["linear"]["inputSHA256"] != results["nonlinear"]["inputSHA256"]:
                raise ValueError("Mismatched linear/nonlinear model")
            values[key] = results
        with (folder / "checks.csv").open(encoding="utf-8-sig", newline="") as f:
            checks = list(csv.DictReader(f))
        thresholds = {"steps": 1e-6, "shear": 1e-4, "support24": math.inf, "support96": math.inf}
        if [c["test"] for c in checks] != list(thresholds):
            raise ValueError("Missing sensitivity cases")
        for c in checks:
            name = c["test"]
            kind = "nonlinear" if name == "steps" else "linear"
            original = values["viscous" if name.startswith("support") else "gvw"][kind]
            if (
                c["kinematics"] != kind
                or not math.isclose(float(c["referenceM"]), original["maxDispM"])
                or not all(
                    math.isfinite(float(v))
                    for k, v in c.items()
                    if k not in ("test", "kinematics", "variantNodeSHA256")
                )
                or not 0 <= float(c["relativeL2"]) <= thresholds[name]
                or float(c["relativeResidual"]) > 1e-6
                or float(c["relativeMoment"]) > 2e-6
                or len(bytes.fromhex(c["variantNodeSHA256"])) != 32
            ):
                raise ValueError("Invalid sensitivity study " + name)
    (dist / "volume-wingbox.json").write_text(
        json.dumps(values, allow_nan=False, separators=(",", ":")), encoding="ascii"
    )


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("key", choices=CASES)
    p.add_argument("run", type=Path)
    p.add_argument("dest", type=Path)
    collect(**vars(p.parse_args()))


if __name__ == "__main__":
    main()
