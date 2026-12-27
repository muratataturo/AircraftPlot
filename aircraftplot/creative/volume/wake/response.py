"""Simultaneous actuator thrust, immersed reaction and thermal expansion."""

from __future__ import annotations

from array import array
from hashlib import sha256

import numpy as np

from .. import NodalLoad, Surface, TemperatureFrame, solve


def forces(pair, down, pull):
    n = int.from_bytes(pair.tetra[40:44], "little")
    if not (
        np.shape(down) == np.shape(pull) == (n, 3)
        and np.all(np.isfinite(down))
        and np.all(np.isfinite(pull))
    ):
        raise ValueError("Expected two finite force fields in newtons")
    return NodalLoad(
        sha256(pair.tetra).hexdigest(),
        array("d", (np.asarray(down) + np.asarray(pull)).ravel()),
    )


def material(*, law="neo", young=70.0, alpha_micro=23.0, yield_mpa=280.0):
    """Match the live solver's material controls and quasi-static ramp."""
    if not (
        law in ("neo", "finiteJ2")
        and type(young) in (int, float)
        and 1 <= young <= 220
        and type(alpha_micro) in (int, float)
        and 1 <= alpha_micro <= 60
        and type(yield_mpa) in (int, float)
        and 0.1 <= yield_mpa <= 500
    ):
        raise ValueError("Check constitutive law, modulus, expansion and yield stress")
    return {
        "law": law,
        "steps": 6 if law == "finiteJ2" else 3,
        "young": young,
        "alpha_micro": alpha_micro,
        "yield_mpa": yield_mpa,
        "hardening_gpa": 1.0,
    }


def parameters(
    p,
    *,
    law="neo",
    steps=3,
    young=70.0,
    tolerance=1.0e-7,
    alpha_micro=23.0,
    yield_mpa=280.0,
    hardening_gpa=1.0,
):
    return {
        "mode": "solid",
        "pressureGrid": "tet4",
        "gLoad": 0,
        "steps": steps,
        "tolerance": tolerance,
        "law": law,
        "youngGpa": young,
        "alphaMicro": alpha_micro,
        "yieldMpa": yield_mpa,
        "hardeningGpa": hardening_gpa,
        "support": "inertia",
        "inertiaKg": p["grossKg"],
        "payloadKg": p["packKg"],
        "payloadLayout": "pair" if p["paired"] else "single",
        "payloadXPct": p["x"] * 100,
        "payloadYPct": p["y"] * 100,
        "payloadZPct": p["z"] * 100,
        "payloadRadiusPct": p["radius"] * 100,
        "conductivity": p["conductivity"],
    }


def equilibrium(pair, selection, load, *, leg=1, heat=True, **options):
    """Use the selected battery mass, including for the cold comparison."""
    if selection.state != "ok" or not selection.history:
        raise ValueError("Select a feasible pack before applying its mass or temperature")
    history = selection.history
    p = history.summary["parameters"]
    if not (
        type(leg) is int
        and 0 <= leg < len(history.frames) - 1
        and history.summary["job"] == pair.report
    ):
        raise ValueError("Select a matching thermal field")
    if not heat and load is None:
        raise ValueError("No load selected")
    k, temp = history.frames[leg + 1]
    digest = pair.report["tetraSHA256"]
    body = Surface.load(
        pair.grid.stl, mass_kg=p["grossKg"], tetra=pair.tetra, expected_tetra=digest
    )
    frame = (
        TemperatureFrame(digest, history.trace[k]["seconds"], p["initialC"], array("d", temp))
        if heat
        else None
    )
    result = solve(body, parameters(p, **options), temperature_frame=frame, nodal_load=load)
    s = result.stats
    if not (s["minJ"] > 0 and not s["fixedNodes"] and s["relative"] <= result.inputs["tolerance"]):
        raise ValueError("Unbalanced structural solution")
    return result
