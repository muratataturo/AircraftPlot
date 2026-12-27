"""Battery-to-airframe transients on a job's original 3D TET4 solid.

The total per-cell UA is used here as an effective contact with the structure,
not as a simultaneous direct path to ambient. Lumped active cells, distributed
pack housing and a volume-weighted airframe share the specified gross mass.
"""

import csv
import json
import math
import struct
from dataclasses import asdict, dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from ..engine import Kernel
from ..settings import settings
from . import mission

SCHEMA = "aero-pack-transient/1"
COLUMNS = (
    "seconds",
    "minC",
    "maxC",
    "meanC",
    "cellC",
    "contactC",
    "inputW",
    "toBodyW",
    "toAirW",
    "generatedJ",
    "transferredJ",
    "rejectedJ",
    "cellStoredJ",
    "bodyStoredJ",
    "imbalanceJ",
    "maxResidual",
    "iterations",
)


@dataclass(frozen=True)
class Boundary:
    dt: float = 5
    film: float = 25
    conductivity: float = 150
    contactW: float | None = None
    payloadLayout: str = "single"
    payloadXPct: float = 42
    payloadYPct: float = 0
    payloadZPct: float = 50
    payloadRadiusPct: float = 12
    startup: int = 1

    def __post_init__(self):
        options = asdict(self)
        options.pop("dt")
        options.pop("startup")
        if type(self.startup) is not int or not 1 <= self.startup <= 128:
            raise ValueError("Choose 1 to 128 subdivisions for each first step")
        options.pop("contactW")
        if self.film == 0:
            # Exact adiabatic test, allowed only for the transient problem.
            options.pop("film")
        settings(options)
        if type(self.dt) not in (int, float) or not 0.01 <= self.dt <= 60:
            raise ValueError("Choose a maximum time step between 0.01 and 60 s")
        if self.contactW is not None and (
            type(self.contactW) not in (int, float) or not 0 <= self.contactW <= 1e9
        ):
            raise ValueError("Choose a contact UA between 0 and 1e9 W/K")


def parameters(battery, bc):
    if battery.get("state") != "ok" or not battery.get("legs") or not battery.get("thermal"):
        raise ValueError(
            "Regenerate a cruise report with a feasible battery and thermal properties"
        )
    c, p = battery["thermal"], battery["pack"]
    if (
        type(p["cells"]) is not int
        or not p["cells"] == p["series"] * p["parallel"]
        or not 0 < p["cells"] <= 1e10
    ):
        raise ValueError("Check cell count")
    ua = c["cellUA"] * p["cells"] if bc.contactW is None else bc.contactW
    cells = p["cells"] * c["cellGrams"] / 1000
    if math.isclose(p["kg"], cells, rel_tol=1e-12):
        cells = p["kg"]
    values = {
        "grossKg": battery["grossKg"],
        "packKg": p["kg"],
        "cellKg": cells,
        "specificHeat": c["specificHeat"],
        "cellCp": c["cellCp"],
        "contactW": ua,
        "film": bc.film,
        "conductivity": bc.conductivity,
        "initialC": c["initialC"],
        "paired": int(bc.payloadLayout == "pair"),
        "x": bc.payloadXPct / 100,
        "y": bc.payloadYPct / 100,
        "z": bc.payloadZPct / 100,
        "radius": bc.payloadRadiusPct / 100,
    }
    if (
        not all(type(v) in (int, float) and math.isfinite(v) for v in values.values())
        or not 0 < cells <= p["kg"] < battery["grossKg"]
    ):
        raise ValueError("Check thermal inputs and gross mass")
    return values


def splits(count, startup):
    """Subdivisions for the leading coarse intervals only, with bounded step growth."""
    if type(startup) is not int or not 1 <= startup <= 128:
        raise ValueError("Use 1 to 128 initial subdivisions")
    early = []
    while len(early) < count and startup > 1:
        early.append(startup)
        startup = (startup + 1) // 2
    return early


def schedule(battery, dt, startup=1):
    result = []
    total = 0
    for i, leg in enumerate(battery["legs"]):
        seconds = leg["minutes"] * 60
        if (
            leg["index"] != i
            or not 0 < seconds <= 1e8
            or not 0 <= leg["lossKw"] <= 1e6
            or not -160 <= leg["ambientC"] <= 600
        ):
            raise ValueError("Invalid leg in power report")
        count = math.ceil(seconds / dt)
        result.append((count, seconds / count, leg["lossKw"] * 1000, leg["ambientC"]))
        total += count + sum(n - 1 for n in splits(count, startup))
    if len(result) > 128 or not 1 <= total <= 20000:
        raise ValueError(
            "Limit of 128 segments and 20,000 steps. Increase --dt or shorten the mission"
        )
    loss = sum(n * dt * w for n, dt, w, _ in result) / 3.6e6
    if not math.isclose(loss, battery["pack"]["lossKwh"], abs_tol=1e-9):
        raise ValueError("Energy loss differs from the power report")
    return result


@dataclass
class Solution:
    summary: dict
    trace: list
    frames: list
    contact: np.ndarray


def simulate(job, report, bc=Boundary(), *, progress=None):
    if (
        report["schema"] != mission.SCHEMA
        or report["job"] != job.metadata
        or report["state"] != job.conditions.scales
    ):
        raise ValueError("Use the same job and power report")
    return _solve(job.tetra, job.metadata, report["design"], report["battery"], bc, progress)


def on_pair(pair, key, battery, bc=Boundary(), *, progress=None):
    """No Mach or Reynolds restrictions are needed for pure solid conduction."""
    from .job import matching

    matching(pair.grid, pair.tetra)
    return _solve(pair.tetra, pair.report, key, battery, bc, progress)


def _solve(mesh, metadata, key, battery, bc, progress, *, on_frame=None):
    params = parameters(battery, bc)
    plan = schedule(battery, bc.dt, bc.startup)
    n, e, t = struct.unpack_from("<3I", mesh, 40)
    m = Kernel()
    start = m.raw("reserve", len(mesh))
    if not start:
        raise ValueError("Insufficient guest memory")
    m.memory.write(m.store, mesh, start)
    xyz = start + 56
    ids = xyz + 24 * n
    m.call("cycle_mesh", xyz, n, ids, e, ids + 16 * e, t)
    m.call("cycle_init", *params.values())
    info = m.info()
    head = m.raw("cycle_status")
    trace = []
    frames = []

    def record(index, ambient, last):
        entry = dict(zip(COLUMNS, m.read(head, "d", len(COLUMNS)), strict=True))
        trace.append({"leg": index, "ambientC": ambient, **entry})
        if last or on_frame is not None:
            field = np.array(m.read(info["ptrNodeTemp"], "d", n))
            if last:
                frames.append((len(trace) - 1, field))
            if on_frame is not None:
                on_frame(len(trace) - 1, trace[-1].copy(), field.copy() if last else field)

    record(-1, params["initialC"], True)
    for i, (count, dt, watts, ambient) in enumerate(plan):
        # Resolve rapid transients at a change in heat input or film temperature.
        # Preserve each original time level, then at most double the step length.
        early = splits(count, bc.startup)
        for step in range(count):
            parts = early[step] if step < len(early) else 1
            for j in range(parts):
                m.call("cycle_step", dt / parts, watts, ambient)
                record(i, ambient, step == count - 1 and j == parts - 1)
        if progress:
            progress(trace[-1].copy())
    peak = max(trace, key=lambda p: p["cellC"])
    summary = {
        "schema": SCHEMA,
        "design": key,
        "job": metadata,
        "parameters": params,
        "maxStepS": bc.dt,
        **({"startupSubsteps": bc.startup} if bc.startup > 1 else {}),
        "nodes": n,
        "elements": e,
        "steps": len(trace) - 1,
        "peakCellC": peak["cellC"],
        "peakTimeS": peak["seconds"],
        "peakSolidC": max(a["maxC"] for a in trace),
        "maxImbalanceJ": max(a["imbalanceJ"] for a in trace),
        "maxResidual": trace[-1]["maxResidual"],
        "legEnds": [
            {
                "index": j,
                "kind": "initial" if j == 0 else battery["legs"][trace[j]["leg"]]["kind"],
                **trace[j],
            }
            for j, _ in frames
        ],
    }
    return Solution(summary, trace, frames, np.array(m.read(info["ptrHeatSource"], "d", n)))


def vtk(mesh, temp, weights):
    """Legacy binary VTK on the application mesh, without changing node order."""
    n, e = struct.unpack_from("<2I", mesh, 40)
    xyz = np.frombuffer(mesh, "<f8", 3 * n, 56)
    ids = np.frombuffer(mesh, "<u4", 4 * e, 56 + 24 * n).reshape(e, 4)
    cells = np.empty((e, 5), dtype=">i4")
    cells[:, 0] = 4
    cells[:, 1:] = ids
    return b"\n".join(
        [
            b"# vtk DataFile Version 3.0",
            b"TET4 solid temperature and contact distribution",
            b"BINARY",
            b"DATASET UNSTRUCTURED_GRID",
            f"POINTS {n} double".encode(),
            xyz.astype(">f8").tobytes(),
            f"CELLS {e} {e * 5}".encode(),
            cells.tobytes(),
            f"CELL_TYPES {e}".encode(),
            np.full(e, 10, dtype=">i4").tobytes(),
            f"POINT_DATA {n}".encode(),
            b"SCALARS temperature_C double 1",
            b"LOOKUP_TABLE default",
            temp.astype(">f8").tobytes(),
            b"SCALARS contact_share double 1",
            b"LOOKUP_TABLE default",
            weights.astype(">f8").tobytes(),
            b"",
        ]
    )


def save(folder, job, solution, *, response=None):
    folder = Path(folder)
    if folder.exists():
        raise FileExistsError(folder)
    if (job.report if hasattr(job, "report") else job.metadata) != solution.summary["job"]:
        raise ValueError("Changed job")
    folder.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=folder.parent) as temp:
        output = Path(temp) / "export"
        output.mkdir()
        with (output / "history.csv").open("w", encoding="utf-8", newline="") as f:
            c = csv.DictWriter(f, fieldnames=list(solution.trace[0]), lineterminator="\n")
            c.writeheader()
            c.writerows(solution.trace)
        files = []
        for i, (j, field) in enumerate(solution.frames):
            name = f"solid-{i:03}.vtk"
            (output / name).write_bytes(vtk(job.tetra, field, solution.contact))
            files.append({"name": name, "time": solution.trace[j]["seconds"]})
        for name, data in (
            ("solid.vtk.series", {"file-series-version": "1.0", "files": files}),
            ("transient.json", solution.summary),
        ):
            (output / name).write_text(
                json.dumps(data, indent=2, allow_nan=False) + "\n", encoding="utf-8"
            )
        if response is not None:
            from .response import write

            write(output, *response)
        output.rename(folder)


def run(
    job,
    power,
    destination,
    *,
    wall=None,
    leg=None,
    young_gpa=70,
    alpha_micro=23,
    steps=3,
    **options,
):
    if (wall is None) != (leg is None):
        raise ValueError("Supply --wall loads.json and --leg together")
    if wall is None and (young_gpa, alpha_micro, steps) != (70, 23, 3):
        raise ValueError("Mechanical controls require --wall and --leg")
    report = mission.load_report(power, job)
    solution = simulate(job, report, Boundary(**options))
    if wall is not None:
        from .response import cruise_end

        response = cruise_end(
            job, solution, wall, leg, young_gpa=young_gpa, alpha_micro=alpha_micro, steps=steps
        )
        save(destination, job, solution, response=response)
        return {**solution.summary, "response": response[1]}
    save(destination, job, solution)
    return solution.summary
