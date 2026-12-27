"""Export checked CRM pressure comparisons and 3D taps for ParaView."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import meshio
import numpy as np

from . import pressure_web as study
from .package_prisms import archive

NOTICE = """# NASA CRM wing–body pressure comparisons

Open a vtk/<grid>-<point>/comparison.vtm in ParaView. The wall is the
full-span steady SU2 solution. Display the second block as points or use
Extract Block and Glyph for the 209 common interior locations. Their
coordinates in metres represent nominal locations on the computed right
wing. They are not measured coordinates, sensor displacements or loads
on the wind-tunnel support.

Each tap carries Cp_CFD, the NTF and Ames run means, CFD minus each mean
and Ames minus NTF. A suffix of CL or alpha means matched to this solver
point by lift or angle, respectively. Tap identifiers start at zero.
Upper = 1 flags the upper surface. Read conditions.json for the actual
solver state, tunnel interpolation weights and original source hashes.
The two matching choices reuse one numerical pressure field.

See tables/strips.csv for a partial vertical force coefficient per station
from x/c = 0.04 to 0.85. The CFD difference indicates sampling sensitivity.
Do not convert it to a correction for the tunnel data or use it as CL.
Read methods.md for units, source links, exclusions and reproduction.
The NASA CRM data, AIAA references and CFD sources keep their respective
attributions and terms. LICENSE covers the project software.
Verify the included SHA256SUMS from the extracted directory.
"""

BLOCKS = b"""<?xml version="1.0"?>
<VTKFile type="vtkMultiBlockDataSet" version="1.0" byte_order="LittleEndian">
  <vtkMultiBlockDataSet>
    <DataSet index="0" name="CFD" file="wall.vtu"/>
    <DataSet index="1" name="Shared pressure taps" file="taps.vtu"/>
  </vtkMultiBlockDataSet>
</VTKFile>
"""


def wall(root, a):
    payload = study.wall(root, a)
    n, m = np.frombuffer(payload, dtype="<u4", count=2).tolist()
    nodes = np.frombuffer(payload, dtype="<f4", count=4 * n, offset=8).reshape(n, 4)
    faces = np.frombuffer(payload, dtype="<u4", count=4 * m, offset=8 + 16 * n).reshape(m, 4)
    return meshio.Mesh(
        nodes[:, :3].copy(),
        [("quad", faces.astype(np.int64))],
        point_data={"Cp_CFD": nodes[:, 3].copy()},
    )


def probes(data, a, b):
    lookup = {
        j: (s["eta"], s["y"], t, p)
        for s, p in zip(data["layout"], a["profiles"], strict=True)
        for j, t in enumerate(s["taps"], s["start"])
    }
    source, target = np.array(data["pairs"], dtype=np.int32).T
    coords = []
    rows = []
    for j in source:
        eta, y, t, cut = lookup[j]
        side = t["side"]
        s = t["x"]
        trace = np.asarray(cut[side])
        x = cut["le"] + s * cut["chord"]
        z = np.interp(s, trace[:, 0], trace[:, 1])
        coords.append([x, y, z])
        rows.append((eta, s, int(side == "upper")))
    eta, xi, upper = np.asarray(rows).T
    cp = np.array([a["computed"][i] for i in source])
    fields = {
        "Cp_CFD": cp,
        "eta": eta,
        "x_over_c": xi,
        "Upper": upper.astype(np.int32),
        "NTF_slot": source,
        "Ames_slot": target,
    }
    for mode, name in (("lift", "CL"), ("alpha", "alpha")):
        u = study.paired_means(a[mode])
        v = study.paired_means(b[mode])
        ntf = np.array([u[i] for i in source])
        ames = np.array([v[i] for i in target])
        for key, values in (
            ("NTF", ntf),
            ("Ames", ames),
            ("CFD_minus_NTF", cp - ntf),
            ("CFD_minus_Ames", cp - ames),
            ("Ames_minus_NTF", ames - ntf),
        ):
            fields[f"Cp_{key}_{name}"] = values
    return meshio.Mesh(
        np.array(coords),
        [("vertex", np.arange(len(coords))[:, None])],
        point_data=fields,
    )


def checked_vtu(target, mesh):
    mesh.write(target)
    copy = meshio.read(target)
    if (
        not np.array_equal(copy.points, mesh.points)
        or len(copy.cells) != 1
        or copy.cells[0].type != mesh.cells[0].type
        or not np.array_equal(copy.cells[0].data, mesh.cells[0].data)
        or copy.point_data.keys() != mesh.point_data.keys()
        or any(not np.array_equal(copy.point_data[k], v) for k, v in mesh.point_data.items())
    ):
        raise ValueError("VTK export changed mesh or pressure arrays")
    return target


def build(root, output):
    data = study.collect(root)
    with TemporaryDirectory() as temp, archive(output, notice=NOTICE) as add:
        work = Path(temp)
        add("methods.md", root / "README.md")
        for name, raw in study.tables(data).items():
            if raw != (root / name).read_bytes():
                raise ValueError("Archived pressure tables differ from CFD or tunnel data")
            add("tables/" + name, raw)
        for prefix in ("", "ames-"):
            name = prefix + "observations.json.gz"
            add("observations/" + name, root / name)
        for a, b in zip(data["cases"], data["ames"]["cases"], strict=True):
            key = f"vtk/{a['level']}-{a['point']['index']:02d}/"
            add(key + "wall.vtu", checked_vtu(work / "wall.vtu", wall(root, a)))
            add(key + "taps.vtu", checked_vtu(work / "taps.vtu", probes(data, a, b)))
            add(key + "comparison.vtm", BLOCKS)
            info = {k: a[k] for k in ("level", "point", "selected", "source")}
            for name, r in (("NTF", a), ("Ames", b)):
                info[name] = {m: r[m]["weights"] for m in ("lift", "alpha")}
            add(
                key + "conditions.json",
                json.dumps(info, allow_nan=False, indent=2).encode(),
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New pressure ZIP path")
    args = parser.parse_args()
    build(study.SRC.parent / "pressure", args.output)
