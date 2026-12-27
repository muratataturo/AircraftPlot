"""Rebuild the S10 experimental summary from Revivo & Raveh (2026).

Input files from doi:10.5281/zenodo.19114860, CC BY 4.0. The MATLAB
figures are read as numerical data. No MATLAB code is executed.
"""

import argparse
import hashlib
import json
import re
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from scipy.io import loadmat

SOURCE = "https://doi.org/10.5281/zenodo.19114860"
PAPER = "https://doi.org/10.2514/1.J066240"
ANALYZED = "30ce89ac7e36a88c45e44bfa53e1cb9f79bbaf9a303d02c6d205a244f1b4da96"
RAW = "c2d39795f1edb7ccf8de9442d348a7de"
ANGLES = [0, 1, 3, 5, 7, 10]
TRIAL = re.compile(
    r"_type_static_id_(\d+)_raoa_(\d+)_vel_(\d+)_tipweight_fps_te_ii_ver_[12]\.mat$", re.IGNORECASE
)


def children(node):
    if isinstance(node, list):
        for c in node:
            yield from children(c)
    elif isinstance(node, dict):
        if node.get("type") == "graph2d.lineseries":
            yield node["properties"]
        yield from children(node.get("children"))


def observations(archive):
    if hashlib.sha256(archive.read_bytes()).hexdigest() != ANALYZED:
        raise ValueError("Check Analyzed_data.zip against the March 2026 version")
    with ZipFile(archive) as data:

        def series(name, marker):
            payload = BytesIO(data.read("Analyzed_data/" + name + ".fig"))
            obj = loadmat(payload, simplify_cells=True, variable_names=["hgS_070000"])["hgS_070000"]
            return [p for p in children(obj) if p.get("Marker") == marker]

        tip = series("Normalized_wingtip_deflection", "square")
        aoa = series("Wingtip_AoA", "square")
        freq = series("aeroelastic_freqs", "+")
        flutter = series("Normalized_flutter_onset_vs_normalized_wingtip_deflection", "square")
        modes = {}
        for key in ("LE", "TE"):
            name = "modes_" + key
            m = loadmat(BytesIO(data.read("Analyzed_data/" + name + ".mat")), simplify_cells=True)[
                name
            ]
            modes[key] = {
                "xyzM": m["marker_position_in_undeformed_wing_xyz"].T.round(10).tolist(),
                "z": np.asarray(np.vstack(m["natural_modes_Z"]), float).round(11).tolist(),
                "hz": np.asarray(m["natural_freq"], float).round(8).tolist(),
            }
    points = {}
    for i, (t, a) in enumerate(zip(tip, aoa, strict=True)):
        angle = ANGLES[i]
        expected = str(angle) + r"^\circ"
        if expected not in a["DisplayName"]:
            raise ValueError("Unexpected test sequence")
        q = t["XData"]
        fs = freq[3 * i : 3 * i + 3]
        if not all(np.allclose(q, g["XData"][1:], rtol=0, atol=1e-6) for g in [a, *fs]):
            raise ValueError("Mismatched figure coordinates")
        for j, pressure in enumerate(q):
            points[angle, 20 + 10 * j] = {
                "qPa": round(float(pressure), 9),
                "tipRatio": round(float(t["YData"][j]), 9),
                "tipDeg": round(float(a["YData"][1 + j]), 8),
                "frequenciesHz": [
                    round(float(v), 6) if np.isfinite(v) else None
                    for v in (f["YData"][j + 1] for f in fs)
                ],
            }
    onset = {
        p["DisplayName"][:2]: np.column_stack((p["XData"], p["YData"])).round(9).tolist()
        for p in flutter
    }
    if set(onset) != {"LE", "TE"} or len(points) != 35:
        raise ValueError("Incomplete figures")
    return modes, points, onset


def strain_spectrum(data):
    """Welch PSD of the mean of TE channels 3..8. Not a mode identifier."""
    from scipy.signal import welch

    y = data[:, 2:8].mean(axis=1)
    if not np.isfinite(y).all():
        raise ValueError("Incomplete spectrum input")
    f, p = welch(
        y, fs=1000.0, window="hann", nperseg=8000, noverlap=4000, nfft=8000, detrend="constant"
    )
    band = (f >= 2.0) & (f <= 45.0)
    psd = p[band]
    if not (np.min(psd) > 0 and np.max(psd) > 0):
        raise ValueError("Empty spectrum")
    return (10.0 * np.log10(psd / np.max(psd))).round(3).tolist()


def compile_data(archive, raw):
    modes, points, onset = observations(archive)
    cases = []
    spectra = {}
    stations = None
    for name, get in raw:
        match = TRIAL.search(name)
        if match is None:
            continue
        run, root, speed = map(int, match.groups())
        payload = get()
        row = loadmat(BytesIO(payload), simplify_cells=True, variable_names=["raw_data_organized"])[
            "raw_data_organized"
        ]
        obs = points.pop((root, speed))
        p = row["tunnel_data1000hz"][:, 10] * 98100
        if not np.array_equal(p, row["DynP_1000hz"] * 98100) or abs(np.mean(p) - obs["qPa"]) > 1e-6:
            raise ValueError("Pressure mismatch")
        angles = row["AOA_1000hz"]
        if abs(np.mean(angles) - root) > 0.1 or row["tip_weight_mass"] != "FPS_TE_II":
            raise ValueError("Unrecognized configuration")
        y = np.concatenate([row["strain_sensor_y_location_" + side] for side in ("LE", "TE")])
        if stations is not None and not np.array_equal(y, stations):
            raise ValueError("Sensor motion")
        stations = y
        strain = np.asarray(row["strains_all"], float)
        if strain.shape != (len(p), 30) or not np.allclose(
            strain, np.hstack((row["strains_LE"], row["strains_TE"])), equal_nan=True
        ):
            raise ValueError("Strain records out of order")
        samples = np.isfinite(strain).sum(axis=0)
        spectra[f"a{root}-v{speed}"] = strain_spectrum(row["strains_TE"])
        camera = np.isfinite(row["cam_data"]).all(axis=2)
        cases.append(
            {
                "id": f"a{root}-v{speed}",
                "run": run,
                "nominalDeg": root,
                "nominalMps": speed,
                "source": name,
                "sha256": hashlib.sha256(payload).hexdigest(),
                "alphaDeg": round(float(np.mean(angles)), 9),
                "speedMps": round(float(np.mean(row["vel_1000hz"])), 7),
                "qStdPa": round(float(np.std(p)), 7),
                "samples": len(p),
                "frames": len(camera),
                "cameraTracks": int(camera.any(axis=0).sum()),
                "completeTracks": int(camera.all(axis=0).sum()),
                "strainMean": [
                    round(float(np.nanmean(v)), 5) if n else None
                    for v, n in zip(strain.T, samples, strict=True)
                ],
                "strainStd": [
                    round(float(np.nanstd(v)), 5) if n else None
                    for v, n in zip(strain.T, samples, strict=True)
                ],
                "strainSamples": samples.tolist(),
                **obs,
            }
        )
    if points or len(cases) != 35:
        raise ValueError("Missing static runs")
    return {
        "source": SOURCE,
        "paper": PAPER,
        "credit": "Bar Revivo & Daniella Raveh (Technion), Experimental Data for the 10 Degree Swept Pazy Wing (S10), 2026.",
        "license": "https://creativecommons.org/licenses/by/4.0/",
        "changes": "Rounded figure coordinates and GVT arrays. Full-record statistics, valid counts, Welch spectra and SI pressure conversion for 35 static runs.",
        "analyzedSHA256": ANALYZED,
        "publishedRawMD5": RAW,
        "modes": modes,
        "normalizedFlutter": onset,
        "spectrum": {
            "firstHz": 2.0,
            "stepHz": 0.125,
            "lastHz": 45.0,
            "relativeDB": dict(sorted(spectra.items())),
        },
        "sensorYM": stations.round(10).tolist(),
        "cases": sorted(cases, key=lambda r: (r["nominalDeg"], r["nominalMps"])),
    }


def write(path, result):
    path.write_text(
        json.dumps(result, allow_nan=False, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path, help="Folder with raw_data.zip and Analyzed_data.zip")
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    raw = args.source / "raw_data.zip"
    with raw.open("rb") as f:
        # Zenodo supplies MD5 as an archive integrity check.
        if hashlib.file_digest(f, lambda: hashlib.md5(usedforsecurity=False)).hexdigest() != RAW:
            cli.error("Check the original raw_data.zip")
    with ZipFile(raw) as z:
        sources = ((name, lambda name=name: z.read(name)) for name in z.namelist())
        result = compile_data(args.source / "Analyzed_data.zip", sources)
    write(args.output, result)


if __name__ == "__main__":
    main()
