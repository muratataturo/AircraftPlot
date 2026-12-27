"""Read exported VTKs independently. Recompute forces and moments in the current frame."""

import argparse
import gzip
import json
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

import meshio
import numpy as np

from .verify_tet_balance import equilibrium

KEYS = ("CFx", "CFy", "CFz", "CMx", "CMy", "CMz", "CD", "CL", "CSF")


def coeff(x, f, a):
    c = a["configuration"]
    q = a["scales"]["dynamicPa"]
    scale = q * a["refAreaM2"]
    X, Y, Z = f.sum(0) / scale
    torque = np.cross(x - np.asarray(a["momentCenterM"]), f).sum(0) / (scale * a["refLengthM"])
    alpha, beta = np.deg2rad([c["angle"], c["sideslip"]])
    axial = X * np.cos(alpha) + Z * np.sin(alpha)
    cl = Z * np.cos(alpha) - X * np.sin(alpha)
    cd = axial * np.cos(beta) + Y * np.sin(beta)
    side = Y * np.cos(beta) - axial * np.sin(beta)
    return np.r_[X, Y, Z, torque, cd, cl, side]


def verify(directory):
    d = Path(directory)
    a = json.loads((d / "audit.json").read_bytes())
    s = meshio.read(d / "skin.vtk")
    b = meshio.read(d / "solid.vtk")
    delta = s.point_data.get("CFD_wall_displacement_m", np.zeros_like(s.points))
    x = s.points + delta
    combined = np.zeros_like(x)
    errors = {}
    for label, name in (
        ("pressure", "pressureFull"),
        ("skin_friction", "shearFull"),
        ("normal_viscous", "normalViscousFull"),
    ):
        f = s.point_data["reference_" + label + "_N"]
        combined += f
        errors[label] = float(np.max(np.abs(coeff(x, f, a) - [a[name][k] for k in KEYS])))
    np.testing.assert_allclose(combined, s.point_data["applied_N"], atol=1e-9, rtol=1e-10)
    # Convert the displacement on triangle corners to the unique structural
    # point set. Never count a nodal load once per incident triangle.
    nodes = {tuple(p): i for i, p in enumerate(b.points)}
    moved = b.points.copy()
    nodal = np.zeros_like(b.points)
    rows = np.array([nodes[tuple(p)] for p in s.points])
    moved[rows] += delta
    np.add.at(nodal, rows, combined)
    np.testing.assert_allclose(nodal, b.point_data["applied_N"], atol=1e-8, rtol=1e-10)
    np.testing.assert_allclose(moved[rows], x, atol=1e-12, rtol=0)
    reference = np.array([a["full"][k] for k in KEYS])
    errors["toSolid"] = float(np.max(np.abs(coeff(moved, nodal, a) - coeff(x, combined, a))))
    errors["toSU2"] = float(np.max(np.abs(coeff(moved, nodal, a) - reference)))
    if max(errors.values()) > 2e-8 or not np.isfinite(list(errors.values())).all():
        raise ValueError(f"Conservation error {errors}")
    cfg = json.loads((d / "loads.json").read_bytes())["volume"]["settings"]
    balance = equilibrium(b, s, cfg)
    raw = gzip.decompress((d / "flow.vtk.gz").read_bytes())
    meta = json.loads((d / "flow.fields.json").read_bytes())
    if (
        sha256(raw).hexdigest() != meta["sha256"]
        or sha256((d / "loads.json").read_bytes()).hexdigest() != meta["recipeSHA256"]
    ):
        raise ValueError("The solution and metadata differ")
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / "flow.vtk"
        path.write_bytes(raw)
        fluid = meshio.read(path)
    cells = {c.type: len(c.data) for c in fluid.cells}
    if sum(cells.values()) != meta["cells"] or len(fluid.points) != meta["nodes"]:
        raise ValueError("VTK mesh count differs")
    for key in ("Mach", "Pressure_Coefficient", "Velocity"):
        if not np.isfinite(fluid.point_data[key]).all():
            raise ValueError("Non-finite flow field")
    if meta["cellType"] == "TET4+PRISM6" and cells != {
        "tetra": meta["tetrahedra"],
        "wedge": meta["prisms"],
    }:
        raise ValueError("Mixed VTK cell counts differ")
    return {
        "errors": errors,
        "equilibrium": balance,
        "fluid": cells,
        "solidNodes": len(b.points),
        "surfaceTriangles": len(x) // 3,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    print(json.dumps(verify(parser.parse_args().directory), indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
