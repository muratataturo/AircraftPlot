"""Free-free elastic vibrations on the reference solid, with six rigid motions removed.

The solid approximates the outer shape with linear isotropic TET4 elements.
Mass is distributed by volume and can include one local payload or a pair.
No supports, prestress, damping, fluid forces or flight dynamics enter this
eigenproblem. Eigenvectors have unit mass-weighted RMS, with no physical amplitude.
"""

import argparse
import json
import math
import struct
from array import array
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

from .. import design
from ..engineering.__main__ import load_input
from .engine import Kernel, SolverError

SCHEMA = "aero-free-modes/1"
COLUMNS = ("hz", "relative", "peak", "x", "y", "z", "rayleigh", "ritz")


def dimensions(mesh):
    if len(mesh) < 56:
        raise ValueError("Missing TET4 header")
    magic, _, n, e, t, version = struct.unpack_from("<8s32s4I", mesh)
    if (
        magic != b"AEROTET1"
        or version != 1
        or not 4 <= n <= 55000
        or not 1 <= e <= 260000
        or not 4 <= t <= 150000
        or len(mesh) != 56 + 24 * n + 16 * e + 12 * t
    ):
        raise ValueError("Check the length and version of the TET4 file")
    return n, e, t


@dataclass
class Modes:
    summary: dict
    vectors: array
    masses: array

    def vtk(self, mesh):
        """Displacement shapes and nodal masses in original vertex order."""
        if sha256(mesh).hexdigest() != self.summary["tetraSHA256"]:
            raise ValueError("The shape vectors and reference solid do not match")
        import numpy as np

        n, e, _ = dimensions(mesh)
        xyz = np.frombuffer(mesh, "<f8", 3 * n, 56)
        cells = np.frombuffer(mesh, "<u4", 4 * e, 56 + 24 * n).reshape(e, 4)
        out = bytearray(b"# vtk DataFile Version 3.0\nFree modes, unit mass weighted RMS\n")
        out.extend(b"BINARY\nDATASET UNSTRUCTURED_GRID\n")

        def put(head, data, kind=">f8"):
            out.extend((head + "\n").encode("ascii"))
            out.extend(np.asarray(data, dtype=kind).tobytes())
            out.extend(b"\n")

        put(f"POINTS {n} double", xyz)
        put(f"CELLS {e} {e * 5}", np.column_stack((np.full(e, 4), cells)), ">i4")
        put(f"CELL_TYPES {e}", np.full(e, 10), ">i4")
        put(f"POINT_DATA {n}\nSCALARS nodal_mass_kg double 1\nLOOKUP_TABLE default", self.masses)
        for i, v in enumerate(self.summary["modes"]):
            put(
                f"VECTORS shape_{i + 1}_{v['hz']:.6f}_Hz double",
                self.vectors[3 * n * i : 3 * n * (i + 1)],
            )
        return bytes(out)


def solve(
    mesh,
    mass,
    *,
    young_gpa=70,
    nu=0.30,
    count=4,
    payload_kg=0,
    center=(0.5, 0, 0.5),
    radius=0.18,
    symmetric=False,
    tolerance=1.0e-6,
    limit=96,
    progress=None,
):
    """Solve K u = omega² M u with lumped mass and the unconstrained stiffness."""
    n, e, t = dimensions(mesh)
    if (
        type(count) is not int
        or type(limit) is not int
        or type(symmetric) is not bool
        or not 1 <= count <= min(8, 3 * n - 6)
        or not count <= limit <= 96
        or not 0 <= payload_kg < mass <= 1.0e7
        or not 0.001 <= young_gpa <= 1000
        or not 0 <= nu <= 0.48
        or not 1.0e-9 <= tolerance <= 1.0e-3
        or len(center) != 3
        or not 0 <= center[0] <= 1
        or not -1 <= center[1] <= 1
        or not 0 <= center[2] <= 1
        or not 0.01 <= radius <= 1
    ):
        raise ValueError("Check the elastic properties, masses and modal settings")
    m = Kernel(binary="modes")
    ptr = m.raw("reserve", len(mesh))
    if not ptr:
        raise SolverError(-2)
    m.memory.write(m.store, mesh, ptr)
    xyz = ptr + 56
    elements = xyz + 24 * n
    m.call("cycle_mesh", xyz, n, elements, e, elements + 16 * e, t)
    m.call("relief_set", mass, 2700, payload_kg, *center, radius, int(symmetric))
    m.call("modal_begin", count, young_gpa * 1e9, nu, tolerance, limit)
    while m.call("modal_next"):
        if progress:
            progress(int(m.info()["iteration"]))
    stats = m.info()
    values = m.read(m.raw("modal_results"), "d", count * len(COLUMNS))
    items = [
        dict(zip(COLUMNS, values[i : i + len(COLUMNS)], strict=True))
        for i in range(0, len(values), len(COLUMNS))
    ]
    if (
        not math.isclose(stats["inertialMassKg"], mass, rel_tol=1.0e-10)
        or stats["fixedNodes"] != 0
        or not all(math.isfinite(v) for v in values)
        or any(
            r["hz"] <= 0
            or r["relative"] > tolerance
            or not math.isclose(r["x"] + r["y"] + r["z"], 1, abs_tol=1.0e-9)
            for r in items
        )
    ):
        raise ValueError("Invalid free-body result")
    summary = {
        "schema": SCHEMA,
        "tetraSHA256": sha256(mesh).hexdigest(),
        "nodes": n,
        "solidCells": e,
        "faces": t,
        "dofs": n * 3,
        "rigid": 6,
        "fixed": 0,
        "volumeM3": stats["meshVolume"],
        "grossKg": mass,
        "payloadKg": payload_kg,
        "center": list(center),
        "radius": radius,
        "symmetric": symmetric,
        "cgM": [stats["cg" + k] for k in "XYZ"],
        "youngGPa": young_gpa,
        "nu": nu,
        "basis": int(stats["iteration"]),
        "tolerance": tolerance,
        "modes": items,
    }
    return Modes(
        summary,
        m.read(m.raw("modal_vectors"), "d", count * 3 * n),
        m.read(m.raw("modal_masses"), "d", n),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--id", help="Catalog design or example ID")
    source.add_argument("--read", type=Path, help="Creative Mode JSON")
    source.add_argument("--tet", type=Path, help="Existing loads.tet, requires --mass-kg")
    parser.add_argument("output", type=Path)
    parser.add_argument("--grid", type=int, choices=(24, 32, 48, 64, 96), default=24)
    parser.add_argument("--mass-kg", type=float)
    parser.add_argument("--young-gpa", type=float, default=70)
    parser.add_argument("--nu", type=float, default=0.3)
    parser.add_argument("--count", type=int, default=4)
    parser.add_argument("--payload-kg", type=float, default=0)
    parser.add_argument(
        "--center", nargs=3, type=float, default=(0.5, 0, 0.5), metavar=("X", "Y", "Z")
    )
    parser.add_argument("--radius", type=float, default=0.18)
    parser.add_argument("--symmetric", action="store_true")
    parser.add_argument("--tolerance", type=float, default=1.0e-6)
    opts = parser.parse_args()
    if opts.output.exists():
        parser.error("Choose a new output folder")
    try:
        if opts.tet:
            if opts.mass_kg is None:
                parser.error("Supply --mass-kg for an existing solid")
            mesh = opts.tet.read_bytes()
            mass = opts.mass_kg
        else:
            from .paired import generate

            d = design(opts.id) if opts.id else load_input(opts.read)[1]
            mesh = generate(d, opts.grid).tetra
            mass = d["mass"] if opts.mass_kg is None else opts.mass_kg
        result = solve(
            mesh,
            mass,
            young_gpa=opts.young_gpa,
            nu=opts.nu,
            count=opts.count,
            payload_kg=opts.payload_kg,
            center=opts.center,
            radius=opts.radius,
            symmetric=opts.symmetric,
            tolerance=opts.tolerance,
        )
        with TemporaryDirectory(dir=opts.output.parent) as tmp:
            folder = Path(tmp) / "case"
            folder.mkdir()
            (folder / "loads.tet").write_bytes(mesh)
            (folder / "modes.vtk").write_bytes(result.vtk(mesh))
            text = json.dumps(result.summary, indent=2, allow_nan=False)
            (folder / "modes.json").write_text(text + "\n", encoding="utf-8")
            folder.rename(opts.output)
        print(text)
    except (ValueError, OSError, KeyError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
