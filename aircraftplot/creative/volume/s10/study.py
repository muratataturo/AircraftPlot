"""Reproducible S10 load sequence and access to the public observations."""

import json
from hashlib import sha256

import numpy as np

from .equilibrium import StepError
from .structure import DATA

MEASUREMENTS = "d0d8518a46c114138a85b4108edde9df26ebfb62fe63b5cbd07b17c396144f61"


def measurements():
    raw = (DATA / "measurements.json").read_bytes()
    if sha256(raw).hexdigest() != MEASUREMENTS:
        raise ValueError("Unexpected S10 observations")
    return json.loads(raw)


def sweep(system, rows, *, chord=10, progress=None, restart=None):
    """Follow increasing pressure at each nominal angle on the 24 × 4 mesh.

    Use the resulting displacement to start each full-grid solve. Keep the
    coarse and refined solutions independent once a predictor is available.
    Only converged, balanced equilibria can be passed to the next stage.
    """
    initial = None
    group = None
    previous = 0.0
    for row in rows:
        angle, pressure = row["alphaDeg"], row["qPa"]
        if group != row["nominalDeg"]:
            group = row["nominalDeg"]
            previous = 0.0
            initial = None
        if previous >= pressure:
            raise ValueError("Specify strictly increasing pressure per incidence")

        def trace(mesh, case=row["id"]):
            return (lambda step: progress(case, mesh, step)) if progress else None

        if restart:
            resumed = restart(row, chord)
            if resumed is not None:
                initial = resumed
                previous = pressure
                continue

        def advance(q, pa, pb, depth, angle=angle, trace=trace):
            try:
                return system.solve(angle, pb, chord=4, initial=q, progress=trace(4)), []
            except StepError:
                if depth == 0:
                    raise
            mid = (pa + pb) / 2
            a, x = advance(q, pa, mid, depth - 1)
            b, y = advance(a.q, mid, pb, depth - 1)
            return b, [*x, a.summary, *y]

        coarse, intermediate = advance(initial, previous, pressure, 3)
        refined = (
            coarse
            if chord == 4
            else system.solve(angle, pressure, initial=coarse.q, chord=chord, progress=trace(chord))
        )
        if not np.isfinite(refined.u).all():
            raise ValueError("Invalid displacement")
        initial = coarse.q
        previous = pressure
        yield row, coarse, refined, intermediate
