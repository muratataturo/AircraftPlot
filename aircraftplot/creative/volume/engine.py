"""WebAssembly bindings for the full airframe study. No files or WASI in the guest."""

import atexit
import re
import sys
from array import array
from functools import lru_cache
from pathlib import Path

from .. import validate
from ..loft import surfaces

BASE = Path(__file__).resolve().parent
PARTS = [
    "cabin",
    "main_wing",
    "upper_wing",
    "hori_wing",
    "vert_wing",
    "engine",
    "arm",
    "strut",
    "gear",
    "cockpit",
    "propeller",
]
NAMES = re.findall(r"^VALUE\((\w+)\)", (BASE / "values.def").read_text(), re.MULTILINE)
ERRORS = [
    "ok",
    "invalid solver settings",
    "memory budget exceeded, reduce resolution or margin",
    "no volume in grid",
    "separate solid regions, check geometry or resolution",
    "insufficient support",
    "zero load",
    "non-positive tangent stiffness",
    "inverted deformation gradient",
    "line search failed",
    "Newton iteration limit",
    "unstable lattice state, reduce Reynolds number",
    "no pressure field",
    "grid or factorization too large, reduce resolution",
    "no cells match the selected heat source",
    "thermal equilibrium not reached",
    "temperature outside model range, reduce heat or improve cooling",
    "added mass requires at least four nodes per region, move the centre or increase its radius",
    "total mass must be greater than the skin and payload masses together",
    "modal subspace limit reached before all eigenpairs converged",
]


class SolverError(ValueError):
    """A numerical stop. Inspect code and info rather than trusting an unfinished field."""

    def __init__(self, code, info=None):
        self.code = code
        self.info = info or {}
        super().__init__(ERRORS[-code] if 0 <= -code < len(ERRORS) else f"Solver status {code}")


def facets(design, blades=False):
    """Flatten closed strips, using one part identifier per triangle."""
    data = array("d")
    for part, _mat, _side, xyz, ids in surfaces(validate(design), True, True):
        tag = PARTS.index(part) + 1
        if part == "propeller" and not blades:
            continue
        for i in range(0, len(ids), 3):
            for index in ids[i : i + 3]:
                data.extend(xyz[index * 3 : index * 3 + 3])
            data.append(tag)
    return data


@lru_cache(maxsize=7)
def compiled_module(name):
    """Share compiled code only. Every solve still gets its own Wasmtime store."""
    if name not in ("kernel", "modes", "quadratic", "nodal", "paired", "roe", "actuator"):
        raise ValueError("Unknown simulation kernel")
    try:
        import wasmtime
    except ImportError as e:
        raise ImportError(
            "Install wasmtime (or the project's volume extra) to run full airframe analyses."
        ) from e
    engine = wasmtime.Engine()
    return wasmtime, engine, wasmtime.Module.from_file(engine, BASE / (name + ".wasm"))


# Drop native handles while Wasmtime's FFI deletion functions are still bound.
# A module-global cache otherwise survives into Python's finalisation order.
atexit.register(compiled_module.cache_clear)


def little(a):
    if sys.byteorder != "little":
        a.byteswap()
    return a


class Kernel:
    """One instance owns the complete simulation and its memory."""

    def __init__(self, budget=384, *, binary="kernel"):
        if binary not in ("kernel", "modes", "quadratic", "nodal"):
            raise ValueError("Unknown solid kernel")
        wt, engine, module = compiled_module(binary)
        self.store = wt.Store(engine)
        self.store.set_limits(memory_size=budget * 1048576)
        self.exports = wt.Instance(self.store, module, []).exports(self.store)
        self.memory = self.exports["memory"]
        self.header = self.raw("reset", budget)

    def raw(self, name, *args):
        fn = self.exports[name]
        params = fn.type(self.store).params
        values = [float(a) if str(ty) == "f64" else a for a, ty in zip(args, params, strict=True)]
        return fn(self.store, *values)

    def call(self, name, *args):
        code = self.raw(name, *args)
        if code < 0:
            raise SolverError(code, self.info())
        return code

    def tetra_mesh(self, mesh):
        import struct

        n, e, t = struct.unpack_from("<3I", mesh, 40)
        ptr = self.raw("reserve", len(mesh))
        if not ptr:
            raise SolverError(-2)
        self.memory.write(self.store, mesh, ptr)
        self.call("tetra_mesh", ptr + 56, n, ptr + 56 + 24 * n, e, ptr + 56 + 24 * n + 16 * e, t)

    def read(self, ptr, kind, count):
        items = array(kind)
        start = int(ptr)
        stop = start + items.itemsize * int(count)
        if start <= 0 or stop > self.memory.data_len(self.store):
            raise ValueError("Field is unavailable")
        items.frombytes(self.memory.read(self.store, start, stop))
        return little(items)

    def info(self):
        return dict(zip(NAMES, self.read(self.header, "d", len(NAMES)), strict=True))

    def doubles(self, values):
        data = array("d", values)
        ptr = self.raw("reserve", len(data) * 8)
        if not ptr:
            raise SolverError(-2)
        self.memory.write(self.store, little(data).tobytes(), ptr)
        return ptr

    def mesh(self, triangles, resolution, margin):
        if not triangles or len(triangles) % 10:
            raise ValueError("Expected triangles with part numbers")
        ptr = self.doubles(triangles)
        self.call("mesh", ptr, len(triangles) // 10, resolution, margin)
        return self.info()
