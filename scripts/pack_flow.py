"""Convert the SU2 8.6 serial, appended raw VTU to one portable legacy VTK.

Only for the supplied local case layout. Retain tetrahedra or hexahedra and nodal
solution so the browser can intersect the volume at arbitrary plane positions.
The web builds unpack the compressed file with the Python standard library.
"""

import argparse
import importlib
import json
from hashlib import sha256
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
su2 = importlib.import_module(PACKAGE + ".creative.volume.su2")
fields = importlib.import_module(PACKAGE + ".creative.volume.rans.vtu").fields


exchange = importlib.import_module(PACKAGE + ".creative.volume.rans.exchange")
write = exchange.write


def convert(case, output):
    import numpy as np

    data = fields(case / "flow.vtu")
    points, faces, ne = su2.read_mesh(case / "fluid.su2")
    faces, _ = su2.oriented(points, faces)
    with (case / "fluid.su2").open(encoding="ascii") as stream:
        for line in stream:
            if line.startswith("NELEM="):
                break
        elements = np.loadtxt(stream, dtype=np.int32, usecols=(0, 1, 2, 3, 4), max_rows=ne, ndmin=2)
    if (
        elements.shape != (ne, 5)
        or not np.all(elements[:, 0] == 10)
        or not np.array_equal(elements[:, 1:].ravel(), data["connectivity"])
    ):
        raise ValueError("VTU connectivity differs from the SU2 tetrahedra")
    record = json.loads((case / "loads.json").read_text(encoding="utf-8"))
    p = record["pressure"]
    if (
        not np.array_equal(points.astype("<f4"), data["Points"])
        or p["cells"] != ne
        or len(data["types"]) != ne
    ):
        raise ValueError("Flow field belongs to another grid")
    np.testing.assert_allclose(
        data["Momentum"], data["Velocity"] * data["Density"][:, None], rtol=4e-6, atol=1e-5
    )
    cp = data["Pressure_Coefficient"]
    np.testing.assert_allclose(cp[faces].ravel(), p["cp"], rtol=1e-5, atol=2e-6)
    cfg = su2.parameters(case)
    np.testing.assert_allclose(
        data["Pressure"],
        float(cfg["FREESTREAM_PRESSURE"]) + cp * p["dynamicPa"],
        rtol=1e-6,
        atol=0.04,
    )
    return write(case, output, record, data, points[faces.ravel()])


def convert_rans(case, output, source, run, *, display=False):
    """Scale SU2 FREESTREAM_VEL_EQ_ONE to SI and retain every original HEX8 cell."""
    grid = importlib.import_module(PACKAGE + ".creative.volume.rans.grid")
    record = json.loads((case / "loads.json").read_bytes())
    report = json.loads((case / "audit.json").read_bytes())
    p = record["pressure"]
    if (
        p["solver"] != "SU2 RANS"
        or not report["settled"]
        or any(
            sha256((run / key).read_bytes()).hexdigest() != value
            for key, value in report["sourceSHA256"].items()
        )
    ):
        raise ValueError("RANS wall provenance mismatch")
    g = grid.read(source, level=report["configuration"]["level"])
    if (
        len(g.hexes) != p["cells"]
        or report["scales"]["dynamicPa"] != p["dynamicPa"]
        or g.full != (p.get("domain") == "full")
        or g.full == report["halfDomain"]
        or report["configuration"].get("sideslip", 0) != p["sideslip"]
    ):
        raise ValueError("Wrong volume mesh or dynamic pressure")
    a, wall = read_dimensional(g, run, report["configuration"], report["scales"])
    return write(
        case,
        output,
        record,
        a,
        wall,
        run=run,
        velocity=report["scales"]["velocityMS"],
        display=display,
    )


def read_dimensional(g, run, cfg, scales):
    """Verify raw SU2 volume and wall fields independently of the structural mesh."""
    import numpy as np
    from scipy.spatial import cKDTree

    a = fields(run / "flow.vtu", 12)
    if (
        not np.array_equal(g.xyz.astype("<f4"), a["Points"])
        or not np.array_equal(g.hexes.ravel(), a["connectivity"])
        or len(g.hexes) != len(a["types"])
    ):
        raise ValueError("Expected the prepared DPW5 L1 REV01 mesh")
    ids = np.unique(g.body)
    surface = fields(run / "surface.vtu", 9)
    wall = g.xyz[ids].astype("f")
    delta, match = cKDTree(surface["Points"]).query(wall)
    if delta.max() or len(np.unique(match)) != len(wall):
        raise ValueError("Wall vertices differ from the volume")
    for name in ("Pressure_Coefficient", "Velocity", "Density", "Energy"):
        np.testing.assert_allclose(a[name][ids], surface[name][match], atol=2e-6, rtol=1e-6)
    return exchange.dimensional(a, cfg, scales), g.xyz[ids]


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("case", type=Path)
    p.add_argument("output", type=Path, help="File prefix, writes .vtk.gz and .fields.json")
    p.add_argument("--ugrid", type=Path, help="DPW5 source for RANS only")
    p.add_argument("--run", type=Path, help="SU2 run directory for RANS only")
    a = p.parse_args()
    if bool(a.ugrid) != bool(a.run):
        p.error("Pass both --ugrid and --run for viscous flow")
    print(convert_rans(a.case, a.output, a.ugrid, a.run) if a.run else convert(a.case, a.output))


if __name__ == "__main__":
    main()
