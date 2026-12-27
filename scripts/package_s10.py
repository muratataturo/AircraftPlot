"""Replay S10 equilibria, generate full-precision files and small web fields.

The web build uses only checked artifacts. It requires neither pyfe3d nor
SciPy. This offline stage uses the numerical extras from the S10 CLI.
"""

import argparse
import csv
import gzip
import json
from hashlib import sha256
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import numpy as np

from .benchmark_s10 import (
    GAUGES,
    MODES,
    ROOT,
    equilibrium,
    files,
    folder,
    modes,
    read,
    structure,
    study,
)

SPAR = structure.SPAR
NOTICE = (structure.DATA / "DATA.txt").read_bytes()


def encode(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode(
        "utf-8"
    )


def write(z, name, raw):
    info = ZipInfo(name)
    info.compress_type = ZIP_DEFLATED
    z.writestr(info, raw)


def copy_result(bundle, folder, prefix):
    for file in sorted(folder.iterdir()):
        write(bundle, prefix + "/" + file.name, file.read_bytes())


def field(z, name, *parts):
    """Flat little-endian arrays, with a digest for each request."""
    arrays = []
    for part in parts:
        a = np.asarray(part)
        packed = a.astype("<f4")
        if not np.isfinite(packed).all() or (a.dtype.kind in "iu" and np.any(a != packed)):
            raise ValueError("Field cannot be encoded exactly enough")
        arrays.append(packed.tobytes())
    payload = b"".join(arrays)
    write(z, name, payload)
    return {"file": name, "bytes": len(payload), "sha256": sha256(payload).hexdigest()}


def mesh(z, key):
    wing = structure.deck(key)
    d = wing.solid
    quads, triangles, bars = d.elements
    # Centred spar results are in order of increasing group, then element index.
    geometries = [g for g in (quads, triangles)]
    pid = np.concatenate([g.prop for g in geometries])
    eid = np.concatenate([g.eid for g in geometries])
    if np.count_nonzero(pid == SPAR) != 1733:
        raise ValueError("Unexpected spar topology")
    return field(z, f"nodes-{key}.bin", d.x, quads.nodes, triangles.nodes, bars.nodes, pid, eid)


def ground_data(root, staging):
    data = {}
    with (
        ZipFile(staging / "geometry.zip", "x") as small,
        ZipFile(staging / "s10-modes.zip", "x") as bundle,
    ):
        write(bundle, "DATA.txt", NOTICE)
        write(small, "DATA.txt", NOTICE)
        write(bundle, "observations.json", (structure.DATA / "measurements.json").read_bytes())
        write(
            bundle,
            "Nastran_FE_models_S10.zip",
            (structure.DATA / "Nastran_FE_models_S10.zip").read_bytes(),
        )
        for key in ("LE", "TE"):
            data[key] = {"geometry": mesh(small, key), "gauges": []}
            for mm in sorted(GAUGES):
                wing = structure.deck(key, mm)
                with np.load(root / "ground" / f"{key}-{mm:g}.npz", allow_pickle=False) as f:
                    info = json.loads(str(f["data"]))
                    v = f["modes"]
                if v.shape != (10, 6975, 6) or info["configuration"] != key or info["sparMm"] != mm:
                    raise ValueError("Incorrect ground configuration")
                match = modes.compare(wing, np.array(info["hz"]), v)
                np.testing.assert_allclose(match["mac"], info["mac"], atol=1e-9)
                check_modes(wing, info, v)
                tag = f"{key}-{mm:g}"
                with TemporaryDirectory() as tmp:
                    path = Path(tmp) / "ground"
                    files.ground_files(path, wing, info, v)
                    copy_result(bundle, path, tag)
                shapes = v[:3, :, :3] * np.array(info["markerScale"])[:, None, None]
                info["field"] = field(small, f"modes-{tag}.bin", shapes)
                data[key]["gauges"].append(info)
                print("checked", tag, flush=True)
    (staging / "ground.json").write_bytes(encode(data))


def check_modes(wing, info, v):
    """Replay Kφ=ω²Mφ independently of the cached modal metadata."""
    sys = equilibrium.System(wing)
    z = sys.links
    _, T, _, K, _ = z.evaluate(sys.model, np.zeros(z.reduced))
    m, stats = structure.masses(wing)
    if abs(stats["totalKg"] - info["mass"]["totalKg"]) > 1.0e-10:
        raise ValueError("Mass check failed")
    q = v[:, z.free].reshape(len(v), -1).T
    np.testing.assert_allclose(T @ q, v.reshape(len(v), -1).T, atol=1.0e-12)
    mv = T.T @ (m @ (T @ q))
    np.testing.assert_allclose(q.T @ mv, np.eye(len(v)), atol=1.0e-7)
    force = mv * (2 * np.pi * np.array(info["hz"])) ** 2
    error = np.linalg.norm(K @ q - force, axis=0) / np.linalg.norm(force, axis=0)
    if not max(error) < 3e-5:
        raise ValueError("Cached modal residual check failed")


def replay(system, row, meta, q, kind):
    fine = kind == "fine"
    mesh = 10 if fine else 4
    saved = meta[kind]
    state = system.solve(row["alphaDeg"], row["qPa"], chord=mesh, initial=q, limit=1)
    expected = state.summary
    for key in (
        "cl",
        "tipRatio",
        "tipDeg",
        "projectionDeg",
        "forceN",
        "rootN",
        "momentNm",
        "rootNm",
        "maxRotationRad",
    ):
        np.testing.assert_allclose(expected[key], saved[key], atol=1e-7, rtol=1.0e-6)
    steps = meta["history"][1 if fine else 0]
    if (
        len(steps) != saved["iterations"] + 1
        or steps[-1]["shiftNm"] != 0.0
        or steps[-1]["negatives"]
    ):
        raise ValueError("Incomplete or shifted path")
    state.history = steps
    state.summary = saved
    return state


def poles(data, row, mm):
    if data["id"] != row["id"] or data["sparMm"] != mm or len(data["structuralHz"]) != MODES:
        raise ValueError("Response mismatch")
    if data["eigenError"] > 1e-4 or data["massError"] > 0.001 or data["orthogonality"] > 1e-7:
        raise ValueError("Bad modal basis")
    expected = ["roots"]
    if mm == structure.BASE_MM:
        expected += ["longWake", "fewerModes"]
    for branch in expected:
        if len(data[branch]) != 3:
            raise ValueError("Incomplete mode list")
        for value in data[branch]:
            if value is None:
                continue
            if not (
                value["hz"] > 0
                and value["pkResidual"] < 1e-7
                and value["directResidual"] < 1e-5
                and abs(sum(value["modalParticipation"]) - 1) < 1.0e-7
            ):
                raise ValueError("Inconsistent branch")
    return {
        k: [None if r is None else [r["hz"], r["growthPerS"], r["directResidual"]] for r in data[k]]
        for k in expected
    }


def wind_data(root, staging, mm):
    wing = structure.deck("TE", mm)
    sys = equilibrium.System(wing)
    linear = files.FixedLoads(sys)
    obs = study.measurements()
    rows = []
    source = folder(root, mm)
    index = source.name
    with (
        ZipFile(staging / f"{index}.zip", "x") as small,
        ZipFile(staging / f"s10-{index}.zip", "x") as bundle,
    ):
        write(small, "DATA.txt", NOTICE)
        write(bundle, "DATA.txt", NOTICE)
        write(bundle, "observations.json", (structure.DATA / "measurements.json").read_bytes())
        for row in obs["cases"]:
            ident = row["id"]
            meta, c, q = read(source / (ident + ".npz"), row, mm)
            coarse = replay(sys, row, meta, c, "coarse")
            fine = replay(sys, row, meta, q, "fine")
            fixed = linear.solve(row)
            response = json.loads((source / (ident + ".json")).read_bytes())
            frequencies = poles(response, row, mm)
            with TemporaryDirectory() as tmp:
                path = Path(tmp) / "wind"
                files.wind_files(
                    path, wing, row, coarse, fine, meta["intermediate"], fixed, response
                )
                copy_result(bundle, path, ident)
            s = files.recover(wing, fine.u)
            result = fine.summary.copy()
            result.update(
                id=ident,
                sparMm=mm,
                linear=fixed["tipRatio"],
                rigidCl=fixed["cl"],
                coarseTip=coarse.flow.tip,
                coarseDeg=coarse.flow.alpha,
                coarseCl=coarse.flow.cl,
                iterationsCoarse=coarse.summary["iterations"],
                substeps=len(meta["intermediate"]),
                structuralHz=response["structuralHz"][:3],
                branches=frequencies,
                eigenError=response["eigenError"],
                massError=response["massError"],
                spar=files.extrema(s),
                field=field(
                    small,
                    f"{index}-{ident}.bin",
                    fine.u[:, :3],
                    fine.flow.mesh,
                    fine.flow.cp,
                    s.axial,
                    s.mises,
                ),
            )
            if mm == structure.BASE_MM:
                result.update(
                    strip=files.stations(s, obs["sensorYM"]),
                    residuals=[
                        round(float(np.log10(max(x["residual"], 1.0e-16))), 5) for x in fine.history
                    ],
                    shifts=sum(x["shiftNm"] > 0 for x in coarse.history + fine.history),
                )
            rows.append(result)
            print("checked", mm, ident, flush=True)
    (staging / f"{index}.json").write_bytes(encode(rows))


def residual_stats(deltas):
    v = np.array(deltas)
    if len(v) == 0:
        return None
    return {
        "n": len(v),
        "mae": float(np.mean(abs(v))),
        "rmse": float(np.sqrt(np.mean(v * v))),
        "max": float(max(abs(v))),
        "bias": float(np.mean(v)),
    }


def errors(obs, base):
    pairs = list(zip(obs, base, strict=True))

    def compare(a, b):
        return residual_stats([y[b] - x[a] for x, y in pairs])

    stats = {
        "tip": compare("tipRatio", "tipRatio"),
        "angle": compare("tipDeg", "tipDeg"),
        "linear": compare("tipRatio", "linear"),
        "grid": residual_stats([y["tipRatio"] - y["coarseTip"] for y in base]),
    }

    def mode(i, ref):
        deltas = []
        for x, y in pairs:
            actual = y["branches"]["roots"][i]
            other = x["frequenciesHz"][i] if ref == "wind" else y["branches"][ref][i]
            if actual is not None and other is not None:
                deltas.append(actual[0] - (other if ref == "wind" else other[0]))
        return residual_stats(deltas)

    for field in ("wind", "fewerModes", "longWake"):
        stats[field] = [mode(i, field) for i in range(3)]
    return stats


def summary_csv(data):
    stream = StringIO()
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(
        [
            "case",
            "test_run",
            "baseline",
            "spar_mm",
            "mass_kg",
            "alpha_deg",
            "speed_m_s",
            "q_Pa",
            "test_tip_ratio",
            "tip_ratio",
            "linear_ratio",
            "coarse_ratio",
            "test_tip_deg",
            "tip_deg",
            "projected_deg",
            "CL",
            "CL_rigid",
            "root_Mx_Nm",
            "root_My_Nm",
            "root_Mz_Nm",
            "peak_signed_microstrain",
            "peak_plane_stress_proxy_MPa",
            "test_1_Hz",
            "test_2_Hz",
            "test_3_Hz",
            "tangent_1_Hz",
            "tangent_2_Hz",
            "tangent_3_Hz",
            "pk_1_Hz",
            "pk_2_Hz",
            "pk_3_Hz",
            "growth_1_per_s",
            "growth_2_per_s",
            "growth_3_per_s",
            "force_error",
            "moment_error",
            "residual",
            "load_norm",
            "negative_pivots",
            "no_penetration",
            "coarse_iterations",
            "iterations",
        ]
    )
    for d in data["designs"]:
        measured = d["sparMm"] == structure.BASE_MM
        for x, y in zip(data["observations"]["cases"], d["wind"], strict=True):
            if x["id"] != y["id"]:
                raise ValueError("Unmatched trial")
            pk = y["branches"]["roots"]
            writer.writerow(
                [
                    y["id"],
                    x["run"],
                    int(measured),
                    d["sparMm"],
                    d["kg"],
                    x["alphaDeg"],
                    x["speedMps"],
                    x["qPa"],
                    x["tipRatio"] if measured else None,
                    y["tipRatio"],
                    y["linear"],
                    y["coarseTip"],
                    x["tipDeg"] if measured else None,
                    y["tipDeg"],
                    y["projectionDeg"],
                    y["cl"],
                    y["rigidCl"],
                    *y["rootNm"],
                    y["spar"]["axialMicro"]["value"],
                    y["spar"]["misesMPa"]["value"],
                    *(x["frequenciesHz"] if measured else [None] * 3),
                    *y["structuralHz"],
                    *(v[0] if v else None for v in pk),
                    *(v[1] if v else None for v in pk),
                    y["forceError"],
                    y["momentError"],
                    y["residual"],
                    y["loadNorm"],
                    y["negatives"],
                    y["noPenetration"],
                    y["iterationsCoarse"],
                    y["iterations"],
                ]
            )
    return stream.getvalue().encode()


def collect(staging, target):
    import shutil

    target.mkdir(parents=True, exist_ok=True)
    g = json.loads((staging / "ground.json").read_bytes())
    data = {
        "schema": "s10-study/1",
        "attribution": files.ATTRIBUTION,
        "observations": study.measurements(),
        "ground": g,
        "designs": [],
        "modeCount": MODES,
    }
    names = ["geometry.zip"]
    for i, mm in enumerate(sorted(GAUGES)):
        tag = folder(target, mm).name
        rows = json.loads((staging / (tag + ".json")).read_bytes())
        if len(rows) != 35 or any(r["sparMm"] != mm for r in rows):
            raise ValueError("Incomplete gauge")
        if mm == structure.BASE_MM:
            data["errors"] = errors(data["observations"]["cases"], rows)
        mode = g["TE"]["gauges"][i]
        if mode["sparMm"] != mm:
            raise ValueError("Gauge mismatch")
        data["designs"].append(
            {"tag": tag, "sparMm": mm, "kg": mode["mass"]["totalKg"], "wind": rows}
        )
        names.append(tag + ".zip")
    table = summary_csv(data)
    data["tableSHA256"] = sha256(table).hexdigest()
    (target / "comparison.csv").write_bytes(table)
    (target / "study.json.gz").write_bytes(gzip.compress(encode(data), compresslevel=9, mtime=0))
    for name in names:
        shutil.copyfile(staging / name, target / name)
    print(json.dumps(data["errors"], indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("staging", type=Path)
    parser.add_argument("--gauges", nargs="+", type=float, choices=GAUGES, default=GAUGES)
    parser.add_argument("--phase", choices=("all", "ground", "wind", "collect"), default="all")
    parser.add_argument("--target", type=Path, default=ROOT / "examples/s10")
    a = parser.parse_args()
    a.staging.mkdir(exist_ok=True, parents=True)
    if a.phase in ("ground", "all"):
        ground_data(a.root, a.staging)
    if a.phase in ("wind", "all"):
        for mm in a.gauges:
            wind_data(a.root, a.staging, mm)
    if a.phase in ("collect", "all"):
        collect(a.staging, a.target)


if __name__ == "__main__":
    main()
