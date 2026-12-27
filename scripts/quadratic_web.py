"""Validate the quadratic solid study before publishing browser artifacts."""

import gzip
import json
import struct
from hashlib import sha256
from math import isclose, isfinite

from .lift_web import ROOT, VOLUME, read
from .lift_web import csv_bytes as table
from .pressure_web import pressure

DIR = ROOT / "examples/volume/prisms"
SOLVER = ROOT.joinpath(*VOLUME.split(".")) / "quadratic.wasm"
KEYS = ("FxN", "FyN", "FzN", "MxNm", "MyNm", "MzNm")
PARTS = (
    "external",
    "fromPlane",
    "planeDifference",
    "externalAtNodes",
    "fromNodes",
    "nodeDifference",
)
TYPES = ("tet4", "tet10", "fourteen")


def csv_bytes(data):
    rows = []
    for station in data["rows"]:
        for key in TYPES:
            item = station[key]
            record = {
                "field": key,
                "nodesPerCell": 4 if key == "tet4" else 10,
                "pointsPerCell": 14 if key == "fourteen" else (4 if key == "tet10" else 1),
                "side": item["side"],
                "eta": station["eta"],
                "wblIn": station["wblIn"],
                "yM": item["yM"],
                "areaM2": item["areaM2"],
                "mappedAreaM2": item["mappedAreaM2"],
                "elements": item["elements"],
                "triangles": station["triangles"],
            }
            for name in ("referenceM", "originM", "meanDisplacementM"):
                for axis, val in zip("xyz", item[name], strict=True):
                    record[name + "_" + axis] = val
            for group in PARTS:
                for col in KEYS:
                    record[group + "_" + col] = item[group][col]
            rows.append(record)
    return table(rows)


def check(data, root, solver=SOLVER):
    case = DIR / data["source"]
    source = read(case / "audit.json")
    mesh = data["mesh"]
    if not (
        data["schema"] == "quadratic-bending/1"
        and data["source"] == "sa-cl-131"
        and data["loads"] == sha256((case / "loads.json").read_bytes()).hexdigest()
        and data["solver"] == sha256(solver.read_bytes()).hexdigest()
        and source["tetraSHA256"] == data["geometry"]
        and source["settled"]
        and all(data["flow"][k] == v for k, v in source["full"].items())
        and data["flow"]["angle"] == source["configuration"]["angle"]
        and data["flow"]["cells"] == 425984
        and abs(data["flow"]["CL"] - 0.5) <= 0.0005
        and data["material"] == {"youngGPa": 70, "poisson": 0.3, "law": "neo"}
        and mesh
        == {
            "vertices": 21687,
            "nodes": 129268,
            "clamped": 12466,
            "tetrahedra": 67971,
            "faces": 35848,
            "surfaceVertices": 17926,
        }
        and (root / "sections.csv").read_bytes() == csv_bytes(data)
    ):
        raise ValueError("Different structural input, CFD state, solver or export")
    a, b, c, d = (data[k] for k in (*TYPES, "direct"))
    check = b["check"]
    if not (
        all(
            x["stats"]["relative"] < 2e-8
            and 0.99 < x["stats"]["minJ"] <= 1 <= x["stats"]["maxJ"] < 1.01
            for x in (a, b, c, d)
        )
        and isclose(
            a["peakMm"],
            read(case / "study.json")["parts"]["total"]["maxDispMm"],
            abs_tol=1e-6,
        )
        and all(48 < x["peakMm"] < 50 for x in (b, c, d))
        and c["maxDifferenceUm"] < 0.002
        and d["maxDifferenceUm"] < 1
        and d["vertexErrorN"] < 1e-7
        and d["points"] == 26626
        and check["relativePhysical"] < 1e-6
        and check["internalMaxN"] < 0.001
        and max(map(abs, check["imbalance"].values())) < 0.2
        and b["history"][-1] == b["stats"]
        and b["stats"]["freeNodes"] == mesh["nodes"] - mesh["clamped"]
    ):
        raise ValueError("Failed equilibrium, quadrature or load-transfer check")
    expected = [(eta, wbl, side) for eta, wbl, _ in pressure.LAYOUT for side in (-1, 1)]
    if len(data["rows"]) != len(expected):
        raise ValueError("Missing section")
    for row, (eta, wbl, side) in zip(data["rows"], expected, strict=True):
        if (row["eta"], row["wblIn"], row["side"]) != (eta, wbl, side) or not isclose(
            row["yM"], wbl * 0.0254 * side
        ):
            raise ValueError("Different span location")
        for key in TYPES:
            rec = row[key]
            if not (
                rec["yM"] == row["yM"]
                and rec["triangles"] == row["triangles"]
                and rec["side"] == ("left" if side < 0 else "right")
                and rec["areaM2"] > 0
            ):
                raise ValueError("Incompatible section")
            for k in KEYS:
                if (
                    not all(isfinite(rec[p][k]) for p in PARTS)
                    or rec["fromNodes"][k] - rec["externalAtNodes"][k] != rec["nodeDifference"][k]
                    or rec["fromPlane"][k] - rec["external"][k] != rec["planeDifference"][k]
                    or abs(rec["nodeDifference"][k]) >= 0.01
                ):
                    raise ValueError("Inconsistent section forces")
            if (
                key != "tet4"
                and abs(rec["planeDifference"]["MxNm"] / rec["external"]["MxNm"]) >= 0.01
            ):
                raise ValueError("Section bending regression")
    count = sum(row["triangles"] for row in data["rows"])
    nv, nn, nt, nf, ns = map(
        mesh.get, ("vertices", "nodes", "tetrahedra", "faces", "surfaceVertices")
    )
    sizes = {
        "model": 32 + 24 * nv + 96 * nf + 52 * count + 40 * nt + 8 * (nn - nv) + nn,
        "view": 32 + 40 * ns + 12 * nf + 32 * count,
    }
    for field, size in sizes.items():
        raw = gzip.decompress((root / (field + ".bin.gz")).read_bytes())
        if (
            len(raw) != size
            or sha256(raw).hexdigest() != data[field + "SHA256"]
            or struct.unpack_from("<8I", raw) != (0x30315451, 1, nv, nn, nt, nf, ns, count)
        ):
            raise ValueError("Changed field layout or values")


def publish(root, dest, generated, solver=SOLVER):
    data = read(root / "comparison.json")
    check(data, root, solver)
    dest.mkdir(exist_ok=True, parents=True)
    generated.mkdir(exist_ok=True, parents=True)
    index = {}
    for path in (
        root / "comparison.json",
        root / "sections.csv",
        root / "model.bin.gz",
        root / "view.bin.gz",
        solver,
    ):
        raw = path.read_bytes()
        name = path.name.removesuffix(".gz")
        if name.endswith(".bin"):
            # Keep the gzip stream as an opaque byte array on static hosts.
            name = name.removesuffix(".bin") + "-gz.bin"
        (dest / name).write_bytes(raw)
        index[path.name.split(".")[0]] = {
            "file": name,
            "bytes": len(raw),
            "sha256": sha256(raw).hexdigest(),
        }
    (generated / "quadratic-index.json").write_text(
        json.dumps(index, indent=2) + "\n", encoding="utf-8"
    )
