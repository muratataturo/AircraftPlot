"""Slice four S10 instrument families around eleven annotated pressure ramps.

Original optical and strain rates are retained. The inertial units have
their own nonuniform sampling clocks. Interpolate on those timestamps at
650 Hz for the web, retaining original times and values in the NPZ release.
"""

import argparse
import hashlib
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from scipy.signal import detrend

from . import s10_recordings as obs
from .extract_s10 import RAW, SOURCE
from .package_s10 import ROOT, encode, field, write

RATES = {"camera": 240, "gyro": 650, "strain": 1000, "accel": 650}


def window_power(x, rate):
    """One-sided relative comparison of detrended Hann-windowed signals.

    Sum squared peak amplitudes, without averaging across units or families.
    Padding defines the display grid. It does not improve spectral resolution.
    """
    n = len(x)
    nfft = 1 << (n - 1).bit_length()
    taper = np.hanning(n)
    spectrum = np.fft.rfft(detrend(x.astype(float), axis=0) * taper[:, None], nfft, axis=0)
    power = np.sum(abs(spectrum * (2.0 / taper.sum())) ** 2, axis=1)
    frequencies = np.fft.rfftfreq(nfft, d=1 / rate)
    keep = (frequencies >= 4) & (frequencies <= 60)
    return frequencies[keep], power[keep]


def verify_powers(samples, rate, ticks):
    """Independent reference for every displayed time and frequency bin."""
    hop = rate // 10
    n = ticks * hop
    spectra = []
    for i in range(0, len(samples) - n + 1, hop):
        hz, y = window_power(samples[i : i + n], rate)
        spectra.append(y)
    values = np.array(spectra)
    if not np.isfinite(values).all() or np.min(values) < 0 or np.max(values) <= 0:
        raise ValueError("Invalid frequency content")
    i, j = np.unravel_index(np.argmax(values), values.shape)
    return {
        "frames": len(spectra),
        "bins": len(hz),
        "index": int(i),
        "peakHz": float(hz[j]),
        "maxPower": float(values[i, j]),
        "sumPower": float(values.sum()),
        "powerTimeMoment": float(np.arange(1, len(spectra) + 1) @ values.sum(axis=1)),
        "powerHzMoment": float(values.sum(axis=0) @ hz),
    }


def fixed_grid(row, name, tick0, ticks):
    rate = RATES[name]
    time = row[f"time_{rate}hz"]
    start = tick0 * (rate // 10)
    ids = np.arange(start, start + ticks * (rate // 10))
    if start < 1 or ids[-1] >= len(time) or np.max(abs(time[ids] - ids / rate)) > 1.0e-7:
        raise ValueError("Check regular sample times")
    source = row["cam_data"] if name == "camera" else row["strains_all"]
    selected = source[ids]
    if name == "camera":
        signals = selected[:, :, 2]
        flagged = np.all(selected == source[ids - 1], axis=-1)
    else:
        signals = selected
        flagged = ~np.isfinite(signals)
    if signals.shape[1] != (32 if name == "camera" else 30):
        raise ValueError("Unexpected channel count")
    flags = flagged.reshape(ticks, rate // 10, -1).sum(axis=1)
    raw = {"time_s": time[ids], "values": selected}
    return signals, flags, raw, None


def inertial(row, name, tick0, ticks):
    """Use both devices, preserving their time bases and saturation checks."""
    rate = RATES[name]
    grid = tick0 / 10 + np.arange(ticks * (rate // 10)) / rate
    stem, axes, threshold = ("gyro", 2, 99.9999) if name == "gyro" else ("accelomer", 3, 7.99999)
    counts, arrays, raw, gaps = [], [], {}, []
    for unit in (1, 2):
        dataset = row[f"{stem}_{unit}_data"]
        t = dataset[:, -1]
        if dataset.shape[1] != axes + 1 or not np.isfinite(t).all() or np.any(np.diff(t) <= 0):
            raise ValueError("Unexpected inertial time base")
        a, b = np.searchsorted(t, [tick0 / 10, (tick0 + ticks) / 10])
        if a < 1 or b >= len(t):
            raise ValueError("Incomplete inertial record")
        near = dataset[a - 1 : b + 1]
        gaps.append(float(np.max(np.diff(near[:, -1]))))
        if gaps[-1] > 0.005 or not np.isfinite(near).all():
            raise ValueError("Inertial record discontinuity")
        raw[f"device{unit}"] = near
        arrays.extend(np.interp(grid, near[:, -1], v) for v in near[:, :-1].T)
        # Inspect the original signal before any interpolation. An extreme
        # value is a caution, not proof of clipping or a sensor calibration.
        edge = abs(dataset[a:b, :-1]) >= threshold
        step = np.searchsorted(t[a:b], np.arange(tick0, tick0 + ticks + 1) / 10)
        counts.append(
            np.diff(np.vstack([np.zeros(axes, int), np.cumsum(edge, axis=0)])[step], axis=0)
        )
    return np.column_stack(arrays), np.hstack(counts), raw, max(gaps)


def channel_set(x):
    if np.isinf(x).any():
        raise ValueError("Infinite measurement")
    usable = np.isfinite(x).all(axis=0)
    active = usable & (np.ptp(np.nan_to_num(x), axis=0) > 0)
    if not np.any(active):
        raise ValueError("No complete moving channels")
    return np.flatnonzero(active), np.flatnonzero(~usable), np.flatnonzero(usable & ~active)


def slice_run(report, row, bundle, release):
    run = report["run"]
    bounds = np.asarray(report["timesS"])
    tick0 = int(np.floor(bounds[:, 0].min() * 10)) - 30
    ticks = int(np.ceil(bounds[:, 1].max() * 10)) + 20 - tick0
    assert 50 <= ticks <= 240
    i, j = tick0 * 100, (tick0 + ticks) * 100
    q = row["DynP_1000hz"][i:j] * 98100.0
    if len(q) != ticks * 100 or not np.isfinite(q).all():
        raise ValueError("Incomplete pressure data")
    raw = {"time_s": row["time_1000hz"][i:j], "pressure_Pa": q}
    groups = {}
    for name, rate in RATES.items():
        get = fixed_grid if name in ("camera", "strain") else inertial
        signals, flags, original, gap = get(row, name, tick0, ticks)
        ids, missing, flat = channel_set(signals)
        raw.update({name + "_" + key: value for key, value in original.items()})
        x = signals[:, ids].astype("<f4")
        groups[name] = {
            "rate": rate,
            "count": signals.shape[1],
            "ids": ids.tolist(),
            "missing": missing.tolist(),
            "constant": flat.tolist(),
            "maxGapS": gap,
            "events": [
                [int(t), int(k), int(flags[t, k])] for t, k in zip(*np.nonzero(flags), strict=True)
            ],
            "reference": {str(n): verify_powers(x, rate, n) for n in (5, 10, 20)},
            "field": field(bundle, f"{name}-{run}.bin", x),
        }
    buffer = BytesIO()
    np.savez(buffer, **raw)
    write(release, f"run-{run}.npz", buffer.getvalue())
    return {
        "run": run,
        "tick0": tick0,
        "ticks": ticks,
        "qPa": q.reshape(ticks, -1).mean(axis=1).tolist(),
        "groups": groups,
        "original": report["sha256"],
        "timesS": report["timesS"],
    }


def package(folder, read, out):
    out.mkdir(parents=True, exist_ok=True)
    dest = out / "sensors.zip"
    with ZipFile(dest, "x") as bundle, ZipFile(out / "s10-instruments.zip", "x") as release:
        runs = []
        for item in obs.annotations(folder / "Run_Numbers.xlsx"):
            report, row = obs.read_trial(item, read(item["path"]))
            runs.append(slice_run(report, row, bundle, release))
            print("instruments", report["run"], runs[-1]["ticks"], flush=True)
            del row
        for z in (bundle, release):
            write(
                z,
                "sensors.json",
                encode({"schema": "s10-sensors/1", "source": SOURCE, "runs": runs}),
            )
            write(z, "MOTION.txt", (ROOT / "examples/s10/MOTION.txt").read_bytes())


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("folder", type=Path, help="Original Zenodo files")
    cli.add_argument("output", type=Path, help="New output directory")
    args = cli.parse_args()
    if args.output.exists():
        cli.error("Choose a new output directory")
    raw = args.folder / "raw_data.zip"
    with raw.open("rb") as f:
        if hashlib.file_digest(f, lambda: hashlib.md5(usedforsecurity=False)).hexdigest() != RAW:
            cli.error("Unexpected raw_data.zip")
    with ZipFile(raw) as z:
        package(args.folder, z.read, args.output)


if __name__ == "__main__":
    main()
