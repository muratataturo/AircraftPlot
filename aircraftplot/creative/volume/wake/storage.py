"""Store staggered fields without conversion or pickles for later sampling."""

import json
from dataclasses import asdict
from pathlib import Path

import numpy as np

from .mac import Mesh, divergence, integral
from .solver import Field, Settings, disks


def write(path, field: Field, settings: Settings, diameter: float):
    path = Path(path)
    path.mkdir(parents=True, exist_ok=False)
    arrays = {"pressure": field.pressure, "source": field.source}
    for key, values in (("v", field.velocity), ("last", field.last)):
        arrays.update({key + str(j): a for j, a in enumerate(values)})
    np.savez(path / "staggered.npz", **arrays)
    info = {
        "mesh": asdict(field.mesh),
        "settings": asdict(settings),
        "diameter": diameter,
        "summary": field.summary,
        "history": field.history,
    }
    (path / "field.json").write_text(
        json.dumps(info, indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )


def read(path):
    path = Path(path)
    j = json.loads((path / "field.json").read_text("utf-8"))
    mesh = Mesh(**j["mesh"])
    with np.load(path / "staggered.npz", allow_pickle=False) as data:

        def vectors(key):
            return tuple(data[key + str(i)] for i in range(3))

        f = Field(
            mesh,
            vectors("v"),
            data["pressure"],
            data["source"],
            j["history"],
            j["summary"],
            vectors("last"),
        )
    shapes = [tuple(n + int(i == j) for j, n in enumerate(mesh.shape)) for i in range(3)]
    if (
        any(
            v.shape != shape
            for g in (f.velocity, f.last)
            for v, shape in zip(g, shapes, strict=True)
        )
        or f.pressure.shape != mesh.shape
        or f.source.shape != f.velocity[2].shape
    ):
        raise ValueError("Staggered field dimensions disagree")
    cfg = Settings(**j["settings"])
    diameter = j["diameter"]
    s = f.summary
    if (
        not all(
            v.dtype.kind == "f" and np.isfinite(v).all()
            for v in (*f.velocity, *f.last, f.pressure, f.source)
        )
        or not all(np.isfinite(v) for v in s.values())
        or not np.allclose(f.source, disks(mesh, diameter), atol=1e-12, rtol=1e-13)
        or not np.isclose(s["t"], cfg.time, rtol=0, atol=2e-12)
        or not f.history
        or f.history[-1]["step"] != s["steps"]
        or f.history[-1]["t"] != s["t"]
        or max(float(np.max(abs(divergence(g, mesh.h)))) for g in (f.velocity, f.last)) > 1e-8
    ):
        raise ValueError("Invalid staggered wake state")
    thrust = integral(f.source, 2, mesh.h) * mesh.copies
    speed = integral(f.velocity[2] * f.source, 2, mesh.h) * mesh.copies / thrust
    momentum = integral(f.last[2], 2, mesh.h) * mesh.copies
    if (
        abs(s["prescribed"] - thrust) > 1e-11
        or abs(s["diskSpeed"] - speed) > 1e-11
        or abs(momentum - s["endMomentum"]) > 1e-8
        or abs(momentum + s["bodyImpulse"] + s["outgoingImpulse"] - s["appliedImpulse"]) > 1e-8
    ):
        raise ValueError("Cached thrust, power or momentum mismatch")
    return f, cfg, diameter
