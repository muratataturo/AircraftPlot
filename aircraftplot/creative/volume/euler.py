"""Steady compressible 3D Euler flow on a user-generated or published grid.

This independently implemented solver and the browser use the same freestanding
WebAssembly. No SU2 process is needed. Viscosity, thrust and time-dependent
effects are excluded. Never interpret numerical inviscid drag as fuel burn.
"""

import argparse
import csv
import json
import math
import struct
from dataclasses import dataclass
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

from . import SCHEMA, Surface, su2
from .engine import BASE
from .settings import elastic_options, validate_volume
from .surface import DISPLACED_SCHEMA, EULER_FIELDS, EULER_METHODS, MODEL_SCHEMA, PRESSURE_SCHEMA

HEADER = struct.Struct("<8s4I5d32s")
MAGIC = b"AEROEUL1"
MAX_STEPS = 4800
COLUMNS = [
    "iteration",
    "relative",
    "absolute",
    "maximum",
    "rhoRms",
    "massError",
    "energyError",
    "momentumError",
    "pressureGap",
    "cl",
    "cd",
    "cs",
    "cmx",
    "cmy",
    "cmz",
    "maxMach",
    "minPressure",
    "deltaCL",
    "deltaCD",
    "deltaCS",
    "settled",
    "nodes",
    "edges",
    "faces",
    "cells",
    "memoryMiB",
    "maxProjectedSpeed",
    "forceX",
    "forceY",
    "forceZ",
    "maxWallCp",
    "minWallCp",
]
ROW = struct.Struct("<" + "d" * len(COLUMNS))
INTEGERS = {"iteration", "nodes", "edges", "faces", "cells"}
METHODS = ("mirror", "projected", "limited")
ERRORS = (
    "ok",
    "Invalid Euler grid or inputs",
    "Euler memory limit",
    "Invalid median dual or mesh orientation",
    "Loss of density or pressure positivity",
)


@dataclass
class Grid:
    """Unstructured tetrahedra with a matching, oriented wall in metres."""

    data: bytes
    xyz: object
    cells: object
    faces: object
    area: float
    length: float
    origin: object
    stl: bytes
    reference_xyz: object = None

    @property
    def far(self):
        import numpy as np

        return np.frombuffer(
            self.data,
            "<u4",
            offset=HEADER.size + self.xyz.nbytes + self.cells.nbytes + self.faces.nbytes,
        )

    @classmethod
    def read(cls, file):
        import numpy as np

        if isinstance(file, bytes):
            raw = file
        else:
            with Path(file).open("rb") as f:
                raw = f.read(16 * 1024**2 + 1)
        if not HEADER.size <= len(raw) <= 16 * 1024**2:
            raise ValueError("Expected an Euler grid up to 16 MiB")
        magic, n, t, b, f, area, length, x, y, z, digest = HEADER.unpack_from(raw)
        if (
            magic != MAGIC
            or not 8 <= n <= 100000
            or not 1 <= t <= 600000
            or not 4 <= b <= 150000
            or not 4 <= f < n
            or len(raw) != HEADER.size + 24 * n + 16 * t + 12 * b + 4 * f
            or not 0 < area <= 1e7
            or not 0 < length <= 1e6
        ):
            raise ValueError("Invalid Euler grid header")
        xyz = np.frombuffer(raw, "<f8", n * 3, HEADER.size).reshape(n, 3)
        ix = np.frombuffer(raw, "<u4", offset=HEADER.size + 24 * n)
        if ix.max() >= n or not np.isfinite(xyz).all():
            raise ValueError("Invalid vertex index or mesh coordinate")
        cells = ix[: 4 * t].reshape(t, 4)
        faces = ix[4 * t : 4 * t + 3 * b].reshape(b, 3)
        stl = su2.binary_stl(xyz[faces])
        if sha256(stl).digest() != digest:
            raise ValueError("Euler grid and surface do not match")
        return cls(raw, xyz, cells, faces, area, length, np.array([x, y, z]), stl)


def pack(directory):
    """Read the serial mesh created by volume.su2 prepare, with no flow solve."""
    from .aeroelastic import Mesh

    folder = Path(directory)
    cfg = su2.parameters(folder)
    g = Mesh.load(folder / "fluid.su2")
    stl = su2.binary_stl(g.xyz[g.faces])
    header = HEADER.pack(
        MAGIC,
        len(g.xyz),
        len(g.cells),
        len(g.faces),
        len(g.far),
        float(cfg["REF_AREA"]),
        float(cfg["REF_LENGTH"]),
        *(float(cfg["REF_ORIGIN_MOMENT_" + k]) for k in "XYZ"),
        sha256(stl).digest(),
    )
    raw = (
        header
        + g.xyz.astype("<f8").tobytes()
        + b"".join(a.astype("<u4").tobytes() for a in (g.cells, g.faces, g.far))
    )
    Grid.read(raw)
    return raw


@lru_cache(maxsize=1)
def _wasm():
    import wasmtime

    engine = wasmtime.Engine()
    return wasmtime, engine, wasmtime.Module.from_file(engine, BASE / "roe.wasm")


@dataclass
class Solution:
    grid: Grid
    inputs: dict
    history: list
    data: object

    @property
    def stats(self):
        return self.history[-1]

    def pressure(self):
        """Only a settled solution can be transferred to a structure."""
        if not self.stats["settled"]:
            raise ValueError("Review the unconverged Euler solution before load transfer")
        s = self.stats
        opt = self.inputs
        profile = dict(
            schema=PRESSURE_SCHEMA,
            solver="Euler 3D",
            method=EULER_METHODS[METHODS.index(opt["method"])],
            mach=opt["mach"],
            angle=opt["angle"],
            sideslip=opt["sideslip"],
            cells=s["cells"],
            iterations=s["iteration"],
            dynamicPa=su2.dynamic_pressure(opt["staticPa"], opt["mach"]),
            logRho=math.log10(max(1e-50, s["rhoRms"])),
            cp=self.data[6, self.grid.faces].ravel().tolist(),
            **{k: s[k] for k in EULER_FIELDS},
        )

        g = self.grid
        if g.reference_xyz is not None:
            import numpy as np

            # One triple per unique STL vertex in order of first appearance.
            # Include the small binary STL rounding offset in the area vectors.
            flat = g.faces.ravel()
            _, first = np.unique(flat, return_index=True)
            ids = flat[np.sort(first)]
            delta = g.xyz[ids] - g.reference_xyz[ids].astype("<f4").astype("<f8")
            profile.update(schema=DISPLACED_SCHEMA, motionM=delta.ravel().tolist())
        return profile

    def vtk(self):
        import numpy as np

        g = self.grid
        n, t = len(g.xyz), len(g.cells)
        buf = bytearray()

        def line(text):
            buf.extend((text + "\n").encode("ascii"))

        def array(a, kind=">f4"):
            buf.extend(a.astype(kind).tobytes())
            buf.extend(b"\n")

        line("# vtk DataFile Version 3.0")
        line("Creative Mode - Euler 3D - " + self.inputs["method"])
        line("BINARY\nDATASET UNSTRUCTURED_GRID")
        line(f"POINTS {n} float")
        array(g.xyz)
        line(f"CELLS {t} {5 * t}")
        array(np.column_stack((np.full(t, 4), g.cells)), ">i4")
        line(f"CELL_TYPES {t}")
        array(np.full(t, 10), ">i4")
        line(f"POINT_DATA {n}")
        for name, i in (("Cp", 0), ("Mach", 1), ("Density_ratio", 5), ("Wall_Cp", 6)):
            line("SCALARS " + name + " float 1\nLOOKUP_TABLE default")
            array(self.data[i])
        line("VECTORS Velocity_over_a_inf float")
        array(self.data[2:5].T)
        return bytes(buf)

    def write(self, directory, *, tetra=None, young_gpa=None, structure=None):
        g = self.grid
        dest = Path(directory)
        if dest.exists():
            raise ValueError("Choose a new output directory")
        record = None
        if self.stats["settled"]:
            p = self.pressure()
            body = Surface.load(
                g.stl, area_m2=g.area, expected=sha256(g.stl).hexdigest(), pressure=p, tetra=tetra
            )
            settings = {
                "mode": "coupled",
                "pressurePa": p["dynamicPa"],
                "angle": p["angle"],
                "sideslip": p["sideslip"],
                "steps": 1,
                "pressureGrid": "tet4" if tetra else "hex8",
            }
            if structure is not None:
                if not tetra:
                    raise ValueError("Mechanical coupling needs a fitted TET4 mesh")
                settings.update(elastic_options(structure))
            if young_gpa is not None:
                settings.update(law="neo", youngGpa=young_gpa)
            record = {
                "schema": MODEL_SCHEMA,
                "geometry": body.metadata(),
                "pressure": p,
                "volume": validate_volume({"schema": SCHEMA, "settings": settings}),
            }
            if tetra:
                record["tetraSha256"] = sha256(body.tetra).hexdigest()
        dest.mkdir(parents=True, exist_ok=False)
        su2.dump(dest / "report.json", {"inputs": self.inputs, "stats": self.stats})
        with (dest / "history.csv").open("w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=COLUMNS)
            w.writeheader()
            w.writerows(self.history)
        (dest / "flow.vtk").write_bytes(self.vtk())
        if record:
            (dest / "loads.stl").write_bytes(g.stl)
            su2.dump(dest / "loads.json", record)
            if tetra:
                (dest / "loads.tet").write_bytes(body.tetra)


def solve(
    grid,
    *,
    mach=0.35,
    angle=5,
    sideslip=0,
    static_pa=101325,
    method="mirror",
    limit=MAX_STEPS,
    progress=None,
):
    """Advance in pseudo-time. No physical time or dynamic response is implied."""
    import numpy as np

    if (
        not 0.2 <= mach <= 0.95
        or not -15 <= angle <= 15
        or not -10 <= sideslip <= 10
        or not 1000 <= static_pa <= 130000
        or method not in METHODS
        or type(limit) is not int
        or not 1 <= limit <= MAX_STEPS
    ):
        raise ValueError("Check Euler freestream conditions, scheme and iteration cap")
    if not isinstance(grid, Grid):
        grid = Grid.read(grid)
    wt, engine, module = _wasm()
    store = wt.Store(engine)
    store.set_limits(memory_size=192 * 1048576)
    api = wt.Instance(store, module, []).exports(store)
    mem = api["memory"]

    def check(fn, *args):
        err = api[fn](store, *args)
        if err:
            raise ValueError(ERRORS[err])

    address = api["input"](store, len(grid.data))
    if not address:
        raise ValueError("Invalid Euler grid size")
    mem.write(store, grid.data, address)
    check("setup")
    info = api["metrics"](store)
    a, b = map(math.radians, (angle, sideslip))
    check(
        "start",
        mach * math.cos(a) * math.cos(b),
        mach * math.sin(b),
        mach * math.sin(a) * math.cos(b),
        METHODS.index(method),
    )
    history = []
    while len(history) < limit:
        check("advance", 1)
        values = ROW.unpack(mem.read(store, info, info + ROW.size))
        if not all(math.isfinite(v) for v in values):
            raise ValueError("Non-finite flow residual")
        s = dict(zip(COLUMNS, values, strict=True))
        for key in INTEGERS:
            s[key] = int(s[key])
        s["settled"] = bool(s["settled"])
        history.append(s)
        if progress and (s["iteration"] % 50 == 0 or s["settled"]):
            progress(s)
        if s["settled"]:
            break
    offset = api["fields"](store)
    if not offset:
        raise ValueError("No Euler solution")
    fields = np.frombuffer(mem.read(store, offset, offset + len(grid.xyz) * 7 * 8), "<f8").reshape(
        7, -1
    )
    # Independent integration on ordered wall triangles catches changes to
    # node order, moment reference, sign and normalization.
    face = grid.faces
    cf = su2.coefficients(grid.xyz[face], fields[6, face], grid.area, grid.length, grid.origin)
    if not np.allclose(
        cf,
        [s[k] for k in ("forceX", "forceY", "forceZ", "cmx", "cmy", "cmz")],
        atol=1e-9,
        rtol=1e-10,
    ):
        raise ValueError("Wall pressure integral does not match the dual-volume forces")
    return Solution(
        grid,
        {
            "mach": mach,
            "angle": angle,
            "sideslip": sideslip,
            "staticPa": static_pa,
            "method": method,
            "gridSHA256": sha256(grid.data).hexdigest(),
            "kernelSHA256": sha256((BASE / "roe.wasm").read_bytes()).hexdigest(),
        },
        history,
        fields,
    )


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    actions = p.add_subparsers(dest="command", required=True)
    make = actions.add_parser(
        "pack", help="Use the fluid grid and body order from a generated SU2 case"
    )
    make.add_argument("directory", type=Path)
    make.add_argument("output", type=Path)
    run = actions.add_parser("run", help="Solve a whole exterior flow and export wall loads")
    run.add_argument("grid", type=Path)
    run.add_argument("output", type=Path)
    run.add_argument("--method", choices=METHODS, default="mirror")
    run.add_argument("--mach", type=float, default=0.35)
    run.add_argument("--angle", type=float, default=5)
    run.add_argument("--sideslip", type=float, default=0)
    run.add_argument("--static-pa", type=float, default=101325)
    run.add_argument("--tetra", type=Path, help="Optional conforming solid for this wall")
    a = p.parse_args(argv)
    try:
        if a.output.exists():
            raise ValueError("Choose a new output path")
        if a.command == "pack":
            data = pack(a.directory)
            a.output.write_bytes(data)
            print("Euler grid", len(data), "bytes", sha256(data).hexdigest())
            return

        def progress(s):
            print(
                f"{s['iteration']:4d}  RMS / initial {s['relative']:.3g}  "
                f"CL {s['cl']:.7f}  CD {s['cd']:.7f}",
                flush=True,
            )

        solution = solve(
            a.grid,
            mach=a.mach,
            angle=a.angle,
            sideslip=a.sideslip,
            method=a.method,
            static_pa=a.static_pa,
            progress=progress,
        )
        solution.write(a.output, tetra=a.tetra)
        print(json.dumps(solution.stats, indent=2, allow_nan=False))
        if not solution.stats["settled"]:
            p.error("Unconverged flow. History and VTK retained. No loads were exported.")
    except ImportError as exc:
        p.error(f"Install the optional numerical dependencies. {exc}")
    except (ValueError, KeyError, IndexError, TypeError, OSError, StopIteration) as exc:
        p.error(str(exc))


if __name__ == "__main__":
    main()
