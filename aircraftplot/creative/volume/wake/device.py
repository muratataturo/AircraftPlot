"""Evaluate the browser's bounded full-domain discretization under Wasmtime."""

from __future__ import annotations

from functools import lru_cache

import numpy as np

from ..engine import BASE


@lru_cache(maxsize=1)
def _module():
    import wasmtime as wt

    engine = wt.Engine()
    return wt, engine, wt.Module.from_file(engine, BASE / "actuator.wasm")


def run(grid, diameter, settings, body=None):
    if grid.quarter or (body is not None and body.mesh != grid):
        raise ValueError("A full matching domain is required")
    wt, engine, mod = _module()
    store = wt.Store(engine)
    store.set_limits(memory_size=64 * 1024**2)
    api = wt.Instance(store, mod, []).exports(store)
    memory = api["memory"]

    def call(key, *args):
        code = api[key](store, *args)
        if code < 0:
            raise ValueError(f"Device solver stopped at {key} with code {code}")
        return code

    def view(ptr, shape):
        size = int(np.prod(shape)) * 8
        if not ptr or ptr + size > memory.data_len(store):
            raise ValueError("Missing device output")
        return np.frombuffer(memory.read(store, ptr, ptr + size), dtype="<f8").reshape(shape)

    count, penalty = 0, 60
    if body is not None:
        count, penalty = len(body.points), body.penalty
        if count > 55000 or body.plan.ratio != diameter:
            raise ValueError("Check the airframe or disk geometry")
        vertices = np.column_stack((body.points, body.volume))
        memory.write(store, vertices.astype("<f8").tobytes(), call("coordinates"))
    w, _, depth = grid.shape
    inlet = round(grid.upstream * grid.per_length)
    call(
        "start",
        grid.per_length,
        w // 2,
        inlet,
        depth - inlet,
        float(diameter),
        *map(
            float,
            (
                settings.viscosity,
                settings.upwind,
                settings.safety,
                settings.time,
                settings.mean,
                settings.ramp,
                penalty,
            ),
        ),
        count,
    )
    while not call("run", 1000):
        pass

    def vector(i, k):
        shape = tuple(n + int(i == a) for a, n in enumerate(grid.shape))
        return view(call("field", k), shape)

    return {
        "velocity": tuple(vector(a, a) for a in range(3)),
        "pressure": view(call("field", 3), grid.shape),
        "last": tuple(vector(a, 5 + a) for a in range(3)),
        "source": vector(2, 8),
        "reactions": view(call("field", 4), (count, 3)),
        "summary": view(call("stats"), (22,)),
    }
