"""Recompute chordwise comparisons from the NASA run files and full-span SU2 archives."""

import argparse
import csv
import gzip
import json
import re
import zipfile
from hashlib import sha256
from importlib import import_module
from pathlib import Path
from statistics import fmean
from tempfile import TemporaryDirectory
from urllib.request import urlopen

from .lift_web import FLOW, SRC, VOLUME, read, verify

pressure = import_module(VOLUME + ".rans.pressure")

BASE = "https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/"
DIGEST = {
    "2014/10/t197R44.csv": "67c9426f1d0330e2000bb00ff08a76ea9d069f01bb9e56488c613445a25b3d97",
    "2014/10/t197R51.csv": "503bec6167de56ad9bc18c87b0413fbeeef2bc1b960e5d8711ca07e62d00c70f",
    "2014/10/t197R53.csv": "55acd22fbc5e905d56ad5a482fea8c6d787797f2d3ca0d4747fd2377123e9f34",
    "2012/11/t197R44p.dat_.zip": "a630bf041696aacd779885ebd5be464c4632cb9367700e9dfcfe6a07973202af",
    "2012/11/t197R51p.dat_.zip": "d54298821a2850e836151c7ae3147f7dbce8a1ec3992c49209e7d3a1560e003d",
    "2012/11/t197R53p.dat_.zip": "9e36120b95bc0774ba2ca4dab0f184b0e91965cbc4624ecfd6af747fe70f6228",
}


AMES_DIGEST = {
    "2012/06/t216R126.csv": "dde27ff47a8ba4ecda664ec3e98c5dc57a0a97a4963d0c6367c23683fa42a5b3",
    "2012/06/t216R130.csv": "1bd16068291081d38f584eb4f5d27fba3ea0914fb49e9569b65db5acfb524f25",
    "2012/06/t216R133.csv": "ee44c8847a1d4093dd8723300ec3bf72a38ff6ecd37419b3ef977e74021435cf",
    "2012/11/t216R126p.dat_.zip": "b4b3a61432dfeef160627f487d72b6fb3ea8a6c7d72b5d14f37249432cb35529",
    "2012/11/t216R130p.dat_.zip": "163a7bda63647bc7cff7e0a110d9be93c3e7e0627187454382a814c850c24264",
    "2012/11/t216R133p.dat_.zip": "817c4456f60a1ff315c847736bf27a782587d0cfce647f88ba08a83f0a87c2f7",
}


def fetch_observations(target):
    """Fetch only the twelve fixed NASA inputs. Leave existing folders untouched."""
    if target.exists():
        raise FileExistsError(target)
    target.parent.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=target.parent) as temp:
        work = Path(temp) / "tunnel"
        work.mkdir()
        for entry, expected in {**DIGEST, **AMES_DIGEST}.items():
            with urlopen(BASE + entry, timeout=45) as response:
                raw = response.read(1024**2 + 1)
            if len(raw) > 1024**2 or sha256(raw).hexdigest() != expected:
                raise ValueError("NASA CRM archive has changed: " + entry)
            (work / Path(entry).name).write_bytes(raw)
        work.rename(target)


def ntf(root):
    return tunnel(root, 197)


def tunnel(root, test):
    """Join by run and point, never by the rounded values in the zone titles."""
    if test not in (197, 216):
        raise ValueError("Use a supported NASA CRM test number")
    ames = test == 216
    runs = pressure.AMES if ames else pressure.RUNS
    fingerprints = AMES_DIGEST if ames else DIGEST
    for key, digest in fingerprints.items():
        path = root / Path(key).name
        if path.stat().st_size > 1024 * 1024 or sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Expected the original NASA CRM test {test} file {path.name}")
    layout = []
    records = []
    for run in runs:
        forces = {}
        with (root / f"t{test}R{run}.csv").open(encoding="ascii", newline="") as f:
            for row in csv.DictReader(f):
                if [float(row[k]) for k in ("TEST", "RUN", "CONFIG", "SERIES")] != [
                    test,
                    run,
                    1,
                    8 if ames else 11,
                ]:
                    raise ValueError("Select the NASA CRM wing–body repeats")
                point = int(float(row["SEQUENCE" if ames else "POINT"]))
                fields = (
                    ("ALPWICS", "CS2S_CL", "CS2S_CD", "CS2S_CPM", "MWICS", "CREYN")
                    if ames
                    else ("AWALL", "CLWALL", "CDWALL", "CMWALL", "MWALL", "CREYN")
                )
                forces[point] = {
                    "point": point,
                    **{k: float(row[f]) for k, f in zip(pressure.METRICS, fields, strict=True)},
                }
        with zipfile.ZipFile(root / f"t{test}R{run}p.dat_.zip") as z:
            raw = z.read(f"t{test}R{run}p.dat").decode("ascii")
        chunks = raw.split("DATASETAUXDATA Run")[1:]
        if len(chunks) != len(forces) * len(pressure.LAYOUT):
            raise ValueError("Incomplete pressure stations")
        for i, (point, row) in enumerate(forces.items()):
            cp = []
            extras = []
            plan = []
            for j, (eta, wbl, chord) in enumerate(pressure.LAYOUT):
                header, body = chunks[i * len(pressure.LAYOUT) + j].split("ZONE")
                values = [float(s.split("million")[0]) for s in re.findall(r'="([^"]+)"', header)]
                expected = [
                    run,
                    point,
                    row["mach"],
                    # The Ames zone header is numerically consistent with
                    # a per-foot value. Use only CREYN for the chord Reynolds.
                    row["reMillions"] * 12 / 7.447 if ames else row["reMillions"],
                    row["alpha"],
                    row["lift"],
                ]
                if any(
                    abs(x - y) > d
                    for x, y, d in zip(
                        values,
                        expected,
                        (
                            0,
                            0,
                            0.005001,
                            0.01 if ames else 0.005001,
                            0.005001,
                            0.00005001,
                        ),
                        strict=True,
                    )
                ):
                    raise ValueError("Wrong tunnel pressure point or operating condition")
                title, *readings = body.strip().splitlines()
                if title != f'T="Eta={eta:.3f}"':
                    raise ValueError("Unexpected span station")
                pairs = [tuple(map(float, t.split())) for t in readings]
                nose = [p[0] for p in pairs].index(0)
                groups = {}
                if ames and not 4.95 < row["reMillions"] < 5.05:
                    raise ValueError("Unexpected chord Reynolds number")
                for h, (x, value) in enumerate(pairs):
                    if not 0 <= x <= 1 or (value != -888.0 and not -5 < value < 3):
                        raise ValueError("Unrecognized pressure value")
                    groups.setdefault((x, "upper" if h <= nose else "lower"), []).append(value)
                # Where the published table repeats a location, retain the
                # individual readings and weight the location only once.
                taps = [{"x": x, "side": side} for x, side in groups]
                plan.append(
                    {
                        "eta": eta,
                        "y": wbl * 0.0254,
                        "nominalChord": chord * 0.0254,
                        "start": len(cp),
                        "taps": taps,
                    }
                )
                for vals in groups.values():
                    if len(vals) > 1:
                        extras.append([len(cp), *vals])
                    cp.append(None if -888.0 in vals else fmean(vals))
            if (
                (layout and layout != plan)
                or len(cp) != 230
                or cp.count(None) != (0 if ames else 5)
            ):
                raise ValueError("Tap layout differs from the tunnel records")
            layout = plan
            row["cp"] = cp
            if ames:
                if len(extras) != 15 or not all(len(x) == 3 for x in extras):
                    raise ValueError("Unexpected coincident tap coordinates")
                row["duplicates"] = extras
        records.append({"run": run, "points": list(forces.values())})
    return {
        "layout": layout,
        "records": records,
        "sources": {BASE + k: v for k, v in fingerprints.items()},
    }


def profiles(directory, audit, layout):
    """Use only hash-matched converged walls, in SI units at full scale."""
    import numpy as np

    for name in ("surface.csv", "surface.vtu"):
        path = directory / name
        if (
            path.stat().st_size > 20 * 1024**2
            or sha256(path.read_bytes()).hexdigest() != audit["sourceSHA256"][name]
        ):
            raise ValueError("Pressure extraction needs the audited wall")
    d = import_module(VOLUME + ".rans.vtu").fields(directory / "surface.vtu", 9)
    a = np.loadtxt(directory / "surface.csv", delimiter=",", skiprows=1)
    x = a[:, 1:4]
    cp = 0.8 * a[:, 8] - 2 / (1.4 * FLOW["mach"] ** 2)
    vt_error = float(np.max(np.abs(cp - d["Pressure_Coefficient"])))
    if (
        not np.array_equal(d["Points"], x.astype("f"))
        or not np.isfinite(a).all()
        or np.any(a[:, 5:8] != 0)
        or vt_error > 2e-6
    ):
        raise ValueError("Check wall point identities, no-slip state and Cp")
    q = d["connectivity"].reshape(-1, 4)
    right = []
    left = []
    for _, wbl, chord in pressure.LAYOUT:
        for sign, dest in ((1, right), (-1, left)):
            row = pressure.section(x, q, cp, sign * wbl * 0.0254)
            if abs(row["chord"] / (chord * 0.0254) - 1) > 0.003:
                raise ValueError("Projected chord does not match CRM pressure row")
            dest.append(row)
    from .verify_pressure import alt_sample

    check, error = alt_sample(layout, right, x, q, d["Pressure_Coefficient"])
    # Self-contained, little-endian, original wall connectivity. No decimation.
    mesh = np.array([len(x), len(q)], dtype="<u4").tobytes()
    mesh += np.column_stack((x, cp)).astype("<f4").tobytes() + q.astype("<u4").tobytes()
    return right, left, vt_error, check, error, mesh


def extract(directory, level, layout, published=SRC, *, output=None):
    samples = []
    replay = verify(published / level, level)
    for i, p in enumerate(replay["points"]):
        tag = f"run-{i:02d}"
        a = read(published / level / f"{tag}-audit.json")
        right, left, err, check, inverse, mesh = profiles(directory / tag, a, layout)
        filename = f"wall-{level}-{i:02d}.bin"
        if output is not None:
            (output / (filename + ".gz")).write_bytes(gzip.compress(mesh, mtime=0))
        rhs = pressure.sample(layout, right)
        lhs = pressure.sample(layout, left)
        mirror = max(abs(r - l) for r, l in zip(rhs, lhs, strict=True) if r is not None)
        if mirror > 1e-5:
            raise ValueError("Left and right wing pressure taps do not agree")
        samples.append(
            {
                "level": level,
                "point": p,
                "selected": replay["selected"] == i,
                "profiles": right,
                "maxMirror": mirror,
                "maxVtu": err,
                "bilinear": check,
                "maxInverseM": inverse,
                "wall": {
                    "file": filename,
                    "bytes": len(mesh),
                    "sha256": sha256(mesh).hexdigest(),
                },
                "source": {n: a["sourceSHA256"][n] for n in ("surface.csv", "surface.vtu")},
            }
        )
    return samples


def write_gz(path, data):
    buf = json.dumps(data, allow_nan=False, separators=(",", ":")).encode("ascii")
    path.write_bytes(gzip.compress(buf, mtime=0))


def build(ntf_files, sources, output, published=SRC):
    from .pressure_web import collect, tables

    data = ntf(ntf_files)
    ames = tunnel(ntf_files, 216)
    output.mkdir(exist_ok=False, parents=True)
    write_gz(output / "observations.json.gz", data)
    write_gz(output / "ames-observations.json.gz", ames)
    for directory in sources:
        tag = read(directory / "lift.json")["level"].removeprefix("full-")
        if tag not in ("131", "222", "212", "L1") or (output / f"{tag}.json.gz").exists():
            raise ValueError("Pass exactly one copy of each level")
        points = extract(directory, tag, data["layout"], published, output=output)
        write_gz(output / f"{tag}.json.gz", points)
        write_gz(
            output / f"ames-{tag}.json.gz",
            extract(directory, tag, ames["layout"], published),
        )
    result = collect(output, published)
    for name, contents in tables(result).items():
        (output / name).write_bytes(contents)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "ntf_files",
        type=Path,
        help="Directory with original NTF 197 and Ames 216 CSV and ZIP files",
    )
    parser.add_argument("output", type=Path, help="New directory to create")
    parser.add_argument(
        "sources",
        nargs="+",
        type=Path,
        help="Unzipped lift case folders with run-*/surface.*",
    )
    parser.add_argument(
        "--fetch",
        action="store_true",
        help="Download pinned NASA inputs to a new folder before processing",
    )
    args = parser.parse_args()
    if args.fetch:
        fetch_observations(args.ntf_files)
    data = build(args.ntf_files, args.sources, args.output)
    for item in data["cases"]:
        if item["selected"]:
            print(item["level"], item["lift"]["all"])


if __name__ == "__main__":
    main()
