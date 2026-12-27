"""Compare fixed-wall design grids with the same flow state, loading and stiffness.

Use the conservative volume integral of the reference TET4 solid, including
all thickness and shape changes introduced by resampling. Report moments
about the first grid's origin since the automatic mesh centre may change.
"""

import csv
import io
import json
import math
import struct
from hashlib import sha256
from pathlib import Path

GROUPS = {
    "box": ((24, "box24-fixed"), (32, "box32")),
    "bwb": ((24, "bwb24-fixed"), (32, "bwb32")),
    "oa-a320": ((24, "tube24"), (32, "tube32")),
    "evlift": ((24, "evlift24-fixed"), (32, "evlift32"), (48, "evlift48")),
}


def solid_volume(raw, elements):
    magic, _, n, m, faces, version = struct.unpack_from("<8s32s4I", raw)
    if (
        magic != b"AEROTET1"
        or version != 1
        or m != elements
        or m < 1
        or len(raw) != 56 + 24 * n + 16 * m + 12 * faces
    ):
        raise ValueError("Wrong reference TET4 grid")
    nodes = list(struct.iter_unpack("<ddd", raw[56 : 56 + 24 * n]))
    cells = struct.iter_unpack("<4I", raw[56 + 24 * n : 56 + 24 * n + 16 * m])

    def jacobian(i, j, k, l):
        x, y, z = nodes[i]
        a, b, c = nodes[j]
        d, e, f = nodes[k]
        g, h, u = nodes[l]
        det = (
            (a - x) * ((e - y) * (u - z) - (f - z) * (h - y))
            + (b - y) * ((f - z) * (g - x) - (d - x) * (u - z))
            + (c - z) * ((d - x) * (h - y) - (e - y) * (g - x))
        )
        if not math.isfinite(det) or det <= 0:
            raise ValueError("Inverted or degenerate reference grid")
        return det

    return math.fsum(jacobian(*cell) for cell in cells) / 6


def moment_y(audit, origin):
    x, _, z = audit["momentCenterM"]
    coeff = audit["full"]
    return (
        coeff["CMy"]
        + ((z - origin[2]) * coeff["CFx"] - (x - origin[0]) * coeff["CFz"]) / audit["refLengthM"]
    )


def group(src, design, grids):
    baseline = None
    for resolution, suffix in grids:
        folder = src / ("sa-" + suffix)

        def read(fn, root=folder):
            return json.loads((root / fn).read_bytes())

        study = read("study.json")
        a = read("audit.json")
        settings = read("coupling.json")["settings"]
        raw = (folder / "loads.tet").read_bytes()
        if (
            study["coupled"]
            or study["geometry"]
            or study["design"] != design
            or study["id"] != folder.name
            or not a["settled"]
            or sha256(raw).hexdigest() != a["tetraSHA256"]
        ):
            raise ValueError("Need converged, fixed-wall grids of the same design")
        conditions = (a["configuration"], a["refAreaM2"], a["scales"], settings)
        if not baseline:
            original = conditions
            origin = a["momentCenterM"]
        if original != conditions:
            raise ValueError("Flow, layer or mechanical settings differ across grids")
        y = a["yPlus"]
        solid = study["parts"]["total"]
        row = {
            "id": folder.name,
            "design": design,
            "resolution": resolution,
            "fluidCells": a["cells"],
            "solidCells": study["solidCells"],
            "solidM3": solid_volume(raw, study["solidCells"]),
            "refAreaM2": a["refAreaM2"],
            **a["configuration"],
            "dynamicPa": a["scales"]["dynamicPa"],
            "youngGpa": settings["youngGpa"],
            "heatKw": settings.get("heatKw", 0),
            "medianYPlus": y["median"],
            "maxYPlus": y["max"],
            "logRho": a["logRho"],
            "logNu": a["logNu"],
            "CL": a["full"]["CL"],
            "CD": a["full"]["CD"],
            "refXM": origin[0],
            "refZM": origin[2],
            "CMy": moment_y(a, origin),
            "maxDispMm": solid["maxDispMm"],
            "maxMisesMPa": solid["maxMisesMPa"],
            "minJ": solid["minJ"],
            "residual": solid["relative"],
            "tetraSHA256": a["tetraSHA256"],
        }
        if baseline is None:
            baseline = row.copy()
        row["base"] = baseline["id"]
        for k in ("CL", "CD", "CMy"):
            row["delta" + k] = row[k] - baseline[k]
        for key, field in (
            ("solidM3", "volume"),
            ("maxDispMm", "displacement"),
            ("maxMisesMPa", "stress"),
        ):
            row[field + "ChangePct"] = 100 * (row[key] / baseline[key] - 1)
        yield row


def table(src):
    records = []
    for design, grids in GROUPS.items():
        available = [g for g in grids if (src / ("sa-" + g[1]) / "study.json").is_file()]
        if len(available) > 1:
            if available != list(grids[: len(available)]):
                raise ValueError("Incomplete grid sequence")
            records.extend(group(src, design, available))
    out = io.StringIO()
    if records:
        writer = csv.DictWriter(out, fieldnames=list(records[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(records)
    return records, out.getvalue().encode()


def publish(src, dist):
    records, raw = table(src)
    if raw and raw != (src / "levels.csv").read_bytes():
        raise ValueError("Regenerate matched levels with python -m scripts.prism_levels")
    (dist / "viscous-levels.json").write_text(
        json.dumps(records, separators=(",", ":"), allow_nan=False), encoding="utf-8"
    )


if __name__ == "__main__":
    src = Path(__file__).resolve().parents[1] / "examples/volume/prisms"
    measurements, content = table(src)
    (src / "levels.csv").write_bytes(content)
    print(len(measurements), "matched grid results")
