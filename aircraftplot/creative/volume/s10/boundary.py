"""Local stability of the swept Pazy wing on a nonlinear static load path.

At each pressure solve equilibrium and linearize again. A reported interval
requires a sign change of the maximum real part among three resolved poles,
plus shape agreement across the two ends. Predictions cover only the sampled
range and tracked poles, with no implication of a flight or flutter clearance.
"""

import argparse
import csv
import json
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from ..wingbox.frame import offsets
from . import harmonic
from .equilibrium import MAX_PRESSURE, StepError, System
from .structure import BASE_MM, deck, masses
from .study import measurements


@dataclass(frozen=True)
class Setup:
    configuration: str
    angle: float
    spar_mm: float = BASE_MM
    density: float = 1.225
    chord: int = 10
    modes: int = 24
    damping: float = 0.0

    def __post_init__(self):
        if not (
            self.configuration in ("LE", "TE")
            and -12.0 <= self.angle <= 12.0
            and 1.8 <= self.spar_mm <= 3.2
            and 0.8 <= self.density <= 1.5
            and type(self.chord) is int
            and 4 <= self.chord <= 12
            and type(self.modes) is int
            and 6 <= self.modes <= 24
            and 0.0 <= self.damping <= 0.05
        ):
            raise ValueError("Invalid S10 configuration, density, damping or resolution")

    def load(self, pressure):
        if not 300.0 <= pressure <= MAX_PRESSURE:
            raise ValueError("Use 300..5000 Pa")
        return {
            "id": "custom",
            "alphaDeg": float(self.angle),
            "qPa": float(pressure),
            "speedMps": float(np.sqrt(2.0 * pressure / self.density)),
        }


def marker_modes(wing, u, modes):
    """Project complex perturbations with the exact derivative of the rotating arms."""
    loc = np.asarray(measurements()["modes"][wing.key]["xyzM"])
    grid = wing.solid.x
    _, index = cKDTree(grid).query(loc)
    delta, J = offsets(u[index, 3:], loc - grid[index])
    phi = modes[:, index]
    motion = phi[:, :, :3] + np.einsum("nij,mnj->mni", J, phi[:, :, 3:])
    return loc + u[index, :3] + delta, motion


def shape_factor(a, b):
    """Complex MAC for two 3D marker vectors."""

    def vec(p):
        return np.asarray(p["real"]) + 1j * np.asarray(p["imag"])

    u, v = vec(a).ravel(), vec(b).ravel()
    return float(abs(np.vdot(u, v)) ** 2 / (np.vdot(u, u) * np.vdot(v, v)).real)


def pack_mode(x):
    maximum = float(np.max(np.linalg.norm(x, axis=-1)))
    if not np.isfinite(maximum) or maximum <= 0:
        raise ValueError("A mode has no marker motion")
    dx = x / maximum
    return {"real": dx.real.tolist(), "imag": dx.imag.tolist()}


def maximum(row):
    roots = row["roots"]
    if len(roots) != 3 or not all(roots):
        return None
    return max(r["growthPerS"] for r in roots)


def branch(row):
    return max(range(3), key=lambda i: row["roots"][i]["growthPerS"])


def describe(omega, gaf, row, markers, *, damping, count=None):
    poles = harmonic.frequencies(omega, gaf, row, vectors=True, retained=count, damping=damping)
    for i, root in enumerate(poles):
        if root is None:
            continue
        w = root.pop("vector")
        root["shape"] = pack_mode(np.einsum("m,mij->ij", w, markers[: len(w)]))
        root["origin"] = i + 1
    return poles


def analyze(
    system, setup, pressure, solution, *, mass=None, extended=False, unloaded=None, paired=False
):
    row = setup.load(pressure)
    chord = setup.chord
    # With zero incidence and the exact unloaded solution, the tangent and
    # unit-pressure dynamic coefficients are independent of speed.
    aero = system.grid(chord)
    rest = unloaded is not None and setup.angle == 0.0 and not np.any(solution)
    if rest and "basis" in unloaded:
        u, flow, omega, modes, info, gaf, motion = unloaded["basis"]
        info = info.copy()
    else:
        u, flow, omega, modes, info = harmonic.tangents(
            system, row, solution, chord, setup.modes, mass
        )
        gaf = harmonic.kernel(aero, setup.angle, u, flow, modes)
        centers, motion = marker_modes(system.wing, u, modes)
        info["centersM"] = centers.tolist()
        if rest:
            unloaded["basis"] = u, flow, omega, modes, info.copy(), gaf, motion
    info["roots"] = describe(omega, gaf, row, motion, damping=setup.damping)
    if extended:
        info["fewer"] = describe(
            omega, gaf, row, motion, damping=setup.damping, count=setup.modes // 2
        )
    if extended or paired:
        info["damped"] = describe(omega, gaf, row, motion, damping=0.01)
    if extended:
        refined = harmonic.kernel(aero, setup.angle, u, flow, modes, refinement=2, length=6.4)
        info["long"] = describe(omega, refined, row, motion, damping=setup.damping)
    return info


def bracket(evaluate, pressures, tolerance=5.0):
    """Bracket sampled growth with no interpolation of missing poles.

    Evaluate all stations on the way to the first change. Keep the evaluated
    endpoints, including the residuals and pole identity. A change between
    samples cannot exclude narrow, earlier islands of positive growth.
    """
    grid = np.asarray(pressures, float)
    if (
        grid.ndim != 1
        or grid.size < 2
        or not (
            np.all(np.diff(grid) > 0)
            and 300 <= grid[0] < grid[-1] <= MAX_PRESSURE
            and 0.1 <= tolerance <= 50
        )
    ):
        raise ValueError("Use increasing pressures and a positive pressure tolerance")
    rows = {}

    def sample(q):
        key = float(q)
        if key not in rows:
            a = evaluate(key)
            if float(a["qPa"]) != key:
                raise ValueError("Wrong pressure in returned result")
            rows[key] = a
        return maximum(rows[key])

    def report(status, **result):
        return dict(
            status=status, tolerancePa=tolerance, samples=[rows[q] for q in sorted(rows)], **result
        )

    lo = None
    for q in grid:
        hi = float(q)
        upper = sample(hi)
        if upper is None:
            return report("unresolved")
        if upper >= 0:
            if lo is None:
                return report("positive_at_start")
            break
        lo = hi
    else:
        return report("no_crossing")
    assert lo is not None
    while hi - lo > tolerance:
        fl, fh = sample(lo), sample(hi)
        # Safeguarded secant. Keep moving even with very dissimilar slopes.
        position = min(0.75, max(0.25, -fl / (fh - fl)))
        mid = lo + (hi - lo) * position
        fm = sample(mid)
        if fm is None:
            return report("unresolved")
        if fm >= 0.0:
            hi = mid
        else:
            lo = mid
    before, after = rows[lo], rows[hi]
    j = branch(after)
    growing = after["roots"][j]
    k = max(range(3), key=lambda i: shape_factor(before["roots"][i]["shape"], growing["shape"]))
    previous = before["roots"][k]
    agreement = shape_factor(previous["shape"], growing["shape"])
    if agreement < 0.95 or abs(previous["hz"] / growing["hz"] - 1) > 0.025:
        return report("branch_change", agreement=agreement)
    return report("bracketed", loPa=lo, hiPa=hi, modeLo=k + 1, modeHi=j + 1, agreement=agreement)


def advance(system, angle, pressure, initial=None, last=0.0, reductions=4):
    """Limit each change of the predictor pressure. Retain valid substeps."""
    if pressure - last <= 550.0:
        try:
            return system.solve(angle, pressure, initial=initial, chord=4), []
        except StepError:
            if reductions == 0:
                raise
            reductions -= 1
    mid = (last + pressure) * 0.5
    a, steps = advance(system, angle, mid, initial, last, reductions)
    b, more = advance(system, angle, pressure, a.q, mid, reductions)
    return b, [*steps, a.summary, *more]


class Trace:
    """One monotonic coarse predictor and independently equilibrated full grids.

    Checkpoints belong to one load trace. Cached solutions are replayed with
    a single residual assembly before interpreting the result.
    """

    def __init__(self, setup, folder=None, verbose=False):
        self.setup = setup
        self.folder = Path(folder) if folder else None
        self.verbose = verbose
        self.system = System(deck(setup.configuration, setup.spar_mm))
        self.mass = masses(self.system.wing)[0]
        self.unloaded = {}
        self.states = {}
        self.predictors = {}
        if self.folder:
            self.folder.mkdir(parents=True, exist_ok=True)
            conf = self.folder / "setup.json"
            record = {"schema": "s10-trace/1", "settings": asdict(setup)}
            if conf.exists():
                if json.loads(conf.read_bytes()) != record:
                    raise ValueError("Choose a new output path for different settings")
            else:
                conf.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")

    def state(self, q):
        setup = self.setup
        load = setup.load(q)
        if q in self.states:
            return self.states[q]
        path = self.folder / ("q-" + float(q).hex() + ".npz") if self.folder else None
        if path and path.is_file():
            with np.load(path, allow_pickle=False) as saved:
                first = saved["coarse"]
                solution = saved["fine"]
                record = json.loads(str(saved["meta"]))
            if record["qPa"] != q or record["setup"] != asdict(setup):
                raise ValueError("Checkpoint from another calculation")
            for chord, displacement, label in [
                (4, first, "coarse"),
                (setup.chord, solution, "final"),
            ]:
                replay = self.system.solve(
                    setup.angle, q, chord=chord, initial=displacement, limit=1
                )
                if abs(record[label]["tipRatio"] - replay.flow.tip) > 1.0e-7:
                    raise ValueError("Inconsistent deflection")
        else:
            old = max((p for p in self.predictors if p < q), default=0.0)
            a, extra = advance(self.system, setup.angle, q, self.predictors.get(old), old)
            b = (
                a
                if setup.chord == 4
                else self.system.solve(setup.angle, q, chord=setup.chord, initial=a.q)
            )
            record = dict(
                **load, setup=asdict(setup), coarse=a.summary, final=b.summary, extra=extra
            )
            first, solution = a.q, b.q
            if path:
                tmp = path.with_suffix(".tmp")
                with tmp.open("wb") as f:
                    np.savez_compressed(
                        f, coarse=first, fine=solution, meta=json.dumps(record, allow_nan=False)
                    )
                tmp.replace(path)
        self.states[q] = (record, solution)
        self.predictors[q] = first
        return record, solution

    def __call__(self, q, *, extended=False, paired=False):
        record, solution = self.state(q)
        poles = analyze(
            self.system,
            self.setup,
            q,
            solution,
            mass=self.mass,
            extended=extended,
            unloaded=self.unloaded,
            paired=paired,
        )
        if self.verbose:
            print(
                self.setup.configuration,
                self.setup.angle,
                round(q, 4),
                [
                    (round(r["hz"], 4), round(r["growthPerS"], 6)) if r else None
                    for r in poles["roots"]
                ],
                flush=True,
            )
        return {**record, **poles}


def run(trace, pressures, tolerance, *, sensitivity=True):
    summary = bracket(trace, pressures, tolerance)
    config = trace.setup
    summary.update(setup=asdict(config), schedulePa=list(pressures), schema="s10-boundary/1")
    if summary["status"] == "bracketed" and sensitivity:
        q = summary["hiPa"]
        summary["sensitivity"] = trace(q, extended=True)
        if config.chord != 4:
            coarse = Setup(**{**asdict(config), "chord": 4})
            summary["sensitivity"]["lowerGrid"] = analyze(
                trace.system, coarse, q, trace.predictors[q], mass=trace.mass
            )["roots"]
    return summary


def save(result, out):
    out = Path(out)
    with (out / "trace.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(
            [
                "pressure_Pa",
                "speed_m_s",
                "cl",
                "tip_ratio",
                "tip_deg",
                "mode",
                "structural_Hz",
                "coupled_Hz",
                "growth_per_s",
                "direct_residual",
            ]
        )
        for sample in result["samples"]:
            state = sample["final"]
            for i, p in enumerate(sample["roots"]):
                writer.writerow(
                    [
                        sample["qPa"],
                        sample["speedMps"],
                        state["cl"],
                        state["tipRatio"],
                        state["tipDeg"],
                        i + 1,
                        sample["structuralHz"][i],
                        *([p["hz"], p["growthPerS"], p["directResidual"]] if p else [None] * 3),
                    ]
                )
    path = out / "trace.json"
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(result, allow_nan=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("path", type=Path, help="New or matching checkpoint folder")
    p.add_argument("--configuration", choices=("TE", "LE"), default="LE")
    p.add_argument("--angle", type=float, default=10.0)
    p.add_argument("--density", type=float, default=1.225)
    p.add_argument("--spar-mm", type=float, default=BASE_MM)
    p.add_argument("--damping", type=float, default=0.0, help="Uniform dry modal damping ratio")
    p.add_argument("--chord", type=int, default=10)
    p.add_argument("--modes", type=int, default=24)
    p.add_argument(
        "--pressures",
        type=float,
        nargs="+",
        default=[400, 800, 1200, 1700, 2200, 2700, 3200, 3700, 4200, 4700, 5000],
    )
    p.add_argument("--tolerance", type=float, default=5.0)
    p.add_argument("--skip-checks", action="store_true", help="Omit sensitivity cases only")
    a = p.parse_args()
    try:
        case = Setup(a.configuration, a.angle, a.spar_mm, a.density, a.chord, a.modes, a.damping)
        trace = Trace(case, a.path, True)
        result = run(trace, a.pressures, a.tolerance, sensitivity=not a.skip_checks)
    except ValueError as e:
        p.error(str(e))
    save(result, a.path)
    print(result["status"], result.get("loPa"), result.get("hiPa"))


if __name__ == "__main__":
    main()
