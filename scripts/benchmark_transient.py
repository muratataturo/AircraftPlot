"""Build the eVTOL transient example, including time refinement and cooling comparisons."""

import argparse
import csv
import importlib
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

from .benchmark_prisms import BASE, DATA, J, V, mission, save
from .verify_transient import assemble, compare, reference, verify_response

T = importlib.import_module(V.__name__ + ".hybrid.transient")
R = importlib.import_module(V.__name__ + ".hybrid.response")
ROOT = DATA / BASE


def table(target, rows):
    with target.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def responses(model, cases, wall, vtk):
    """Compare every cooling scenario under one frozen, converged wall load."""
    leg = 1
    rows = []
    baseline = None
    for name, solution in cases.items():
        params = solution.summary["parameters"]
        system = assemble(model.tetra, params)
        end = solution.summary["legEnds"][leg + 1]
        row = {
            "case": name,
            "leg": leg,
            "seconds": end["seconds"],
            "cellC": end["cellC"],
            "minC": end["minC"],
            "maxC": end["maxC"],
            "meanC": end["meanC"],
        }
        for thermal in (True, False):
            pair = R.cruise_end(model, solution, wall, leg, alpha_micro=23 if thermal else 0)
            if name == "base" and thermal:
                baseline = pair
            result, info = pair
            prefix = "" if thermal else "isothermal-"
            with TemporaryDirectory() as tmp:
                directory = (vtk if vtk is not None else Path(tmp)) / (prefix + name)
                directory.mkdir(parents=True, exist_ok=False)
                R.write(directory, result, info)
                save(directory / "transient.json", solution.summary)
                (directory / "cruise.vtk").write_bytes(
                    T.vtk(model.tetra, solution.frames[leg + 1][1], solution.contact)
                )
                checks = verify_response(
                    directory, system, solution.summary, solution.frames, recipe=wall
                )
                if max(checks.values()) > 1e-6:
                    raise ValueError(f"Unverified mechanical response {name}")
                row.update(
                    {
                        prefix + k: result.stats[k]
                        for k in ("maxDispMm", "maxMisesMPa", "misesP99MPa", "minJ", "relative")
                    }
                )
                row.update({prefix + k: v for k, v in checks.items()})
        rows.append(row)
        print(name, row["maxDispMm"], row["maxMisesMPa"], flush=True)
    return baseline, rows


def build(job, power, dest, wall, *, vtk=None):
    model = J.Job.read(job)
    report = mission.load_report(power, model)
    battery = report["battery"]
    if report["design"] != "evlift":
        raise ValueError("Use the evlift design")
    p = T.parameters(battery, T.Boundary())
    system = assemble(model.tetra, p)
    ref = reference(system, p, battery["legs"])
    levels = []
    runs = []
    cases = {}
    for dt in (20, 10, 5, 2.5, 1.25):
        a = T.simulate(model, report, T.Boundary(dt=dt))
        levels.append(compare(a, system, ref, battery["legs"]))
        print(levels[-1], flush=True)
        if dt == 5:
            base = a
    for col in ("cellErrorK", "solidErrorK"):
        for i in (2, 3, 4):
            if not 3 < levels[i - 1][col] / levels[i][col] < 5:
                raise ValueError("Unexpected time refinement trend")
    if levels[-1]["solidErrorK"] > 2e-4 or levels[-1]["cellErrorK"] > 1e-6:
        raise ValueError("Reference integration mismatch")
    traces = [{"seconds": x["seconds"], "leg": x["leg"]} for x in base.trace]
    for name, bc in [
        ("base", T.Boundary()),
        ("paired", T.Boundary(payloadLayout="pair", payloadYPct=38)),
        ("aft", T.Boundary(payloadXPct=65)),
        ("weak", T.Boundary(contactW=p["contactW"] / 2)),
        ("strong", T.Boundary(contactW=2 * p["contactW"])),
        ("vent", T.Boundary(film=50)),
        ("insulated", T.Boundary(film=0)),
    ]:
        data = base if name == "base" else T.simulate(model, report, bc)
        cases[name] = data
        cfg = data.summary["parameters"]
        last = data.trace[-1]
        for entry, step in zip(traces, data.trace, strict=True):
            assert entry["seconds"] == step["seconds"] and entry["leg"] == step["leg"]
            entry[name] = step["cellC"]
        if name == "insulated" and abs(last["rejectedJ"]) > 1e-9:
            raise ValueError("Adiabatic model leaked energy")
        runs.append(
            {
                "case": name,
                **{
                    k: cfg[k]
                    for k in ("contactW", "film", "conductivity", "paired", "x", "y", "z", "radius")
                },
                **{
                    k: data.summary[k]
                    for k in ("peakCellC", "peakTimeS", "peakSolidC", "maxImbalanceJ")
                },
                **{
                    k: last[k]
                    for k in (
                        "generatedJ",
                        "transferredJ",
                        "rejectedJ",
                        "cellStoredJ",
                        "bodyStoredJ",
                    )
                },
                "endCellC": last["cellC"],
                "endMeanC": last["meanC"],
            }
        )
    baseline, rows = responses(model, cases, wall, vtk)
    dest.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=dest) as tmp:
        a = Path(tmp) / "results"
        T.save(a, model, base, response=baseline)
        verify_response(a, system, base.summary, base.frames, recipe=wall)
        table(a / "response.csv", rows)
        table(a / "cooling.csv", runs)
        table(a / "cell-history.csv", traces)
        model.write(a / "job.zip")
        table(a / "time-steps.csv", levels)
        save(a / "power.json", report)
        save(
            a / "check.json",
            {
                "schema": "aero-pack-check/1",
                "source": "sa-evlift24",
                "model": "linear conduction + lumped cell group",
                "method": "independent sparse assembly and variable-step BDF",
                "relativeTolerance": 2e-10,
                "absoluteTolerance": 1e-10,
                "levels": levels,
                "wallSHA256": sha256(wall.read_bytes()).hexdigest(),
                "responses": rows,
                "reference": [{"cellC": float(x[-1]), "maxC": float(x[:-1].max())} for x in ref],
                "files": {p.name: sha256(p.read_bytes()).hexdigest() for p in sorted(a.iterdir())},
            },
        )
        for file in a.iterdir():
            file.replace(dest / file.name)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--job", type=Path, default=ROOT / "sa-evlift24/job.zip")
    cli.add_argument("--power", type=Path, default=ROOT / "sa-evlift24/power.json")
    cli.add_argument("--output", type=Path, default=ROOT / "transient")
    cli.add_argument("--wall", type=Path, default=ROOT / "sa-evlift24/loads.json")
    cli.add_argument("--vtk", type=Path, help="New directory for the fourteen solid responses")
    args = cli.parse_args()
    build(args.job, args.power, args.output, args.wall, vtk=args.vtk)
