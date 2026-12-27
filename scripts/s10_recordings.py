"""Extract flutter annotations and the 240 Hz motion record for the S10 wing.

Rebuild using original files from doi:10.5281/zenodo.19114860 (CC BY 4.0).
All processing uses data only. Neither MATLAB nor Excel functions are run.
"""

import argparse
import csv
import hashlib
import json
import re
import xml.etree.ElementTree as ET
from io import BytesIO, StringIO
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from scipy.io import loadmat
from scipy.optimize import linear_sum_assignment
from scipy.spatial.distance import cdist
from scipy.spatial.transform import Rotation

from . import extract_s10 as source

BOOK = "cbda4ca2453f6cdfa2d40abe7ca1dc9ff3b9be3e79fe9262e289dc1cfb33b633"
CLIP = "Small_amplitude_LCO_wingtip_AoA_and_displacement_data___wingrootAoA10_LEconfig.mat"
CAMERA_RATE = 240


def digest(data):
    return hashlib.sha256(data).hexdigest()


def annotations(path):
    """Numbers and times come from rows 45..55, file name determines layout."""
    if digest(path.read_bytes()) != BOOK:
        raise ValueError("Expected the published Run_Numbers.xlsx")
    with ZipFile(path) as book:
        ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
        shared = ["".join(n.itertext()) for n in ET.fromstring(book.read("xl/sharedStrings.xml"))]
        sheet = ET.fromstring(book.read("xl/worksheets/sheet1.xml"))
    trials = []
    for row in sheet.iter(ns + "row"):
        r = int(row.get("r"))
        if not 45 <= r <= 55:
            continue
        fields = {}
        for c in row:
            value = c.findtext(ns + "v")
            if value:
                fields[c.get("r")[0]] = shared[int(value)] if c.get("t") == "s" else value
        name = fields["B"]
        info = re.search(r"ID_(\d+)_rAoA_(\d+)_(?:try2_)?vel_20p_TipWeight_FPS_(TE|LE)_II", name)
        if info is None or fields["C"] != "FLUTTER":
            raise ValueError("Unexpected test table")
        run, angle, key = info.groups()
        if int(fields["D"]) != int(angle) or key not in fields["N"]:
            raise ValueError("Unrecognized configuration")
        if fields["F"] != key and run != "4024":
            raise ValueError("Unrecognized disagreement in column F")
        times = [[float(fields[a]), float(fields[b])] for a, b in ("GH", "IJ", "KL")]
        if any(a <= 0 or a >= b for a, b in times):
            raise ValueError("Invalid flutter interval")
        trials.append(
            {
                "run": int(run),
                "angle": int(angle),
                "side": key,
                "columnF": fields["F"],
                "path": "raw_data/" + name + ".mat",
                "timesS": times,
            }
        )
    if [a["run"] for a in trials] != [*range(4020, 4025), *range(4030, 4036)]:
        raise ValueError("Missing annotated trial")
    return trials


def motion(archive):
    if digest(archive.read_bytes()) != source.ANALYZED:
        raise ValueError("Unexpected data archive")
    with ZipFile(archive) as z:
        b = z.read("Analyzed_data/" + CLIP)
        d = loadmat(BytesIO(b), simplify_cells=True)
    # Read the string labels associated with the MATLAB opaque objects.
    labels = re.findall(
        r"[ -~]{2,}", d["__function_workspace__"].tobytes().decode("utf-16-le", errors="ignore")
    )
    if labels != ["LE", "10_deg", "240Hz"]:
        raise ValueError("Unexpected LCO metadata")
    xyz = d["cam_data_LCO"]
    arrays = [d[k] for k in ("airspeed", "wingtip_AoA_with_induced", "wingtip_AoA_without_induced")]
    if xyz.shape != (2972, 32, 3) or any(x.shape != (2972,) for x in arrays):
        raise ValueError("Incomplete small-amplitude recording")
    if not all(np.isfinite(x).all() for x in (xyz, *arrays)):
        raise ValueError("Missing LCO samples")
    return digest(b), xyz, *arrays


def camera_map(mean, reference, angle):
    """Infer a permutation. The optical coordinates are in different frames.

    Undo the nominal incidence, align the three root centroids, and use
    projected x and radial y for one-to-one assignment. Neither response
    amplitudes nor predicted displacements are used in the assignment.
    """
    anchor = mean[:, 1] < 0.075
    fixed = reference[:, 1] < 0.030
    if anchor.sum() != 3 or fixed.sum() != 3:
        raise ValueError("Unexpected root region")
    rotation = Rotation.from_euler("y", -angle, degrees=True)
    origin = mean[anchor].mean(axis=0)
    adjusted = rotation.apply(mean - origin) + reference[fixed].mean(axis=0)
    baseline = np.column_stack((adjusted[:, 0], np.hypot(adjusted[:, 1], adjusted[:, 2])))
    target = np.column_stack([reference[:, 0], np.hypot(reference[:, 1], reference[:, 2])])
    cost = cdist(baseline, target)
    rows, cols = linear_sum_assignment(cost)
    err = cost[rows, cols]
    gap = np.partition(cost, 1, axis=1)[:, 1] - err
    if not (np.all(rows == np.arange(32)) and np.max(err) < 0.015 and np.min(gap) > 0.005):
        raise ValueError("Ambiguous marker pairs")
    return cols, adjusted, err, gap


def transform(x):
    """One-sided complex peak-amplitude spectrum from a full-record Hann window."""
    weights = np.hanning(len(x))
    taper = weights.reshape((-1,) + (1,) * (x.ndim - 1))
    return np.fft.rfft((x - x.mean(axis=0)) * taper, axis=0) * (2.0 / weights.sum())


def mac(model, real):
    """Complex modal assurance. Arbitrary complex scales cancel."""
    a = np.asarray(model)
    b = np.asarray(real)
    return abs(a.conj() @ b) ** 2 / (np.sum(abs(a) ** 2, axis=-1) * np.sum(abs(b) ** 2))


def analyze_clip(clip, reference):
    provenance, xyz, vel, angles, geometric = clip
    centers = xyz.mean(axis=0)
    index, points, dist, gap = camera_map(centers, np.asarray(reference["xyzM"]), 10.0)
    repeats = np.all(np.diff(xyz, axis=0) == 0.0, axis=2).sum(axis=0)
    valid = repeats < len(xyz) - 1
    whole = repeats == 0
    dz = (
        Rotation.from_euler("y", -10.0, degrees=True)
        .apply((xyz - centers).reshape(-1, 3))
        .reshape(xyz.shape)[..., 2]
    )
    f = np.fft.rfftfreq(len(angles), 1 / CAMERA_RATE)
    alpha = transform(angles)
    k = int(np.argmax(abs(alpha[1:])) + 1)
    wave = transform(dz)[k] * np.exp(-1j * np.angle(alpha[k]))
    scale = np.max(abs(wave))
    if scale < 1e-4 or valid.sum() != 31:
        raise ValueError("Check optical signal")
    shapes = np.asarray(reference["z"])[:, index]
    return {
        "sha256": provenance,
        "frameCount": len(angles),
        "rateHz": CAMERA_RATE,
        "meanSpeedMps": float(vel.mean()),
        "meanDeg": float(angles.mean()),
        "extentDeg": [float(angles.min()), float(angles.max())],
        "meanGeometricDeg": float(geometric.mean()),
        "rmsDeg": float(angles.std()),
        "peakHz": float(f[k]),
        "binHz": float(f[1]),
        "peakBin": k,
        "repeatedEdges": repeats.tolist(),
        "meanXYZM": centers.tolist(),
        "referenceXYZM": points.tolist(),
        "markerIndex": index.tolist(),
        "distanceM": dist.tolist(),
        "marginM": gap.tolist(),
        "amplitudeMm": (abs(wave) * 1000).tolist(),
        "phaseDeg": np.angle(wave, deg=True).tolist(),
        "zRealMm": (wave.real * 1000).tolist(),
        "zImagMm": (wave.imag * 1000).tolist(),
        "gvtMac": mac(shapes[:, valid], wave[valid]).tolist(),
        "gvtCleanMac": mac(shapes[:, whole], wave[whole]).tolist(),
        "spectrumDeg": abs(alpha[f <= 60.0]).round(9).tolist(),
    }


def local_peak(signal, rate):
    """Largest band-limited peak of a windowed signal. Keep native resolution."""
    from scipy.signal import detrend

    signal = np.asarray(signal)
    samples = len(signal)
    valid = np.isfinite(signal).all(axis=0)
    if samples < rate / 2 or not valid.any():
        return None
    a = detrend(signal[:, valid], axis=0, type="linear")
    f = np.fft.rfftfreq(samples, d=1 / rate)
    power = (abs(transform(a)) ** 2).sum(axis=1)
    band = (f >= 4.0) & (f <= 60.0)
    if not power[band].max() > 0:
        return None
    k = int(np.argmax(power * band))
    return {"peakHz": float(f[k]), "binHz": float(f[1]), "channels": int(valid.sum()), "n": samples}


def read_trial(item, raw):
    """Collect three independent annotations, with no tuning to a solver."""
    row = loadmat(BytesIO(raw), simplify_cells=True, variable_names=["raw_data_organized"])[
        "raw_data_organized"
    ]
    side = item["side"]
    if row["tip_weight_mass"] != "FPS_" + side + "_II":
        raise ValueError("The recorded mass does not match the deck")
    time = row["time_1000hz"]
    pressure = row["tunnel_data1000hz"][:, 10] * 98100.0
    speed = row["vel_1000hz"]
    angle = row["AOA_1000hz"]
    if not (
        np.array_equal(pressure, row["DynP_1000hz"] * 98100) and np.allclose(np.diff(time), 0.001)
    ):
        raise ValueError("Check tunnel timebase or pressure")
    starts = np.array([v[0] for v in item["timesS"]])
    at = float(np.median(starts))
    means = []
    for s in [*starts, at]:
        mask = abs(time - s) < 0.1000001
        if mask.sum() != 201:
            raise ValueError("Cannot bracket recorded onset")
        a, v, q = [float(x[mask].mean()) for x in (angle, speed, pressure)]
        if not (abs(a - item["angle"]) < 0.5 and v > 15 and q > 0):
            raise ValueError("Invalid onset reference")
        means.append(
            {"alphaDeg": a, "speedMps": v, "qPa": q, "qStdPa": float(np.std(pressure[mask]))}
        )
    out = dict(**item, sha256=digest(raw), referenceS=at, bySensor=means[:3], **means[-1])
    ta, tb = item["timesS"][2]
    mask = (time >= ta - 1e-7) & (time < tb - 1e-7)
    strain = row["strains_all"]
    out["strain"] = local_peak(strain[mask], 1000)
    cam = row["cam_data"]
    tcam = row["time_240hz"]
    tc, td = item["timesS"][0]
    mask = (tcam >= tc - 1e-7) & (tcam < td - 1e-7)
    out["camera"] = local_peak(cam[mask, :, 2], 240)
    return out, row


RUN_4307 = (
    "raw_data/S10_raw_data_Type_Flutter_ID_4307_rAoA_10_vel_0_TipWeight_FPS_TE_14mm_ver_1.mat"
)


def synchronize(clip, row):
    """Identify frame alignment by *all* pressure and camera samples.

    The published derived airspeed uses a different pressure convention from
    the raw velocity channel. Identify the constant factor in q = rho V²/2
    without assuming a temperature or fluid density from a separate test.
    """
    _, xyz, v, _, _ = clip
    n = len(v)
    t = row["time_240hz"]
    pressure = row["tunnel_data240hz"][:, 10] * 98100.0
    if len(t) < n or len(pressure) != len(t):
        raise ValueError("Incomplete tunnel clock")
    candidates = np.where(
        np.abs(pressure[n - 1 :] - pressure[: len(t) - n + 1] * (v[-1] / v[0]) ** 2) < 1e-8
    )[0]
    matched = [int(i) for i in candidates if np.ptp(2 * pressure[i : i + n] / v**2) < 1e-11]
    if len(matched) != 1:
        raise ValueError("No unique synchronized interval")
    i = matched[0]
    q = pressure[i : i + n]
    a = row["AOA_240hz"][i : i + n]
    velocity = row["vel_240hz"][i : i + n]
    cam = row["cam_data"][i : i + n]
    if not (
        cam.shape == xyz.shape
        and np.isfinite(cam).all()
        and np.max(abs(np.diff(t[i : i + n]) - 1 / 240)) < 1e-7
    ):
        raise ValueError("Incompatible camera data")

    def center(x):
        return (x - x.mean(axis=0)).transpose(1, 0, 2).reshape(32, -1)

    # One bijection of tracks and a constant offset per track. No scaling,
    # rotation, or time warping is permitted to establish the raw match.
    first, perm = linear_sum_assignment(cdist(center(xyz), center(cam)))
    delta = cam[:, perm] - xyz
    offset = delta.mean(axis=0)
    err = float(np.max(abs(delta - offset)))
    if err > 1e-10 or not np.array_equal(first, np.arange(32)):
        raise ValueError("Different point histories")
    return {
        "frame0": i,
        "time0S": float(t[i]),
        "time1S": float(t[i + n - 1]),
        "qPa": float(q.mean()),
        "qStdPa": float(q.std()),
        "alphaDeg": float(a.mean()),
        "speedMps": float(v.mean()),
        "rawSpeedMps": float(np.mean(velocity)),
        "conversionDensity": float(np.mean(2 * q / v**2)),
        "rawIndex": perm.tolist(),
        "offsetM": offset.tolist(),
        "maxCameraDifferenceM": err,
    }


def identified(clip, payload):
    row = loadmat(BytesIO(payload), simplify_cells=True, variable_names=["raw_data_organized"])[
        "raw_data_organized"
    ]
    sync = synchronize(clip, row)
    sync.update(
        run=4307,
        path=RUN_4307,
        sha256=digest(payload),
        rawLabel=row["tip_weight_mass"],
        spreadsheet="*LE",
    )
    return sync


def observations(folder, read):
    """Use exact archive member names. The caller supplies the original MAT bytes."""
    path = folder / "Analyzed_data.zip"
    clip = motion(path)
    reference, _static, onset = source.observations(path)
    records = []
    for item in annotations(folder / "Run_Numbers.xlsx"):
        report, row = read_trial(item, read(item["path"]))
        records.append(report)
        del row
        print("flutter record", item["run"], round(report["qPa"], 2), flush=True)
    for config in ["LE", "TE"]:
        series = [x for x in records if x["side"] == config]
        for r, (ratio, relative) in zip(series, onset[config], strict=True):
            r["publishedBend"] = ratio
            r["publishedRelativeQ"] = relative
            r["annotatedRelativeQ"] = r["qPa"] / series[0]["qPa"]
    detail = analyze_clip(clip, reference["LE"])
    detail["synchronized"] = identified(clip, read(RUN_4307))
    return {
        "schema": "s10-recordings/1",
        "source": source.SOURCE,
        "paper": source.PAPER,
        "license": "https://creativecommons.org/licenses/by/4.0/",
        "book": BOOK,
        "analyzed": source.ANALYZED,
        "flutter": records,
        "clip": detail,
    }, clip


def archive_data(clip):
    _, xyz, velocity, angle, geometric = clip
    return np.column_stack((velocity, angle, geometric, xyz.reshape(len(angle), -1)))


def export(out, data, clip):
    out.mkdir(parents=True, exist_ok=True)
    x = archive_data(clip)
    raw = x.astype("<f4").tobytes()
    data["clip"]["field"] = {"bytes": len(raw), "sha256": digest(raw), "file": "motion.bin"}
    (out / "motion.bin").write_bytes(raw)
    head = ["frame", "time_s", "velocity_mps", "tip_deg_with_induced", "tip_deg_without_induced"]
    head.extend(f"M{j + 1:02}_{axis}_m" for j in range(32) for axis in "xyz")
    table = StringIO()
    w = csv.writer(table, lineterminator="\n")
    w.writerow(head)
    for i, r in enumerate(x):
        w.writerow([i, i / CAMERA_RATE, *r.tolist()])
    payload = table.getvalue().encode("ascii")
    (out / "motion.csv").write_bytes(payload)
    data["clip"]["csvSHA256"] = digest(payload)
    (out / "records.json").write_text(
        json.dumps(data, allow_nan=False, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="Original Zenodo files")
    parser.add_argument("output", type=Path, help="New output directory")
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Choose a new output folder")
    raw = args.folder / "raw_data.zip"
    with raw.open("rb") as f:
        if (
            hashlib.file_digest(f, lambda: hashlib.md5(usedforsecurity=False)).hexdigest()
            != source.RAW
        ):
            parser.error("Unexpected raw_data.zip")
    with ZipFile(raw) as z:
        data, clip = observations(args.folder, z.read)
    export(args.output, data, clip)


if __name__ == "__main__":
    main()
