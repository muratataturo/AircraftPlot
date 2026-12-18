"""Create matching Euler and structural tetrahedra from an edited design or STL.

Uses the browser WebAssembly mesher and deliberately coarse conceptual geometry.
Rebuild at more than one resolution. Sampling and occupancy can merge distinct
parts, thicken very thin wings, fill voids and change the local loading.
"""

import argparse
import json
import struct
from dataclasses import dataclass
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

from .. import design
from ..engineering.__main__ import load_input
from . import SolverError, Surface, euler, su2
from .engine import BASE, Kernel, facets
from .surface import UNITS

LEVELS = (24, 32, 48, 64, 96)
REFERENCE = 192
ERRORS = (
    "",
    "Invalid mask or pitch",
    "Use a coarser paired grid. The browser grid limit was reached",
    "Flat or badly distorted tetrahedron. Try another resolution or centre the geometry",
    "Nonconforming transition in the adaptive grid",
    "The air and structure did not close the domain",
)


@lru_cache(maxsize=1)
def _binary():
    import wasmtime

    engine = wasmtime.Engine()
    return wasmtime, engine, wasmtime.Module.from_file(engine, BASE / "paired.wasm")


@dataclass(frozen=True)
class Pair:
    grid: euler.Grid
    tetra: bytes
    report: dict

    def write(self, directory):
        destination = Path(directory)
        destination.mkdir(parents=True, exist_ok=False)
        for name, data in (
            ("body.eg3", self.grid.data),
            ("loads.stl", self.grid.stl),
            ("loads.tet", self.tetra),
        ):
            (destination / name).write_bytes(data)
        su2.dump(destination / "mesh.json", self.report)


def _outer(grid):
    """Recover the external boundary from the tetrahedra at the farfield."""
    import numpy as np

    far = np.zeros(len(grid.xyz), dtype=bool)
    far[grid.far] = True
    cells = grid.cells[far[grid.cells].sum(axis=1) >= 3]
    # Outward faces of positive-volume tetrahedra. Keep single occurrences.
    faces = cells[:, [[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]]].reshape(-1, 3)
    faces = faces[far[faces].all(axis=1)]
    _, first, count = np.unique(
        np.sort(faces, axis=1), axis=0, return_index=True, return_counts=True
    )
    outer = faces[first[count == 1]]
    if (count > 2).any() or not np.array_equal(np.unique(outer), grid.far):
        raise ValueError("Inconsistent farfield boundary")
    return su2.oriented(grid.xyz, outer)[0]


def export_su2(grid, directory, *, mach=0.35, angle=5, sideslip=0, static_pa=101325.0):
    """Create a serial SU2 Euler comparison case, preserving wall and element order."""
    import numpy as np

    if not (
        0.2 <= mach <= 0.95
        and -15 <= angle <= 15
        and -10 <= sideslip <= 10
        and 1000 <= static_pa <= 130000
    ):
        raise ValueError("Check freestream conditions")
    outer = _outer(grid)
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=False)
    text = su2.configuration(
        mach, angle, sideslip, static_pa, 288.15, grid.origin, grid.length, grid.area, False
    )
    text = text.replace("ITER= 500\n", "ITER= 3000\n").replace(
        "( SURFACE_CSV, SURFACE_PARAVIEW, PARAVIEW )", "( SURFACE_CSV )"
    )
    (directory / "wing.cfg").write_text(text, encoding="ascii")
    with (directory / "fluid.su2").open("w", encoding="ascii") as f:
        f.write(f"NDIME= 3\nNELEM= {len(grid.cells)}\n")
        np.savetxt(f, grid.cells, fmt="10 %d %d %d %d")
        f.write(f"NPOIN= {len(grid.xyz)}\n")
        np.savetxt(
            f, np.column_stack((grid.xyz, np.arange(len(grid.xyz)))), fmt="%.17g %.17g %.17g %d"
        )
        f.write("NMARK= 2\n")
        for tag, faces in (("body", grid.faces), ("farfield", outer)):
            f.write(f"MARKER_TAG= {tag}\nMARKER_ELEMS= {len(faces)}\n")
            np.savetxt(f, faces, fmt="5 %d %d %d")
    if euler.pack(directory) != grid.data:
        raise ValueError("Round trip through the SU2 mesh changed the geometry")


def _sample(tri, resolution):
    m = Kernel(160)
    data = m.mesh(tri, resolution, 0)
    if data["components"] != 1:
        raise ValueError(
            f"Disconnected components on the {resolution}-cell grid. Join the parts before solving."
        )
    raw = m.read(data["ptrMask"], "B", int(data["gridCells"])).tobytes()
    return data, raw


def _dimensions(a):
    return tuple(int(a[k]) for k in ("nx", "ny", "nz"))


def generate(body, resolution=32, *, scale=8):
    """Build a new grid. A Surface supplies only its triangles and reference area."""
    import numpy as np

    if type(resolution) is not int or resolution not in LEVELS:
        raise ValueError(f"Choose one of {LEVELS} for the grid")
    if type(scale) is not int or scale not in (4, 8, 16):
        raise ValueError("The farfield scale must be 4, 8 or 16")
    if isinstance(body, Surface):
        tri, area = body.triangles, body.area_m2
    else:
        tri, area = facets(body), body["area"]
    if not 0 < area <= 1e7:
        raise ValueError("Provide a positive reference area in square metres")
    a, coarse = _sample(tri, resolution)
    fine, reference = _sample(tri, REFERENCE)
    wt, engine, binary = _binary()
    store = wt.Store(engine)
    store.set_limits(memory_size=96 * 1024**2)
    api = wt.Instance(store, binary, []).exports(store)
    memory = api["memory"]

    def read(ptr, size):
        return bytes(memory.read(store, int(ptr), int(ptr) + size))

    for entry, raw in (("input", coarse), ("samples", reference)):
        memory.write(store, raw, api[entry](store))
    if api["source"](store, *_dimensions(fine), REFERENCE // resolution):
        raise ValueError("Invalid subcell sample dimensions")
    error = api["generate"](store, *_dimensions(a), a["h"], a["x0"], a["y0"], a["z0"], scale)
    if error:
        raise ValueError(ERRORS[error])
    data = struct.unpack("<26d", read(api["metrics"](store), 26 * 8))
    n, t, b, f, q, c = map(int, data[:6])
    xyz = read(data[6], 24 * n)
    face = read(data[8], 12 * b)
    wall = np.frombuffer(xyz, dtype="<f8").reshape(-1, 3)[
        np.frombuffer(face, dtype="<u4").reshape(-1, 3)
    ]
    solid = read(data[10], 24 * q)
    boundary = read(data[12], 12 * b)
    matching = np.frombuffer(solid, dtype="<f8").reshape(-1, 3)[
        np.frombuffer(boundary, dtype="<u4").reshape(-1, 3)
    ]
    if not np.array_equal(wall, matching):
        raise ValueError("The solid and fluid do not share the wall")
    stl = su2.binary_stl(wall)
    digest = sha256(stl).digest()
    reference_point = [a["refX"], a["refY"], a["refZ"]]
    raw = euler.HEADER.pack(euler.MAGIC, n, t, b, f, area, a["extent"], *reference_point, digest)
    raw += xyz + read(data[7], 16 * t) + face + read(data[9], 4 * f)
    grid = euler.Grid.read(raw)
    faces, volume = su2.oriented(grid.xyz, grid.faces)
    if not np.array_equal(faces, grid.faces) or abs(volume / data[14] - 1) > 1e-8:
        raise ValueError("Wrong orientation or volume on the paired wall")
    tetra = (
        struct.pack("<8s32s4I", b"AEROTET1", digest, q, c, b, 1)
        + solid
        + read(data[11], 16 * c)
        + boundary
    )
    report = {
        "schema": "aero-grid-pair/1",
        "resolution": resolution,
        "referenceResolution": REFERENCE,
        "pitchM": a["h"],
        "areaM2": area,
        "lengthM": a["extent"],
        "momentCenterM": reference_point,
        "domainScale": scale,
        "halfWidthM": data[22] * a["h"],
        "fluidNodes": n,
        "fluidCells": t,
        "skinFaces": b,
        "farNodes": f,
        "solidNodes": q,
        "solidCells": c,
        "fluidVolumeM3": data[13],
        "solidVolumeM3": data[14],
        "boxVolumeM3": data[15],
        "volumeError": data[16],
        "fluidQualityMin": data[17],
        "solidQualityMin": data[18],
        "fluidQualityMean": data[19],
        "solidQualityMean": data[20],
        "leaves": int(data[21]),
        "coarseVoxels": int(data[23]),
        "smoothingSteps": int(data[24]),
        "initialVolumeM3": data[25],
        "referenceVolumeM3": fine["meshVolume"],
        "volumeDifferencePct": 100 * (data[14] / fine["meshVolume"] - 1),
        "gridSHA256": sha256(raw).hexdigest(),
        "stlSHA256": digest.hex(),
        "tetraSHA256": sha256(tetra).hexdigest(),
        "maskSHA256": sha256(coarse).hexdigest(),
        "referenceSHA256": sha256(reference).hexdigest(),
    }
    return Pair(grid, tetra, report)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "output", type=Path, help="New directory for the three input files and mesh report"
    )
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument("--key", help="Creative Mode aircraft key")
    inputs.add_argument("--read", type=Path, help="Saved aero-design/1 JSON")
    inputs.add_argument("--stl", type=Path, help="Closed surface. Provide --area-m2")
    parser.add_argument("--area-m2", type=float)
    parser.add_argument("--unit", choices=tuple(UNITS))
    parser.add_argument("--grid", type=int, choices=LEVELS, default=32)
    parser.add_argument("--scale", type=int, choices=(4, 8, 16), default=8)
    parser.add_argument(
        "--su2", action="store_true", help="Also prepare M=0.35, alpha=5, beta=0 in su2/"
    )
    args = parser.parse_args()
    try:
        if args.stl:
            body = Surface.load(args.stl, unit=args.unit or "m", area_m2=args.area_m2 or 0)
        else:
            if args.unit or args.area_m2 is not None:
                parser.error("Specify --unit or --area-m2 only for an STL")
            body = load_input(args.read)[1] if args.read else design(args.key)
        pair = generate(body, args.grid, scale=args.scale)
        pair.write(args.output)
        if args.su2:
            export_su2(pair.grid, args.output / "su2")
        print(json.dumps(pair.report, indent=2, allow_nan=False))
    except ImportError:
        parser.error("Install the euler extra to use the paired grid generator.")
    except (SolverError, ValueError, TypeError, KeyError, OSError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
