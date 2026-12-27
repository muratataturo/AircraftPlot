"""Deterministic station definitions, balance checks and static artifact publishing."""

import csv
import gzip
import io
import json
import struct
from hashlib import sha256
from math import fsum, isclose, isfinite

from .lift_web import ROOT, VOLUME, read

CASES = (
    "fin",
    "yaw",
    "cl-131",
    "box24",
    "box24-fixed",
    "box32",
    "bwb24",
    "bwb24-fixed",
    "bwb32",
    "tube24",
    "tube32",
)
TYPES = ("tet4", "tet10", "fourteen")
COMPONENTS = ("FxN", "FyN", "FzN", "MxNm", "MyNm", "MzNm")
WRENCHES = (
    "external",
    "fromPlane",
    "planeDifference",
    "externalAtNodes",
    "fromNodes",
    "nodeDifference",
)
PRISMS = ROOT / "examples/volume/prisms"
OUT = PRISMS / "airframes"
SOLVER = ROOT.joinpath(*VOLUME.split(".")) / "quadratic.wasm"
MAGIC = 0x31534641


def stations(name, low, high):
    """Reference distances, not aerodynamic chord stations.

    Normalize spanwise planes independently on each side. The x fraction
    is measured from the forward extent of the entire undeformed solid.
    """
    for side in (-1, 1):
        for eta in (0.16, 0.20, 0.28, 0.40, 0.50, 0.60, 0.72, 0.85, 0.95):
            yield "y", side, eta, eta * (high[1] if side > 0 else low[1])
    for pct in (0.10, 0.18, 0.26, 0.56, 0.66, 0.76, 0.86, 0.94):
        yield "x", -1 if pct < 0.5 else 1, pct, low[0] + pct * (high[0] - low[0])
    if name == "fin":
        for pos in (1.0, 9.5, 11.0, 13.0, 15.0, 17.5):
            yield "z", -1 if pos == 1 else 1, None, pos
    if name.startswith("box"):
        for pos in (2.0, 3.0):
            yield "z", 1, None, pos
    if name.startswith("tube"):
        for pos in (-2.5, 3.0):
            yield "z", -1 if pos < 0 else 1, None, pos


def score(rows, order, axis, component):
    """Unweighted L1 ratio, across all listed planes of a single axis."""
    selected = [row[order] for row in rows if row["axis"] == axis]
    den = fsum(abs(row["external"][component]) for row in selected)
    num = fsum(abs(row["planeDifference"][component]) for row in selected)
    return 100 * num / den if den else None


def digest(data):
    return sha256(data).hexdigest()


def table(studies):
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(
        [
            "source",
            "order",
            "solid_integration_points",
            "E_GPa",
            "nu",
            "peak_mm",
            "axis",
            "side",
            "fraction",
            "coordinate_m",
            "area_m2",
            "mapped_area_m2",
            "origin_x_m",
            "origin_y_m",
            "origin_z_m",
            "mean_ux_m",
            "mean_uy_m",
            "mean_uz_m",
            *(group + "_" + key for group in WRENCHES for key in COMPONENTS),
        ]
    )
    for case in studies:
        for row in case["rows"]:
            for key, n, rule in zip(TYPES, (4, 10, 10), (1, 4, 14), strict=True):
                rec = row[key]
                writer.writerow(
                    [
                        case["source"],
                        n,
                        rule,
                        case["youngGPa"],
                        case["poisson"],
                        case[key]["peakMm"],
                        row["axis"],
                        row["side"],
                        row["fraction"],
                        row["stationM"],
                        rec["areaM2"],
                        rec["mappedAreaM2"],
                        *rec["originM"],
                        *rec["meanDisplacementM"],
                        *(rec[group][k] for group in WRENCHES for k in COMPONENTS),
                    ]
                )
    return out.getvalue().encode("utf-8")


def check_case(root, name):
    if name not in CASES:
        raise ValueError("Unknown structural case")
    d = read(root / (name + ".json"))
    source = PRISMS / ("sa-" + name)
    audit = read(source / "audit.json")
    flow = d["flow"]
    conf = read(source / "study.json")
    m = d["mesh"]
    base = d["tet4"]
    settings = audit.get("conditions") or audit["configuration"]
    if not (
        d["schema"] == "airframe-sections/1"
        and d["id"] == name
        and d["source"] == source.name == conf["id"]
        and all(d[k] == conf[k] for k in ("ja", "en"))
        and d["coupledT4"] == conf["coupled"]
        and d["geometry"] == audit["tetraSHA256"]
        and d["loads"] == digest((source / "loads.json").read_bytes())
        and d["solver"] == digest(SOLVER.read_bytes())
        and audit["settled"]
        and not audit["halfDomain"]
        and flow["cells"] == audit.get("cells", 425984)
        and flow["iterations"] == audit["iterations"]
        and flow["dynamicPa"] == audit["scales"]["dynamicPa"]
        and all(flow[k] == v for k, v in audit["full"].items())
        and all(flow[k] == settings[k] for k in ("mach", "angle", "sideslip", "reynolds"))
        and d["youngGPa"] == (5 if name.startswith("box") else 1 if name.startswith("bwb") else 70)
        and d["poisson"] == 0.3
        and m["tetrahedra"] == conf["solidCells"]
        and 0 < m["vertices"] < m["nodes"] <= 500000
        and 0 < m["clamped"] < m["nodes"]
        and isclose(base["peakMm"], conf["parts"]["total"]["maxDispMm"], abs_tol=1e-7)
    ):
        raise ValueError(f"Different geometry, solver or baseline for {name}")
    return checked_fields(root, d)


def checked_fields(root, d):
    name = d["id"]
    m = d["mesh"]
    for key in TYPES[1:]:
        rec = d[key]
        stats = rec["stats"]
        check = rec["check"]
        if not (
            stats == rec["history"][-1]
            and stats["freeNodes"] == m["nodes"] - m["clamped"]
            and 0 < stats["minJ"] <= stats["maxJ"] < 2
            and stats["strainEnergyJ"] > 0
            and 0 <= stats["relative"] <= 2e-8
            and 0 < rec["peakMm"] < 100
            and check["relativePhysical"] < 1e-6
            and check["internalMaxN"] < 0.001
            and max(map(abs, check["imbalance"].values())) < 0.2
        ):
            raise ValueError(f"{name} {key} did not pass independent volume integration")
    if not (
        abs(d["fourteen"]["peakMm"] - d["tet10"]["peakMm"]) * 1000
        <= d["fourteen"]["maxDifferenceUm"] + 1e-8
        < 0.05
    ):
        raise ValueError("Integration sensitivity outside the reproduced range")
    for row, (axis, side, frac, pos) in zip(
        d["rows"], stations(name, m["low"], m["high"]), strict=True
    ):
        k = "xyz".index(axis)
        if not (
            (row["axis"], row["side"], row["fraction"], row["stationM"]) == (axis, side, frac, pos)
            and (pos > m["fixedHigh"][k] if side > 0 else pos < m["fixedLow"][k])
            and row["triangles"] > 0
        ):
            raise ValueError("Incorrect section or support in selected half-space")
        for key in TYPES:
            cut = row[key]
            if not (
                (cut["axis"], cut["side"], cut["stationM"]) == (axis, side, pos)
                and cut["areaM2"] == row["tet4"]["areaM2"] > 0
                and cut["mappedAreaM2"] > 0
                and cut["triangles"] == row["triangles"]
                and abs(cut["referenceM"][k] - pos) < 1e-8
                and all(isfinite(v) for p in WRENCHES for v in cut[p].values())
            ):
                raise ValueError("Changed material section")
            for component in COMPONENTS:
                if (
                    cut["fromPlane"][component] - cut["external"][component]
                    != cut["planeDifference"][component]
                    or cut["fromNodes"][component] - cut["externalAtNodes"][component]
                    != cut["nodeDifference"][component]
                    or abs(cut["nodeDifference"][component]) >= 0.01
                ):
                    raise ValueError(f"Inconsistent balance for {name} {key} {component}")
    check_preview(root, d)
    return d


def check_preview(root, d):
    view = d["preview"]
    m = d["mesh"]
    ns = view["nodes"]
    nf = 4 * m["faces"]
    nc = sum(row["triangles"] for row in d["rows"])
    raw = gzip.decompress((root / (d["id"] + ".bin.gz")).read_bytes())
    if (
        view["triangles"] != nc
        or view["panels"] != nf
        or not 0 < ns <= m["nodes"]
        or len(raw) != 32 + 40 * ns + 12 * nf + 32 * nc
        or struct.unpack_from("<8I", raw)
        != (MAGIC, 1, ns, nf, nc, m["nodes"], m["vertices"], m["tetrahedra"])
        or digest(raw) != view["sha256"]
    ):
        raise ValueError("Unexpected surface or section preview")


def publish(root, dest, generated):
    studies = [check_case(root, name) for name in CASES]
    write_assets(root, dest, generated, studies, "airframe-index.json")


def write_assets(root, dest, generated, studies, filename):
    dest.mkdir(exist_ok=True, parents=True)
    generated.mkdir(exist_ok=True, parents=True)

    def asset(file, raw):
        (dest / file).write_bytes(raw)
        return {"file": file, "bytes": len(raw), "sha256": digest(raw)}

    index = {"cases": [], "sections": asset("sections.csv", table(studies))}
    for d in studies:
        name = d["id"]
        index["cases"].append(
            {
                "id": name,
                "ja": d["ja"],
                "en": d["en"],
                "coupledT4": d["coupledT4"],
                "E": d["youngGPa"],
                "cells": d["flow"]["cells"],
                "nodes": d["mesh"]["nodes"],
                "peak4": d["tet4"]["peakMm"],
                "peak10": d["tet10"]["peakMm"],
                "gapUm": d["fourteen"]["maxDifferenceUm"],
                "mx": [score(d["rows"], k, "y", "MxNm") for k in TYPES[:2]],
                "fz": [score(d["rows"], k, "y", "FzN") for k in TYPES[:2]],
                "count": len(d["rows"]),
                "report": asset(name + ".json", (root / (name + ".json")).read_bytes()),
                "view": asset(name + "-gz.bin", (root / (name + ".bin.gz")).read_bytes()),
            }
        )
    (generated / filename).write_text(
        json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
