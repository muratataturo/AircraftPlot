"""Link the mean immersed flow to the hover power profile and a TET4 solid."""

from __future__ import annotations

from dataclasses import asdict
from hashlib import sha256

from ... import analyze, engineering, validate
from ...rotor import RHO, pack_options
from .. import paired
from ..hybrid import sizing
from .immersed import Immersed, Plan, trimmed
from .mac import Mesh
from .solver import Settings, solve

FRAME_GRID = Mesh(12, 1.75, 1.5, 4.5, False)
FRAME_TIME = Settings(time=18, mean=3)


def frame(
    d,
    grid=FRAME_GRID,
    settings=FRAME_TIME,
    *,
    resolution=24,
    penalty=60.0,
    callback=None,
):
    d = validate(d)
    plan = Plan.of(d)
    if settings.mean + settings.ramp > settings.time:
        raise ValueError("Complete the thrust ramp before averaging airframe loads")
    pair = paired.generate(d, resolution, scale=8)
    body = Immersed(grid, plan, pair.tetra, penalty=penalty)
    result = solve(grid, plan.ratio, settings, solid=body, callback=callback)
    return pair, body, result


def demand(balance, *, factor=0.72, efficiency=0.80):
    """One sensitivity model for replacing only the ideal induced term.

    Keep the residual shaft loss of the reference hover case fixed in watts.
    FM does not independently measure that loss. Treat this calculation as
    a comparison of assumed power budgets, not a motor or endurance model.
    """
    if not (0 < factor <= 1.0 and 0 < efficiency <= 1.0):
        raise ValueError("Use a figure of merit and efficiency in (0,1]")
    ideal = balance["idealPowerW"]
    loss = ideal * (1 / factor - 1.0)
    return {
        "referenceFM": factor,
        "driveEfficiency": efficiency,
        "baselineW": ideal / (factor * efficiency),
        "assumedLossW": loss,
        "adjustedW": (balance["diskPowerW"] + loss) / efficiency,
    }


def profile(watts, cell="compact", *, minutes=5.0, ambient=15.0):
    options = pack_options()
    if cell not in options:
        raise ValueError("Select a standard or compact cell")
    inputs = {**options[cell], "profile": "manual", "cooldownMin": 10}
    return engineering.study(
        inputs,
        [{"minutes": minutes / 2, "powerKw": watts / 1000, "ambientC": ambient} for _ in range(2)],
    )


def setup(d, pair, body, field):
    """Include mass simplifications and the discrete coupling diagnostics."""
    digest = sha256(pair.tetra).hexdigest()
    if (
        digest != pair.report["tetraSHA256"]
        or digest != body.tetraSHA256
        or Plan.of(d) != body.plan
    ):
        raise ValueError(
            "Use the same design and structural mesh for the flow and thermal response"
        )
    density = RHO if d["alt"] == 0 else analyze(d)["rho"]
    balance, down, pull = trimmed(body, field, density)
    settings = demand(balance, factor=d["fm"], efficiency=d["eta"])
    return (
        {
            "tetraSHA256": digest,
            "plan": asdict(body.plan),
            "flow": field.summary,
            "balance": balance,
            "power": settings,
        },
        down,
        pull,
    )


def select(pair, key, d, info, cell="compact"):
    altitude = 6356766 * d["alt"] / (6356766 + d["alt"])
    ambient = 15 - 0.0065 * min(11000, altitude)
    cfg = profile(info["power"]["adjustedW"], cell, minutes=d["minutes"], ambient=ambient)
    result = sizing.select(pair, key, d, cfg)
    return cfg, result
