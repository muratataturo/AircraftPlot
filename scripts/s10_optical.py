"""Match optical marker positions and compare full 3D displacement increments.

The camera and FE coordinates use the same ground-marker reference. Only
the measured root angle and three root centroids set the camera transform.
No model displacement, tip curve or strain enters the optical registration.
"""

import argparse
import csv
import gzip
import hashlib
import json
from io import BytesIO, StringIO
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from scipy.io import loadmat
from scipy.spatial import cKDTree
from scipy.spatial.distance import cdist
from scipy.spatial.transform import Rotation

from .extract_s10 import RAW, SOURCE
from .package_s10 import ROOT, encode, equilibrium, files, structure, study


def register(cam, reference, degrees):
    """Accept unambiguous and unique nearest matches only. Never fill gaps."""
    complete = np.isfinite(cam).all(axis=(0, 2))
    repeats = np.all(cam[1:] == cam[:-1], axis=-1).sum(axis=0)
    keep = complete & (repeats < len(cam) - 1)
    raw = np.flatnonzero(keep)
    points = cam[:, raw]
    centers = points.mean(axis=0)
    anchors = centers[:, 1] < 0.075
    fixed = reference[:, 1] < 0.030
    if anchors.sum() != 3 or fixed.sum() != 3:
        raise ValueError("Expected three root markers in both coordinate systems")
    rot = Rotation.from_euler("y", -degrees, degrees=True)
    origin = centers[anchors].mean(axis=0)
    adjusted = rot.apply(centers - origin) + reference[fixed].mean(axis=0)
    pair = np.column_stack([adjusted[:, 0], np.hypot(adjusted[:, 1], adjusted[:, 2])])
    target = np.column_stack([reference[:, 0], np.hypot(reference[:, 1], reference[:, 2])])
    costs = cdist(pair, target)
    index = costs.argmin(axis=1)
    ordered = np.sort(costs, axis=1)
    error = ordered[:, 0]
    gap = ordered[:, 1] - error
    clear = (error < 0.015) & (gap > 0.005)
    selected = clear & (np.bincount(index[clear], minlength=len(reference))[index] == 1)
    if not selected[anchors].all() or set(index[anchors]) != set(np.where(fixed)[0]):
        raise ValueError("Ambiguous root assignment")
    moved = rot.apply((points - centers).reshape(-1, 3)).reshape(points.shape)
    jump = np.linalg.norm(np.diff(points, axis=0), axis=2).max(axis=0)
    sd = np.std(moved, axis=0)
    matches = [None] * len(reference)
    for j in np.where(selected)[0]:
        k = int(index[j])
        rate = float(repeats[raw[j]] / (len(cam) - 1))
        matches[k] = {
            "track": int(raw[j]),
            "xyz": adjusted[j].tolist(),
            "sd": sd[j].tolist(),
            "repeatRate": rate,
            "maxStep": float(jump[j]),
            "distance": float(error[j]),
            "gap": float(gap[j]),
            "guarded": bool(jump[j] <= 0.005 and rate <= 0.01),
        }
    return {
        "tracks": cam.shape[1],
        "incomplete": int((~complete).sum()),
        "constant": int((complete & ~keep).sum()),
        "ambiguous": int((~selected).sum()),
        "centroidM": origin.tolist(),
        "measured": matches,
    }


def projected(dofs, reference, grid, idx, linear=False):
    """Same nearest-node rigid arms as the mode comparison, with root translation removed."""
    vertex = dofs[idx]
    arm = reference - grid[idx]
    rot = vertex[:, 3:]
    delta = np.cross(rot, arm) if linear else Rotation.from_rotvec(rot).apply(arm) - arm
    pos = reference + vertex[:, :3] + delta
    return pos - (pos - reference)[reference[:, 1] < 0.030].mean(axis=0)


def compare(source, other, idx, w, rule):
    a = source["measured"][idx]
    b = other["measured"][idx]
    if not a or not b or idx in w["roots"]:
        return None
    if rule != "all" and not (a["guarded"] and b["guarded"]):
        return None
    if rule == "near" and max(w["extensionsM"][idx], a["distance"], b["distance"]) > 0.015:
        return None
    real = np.subtract(a["xyz"], b["xyz"]) * 1000
    calc = np.subtract(source["coupled"][idx], other["coupled"][idx]) * 1000
    base = np.subtract(source["linear"][idx], other["linear"][idx]) * 1000
    return real, calc, base


def errors(rows):
    if not rows:
        raise ValueError("No paired markers")
    test, coupled, linear = np.array(rows).transpose(1, 0, 2)
    out = {"count": len(test)}
    for name, error in [("coupled", coupled - test), ("linear", linear - test)]:
        v = np.column_stack((error, np.linalg.norm(error, axis=1)))
        out[name] = {
            "rms": np.sqrt(np.mean(v * v, axis=0)).tolist(),
            "bias": np.mean(error, axis=0).tolist(),
            "mae": np.mean(abs(v), axis=0).tolist(),
            "max": np.max(abs(v), axis=0).tolist(),
        }
    return out


def export(w, folder):
    """CSV includes even the missing and anchoring positions."""
    output = StringIO()
    writer = csv.writer(output, lineterminator="\n")
    header = [
        "trial",
        "from",
        "gvt",
        "origin_track",
        "track",
        "root",
        "matched",
        "guarded",
        "near",
        "extension_mm",
        "pair_mm",
        "gap_mm",
        "jump_mm",
        "repeat_fraction",
        "std_z_mm",
    ]
    header.extend(
        f"{name}_{axis}_mm" for name in ("measured", "coupled", "linear") for axis in "xyz"
    )
    writer.writerow(header)
    groups = {k: [] for k in ("all", "guarded", "near")}
    for ident, v in w["cases"].items():
        base = ident.split("-")[0] + "-v20"
        if base == ident:
            continue
        other = w["cases"][base]
        for i, a in enumerate(v["measured"]):
            b = other["measured"][i]
            flags = []
            for name, group in groups.items():
                result = compare(v, other, i, w, name)
                flags.append(int(result is not None))
                if result is not None:
                    group.append(result)
                    if name == "all":
                        axes = np.ravel(result).tolist()
            writer.writerow(
                [
                    ident,
                    base,
                    i + 1,
                    b and b["track"] + 1,
                    a and a["track"] + 1,
                    int(i in w["roots"]),
                    *flags,
                    w["extensionsM"][i] * 1000,
                    a and a["distance"] * 1000,
                    a and a["gap"] * 1000,
                    a and a["maxStep"] * 1000,
                    a and a["repeatRate"],
                    a and a["sd"][2] * 1000,
                    *(axes if flags[0] else [None] * 9),
                ]
            )
    summary = {name: errors(items) for name, items in groups.items()}
    payload = output.getvalue().encode("ascii")
    w["scores"] = summary
    w["csvSHA256"] = hashlib.sha256(payload).hexdigest()
    folder.mkdir(exist_ok=True, parents=True)
    (folder / "optical.csv").write_bytes(payload)
    (folder / "optical.json.gz").write_bytes(gzip.compress(encode(w), mtime=0, compresslevel=9))
    return summary


def prepare(read, solutions, out):
    data = study.measurements()
    loc = np.asarray(data["modes"]["TE"]["xyzM"])
    wing = structure.deck("TE", 2.25)
    system = equilibrium.System(wing)
    grid = wing.solid.x
    distance, index = cKDTree(grid).query(loc)
    linear = files.FixedLoads(system)
    result = {
        "schema": "s10-optical/1",
        "source": SOURCE,
        "roots": np.flatnonzero(loc[:, 1] < 0.03).tolist(),
        "extensionsM": distance.tolist(),
        "cases": {},
    }
    with ZipFile(solutions) as z:
        for row in data["cases"]:
            ident = row["id"]
            raw = read(row["source"])
            if hashlib.sha256(raw).hexdigest() != row["sha256"]:
                raise ValueError("Unexpected MAT recording")
            f = loadmat(BytesIO(raw), simplify_cells=True, variable_names=["raw_data_organized"])
            cam = f["raw_data_organized"]["cam_data"]
            if len(cam) != row["frames"]:
                raise ValueError("Incomplete camera record")
            test = register(cam, loc, row["alphaDeg"])
            del f, cam, raw
            report = json.loads(z.read(ident + "/report.json"))
            if not (
                report["baseline"] and report["sparMm"] == 2.25 and report["configuration"] == "TE"
            ):
                raise ValueError("Expected the reference gauge")
            with np.load(BytesIO(z.read(ident + "/equilibrium.npz")), allow_pickle=False) as record:
                u = record["u"]
                if not np.array_equal(system.links.expand(record["q"])[0], u):
                    raise ValueError("Rigid constraints mismatch")
                # Digest of the same four blocks as the public wind field.
                blob = b"".join(
                    a.astype("<f4").tobytes()
                    for a in [
                        u[:, :3],
                        record["mesh"],
                        record["cp"],
                        record["axialMicro"],
                        record["misesMPa"],
                    ]
                )
                field_hash = hashlib.sha256(blob).hexdigest()
            u1, _ = linear.displacements(row)
            test.update(
                field=field_hash,
                raw=row["sha256"],
                coupled=projected(u, loc, grid, index).tolist(),
                linear=projected(u1, loc, grid, index, linear=True).tolist(),
            )
            result["cases"][ident] = test
    return export(result, out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Original raw_data.zip")
    parser.add_argument("equilibria", type=Path, help="s10-t225.zip from the benchmark")
    parser.add_argument("--out", type=Path, default=ROOT / "examples/s10")
    args = parser.parse_args()
    with args.archive.open("rb") as raw:
        if hashlib.file_digest(raw, lambda: hashlib.md5(usedforsecurity=False)).hexdigest() != RAW:
            parser.error("Unexpected raw_data.zip")
    with ZipFile(args.archive) as files:
        report = prepare(files.read, args.equilibria, args.out)
        print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
