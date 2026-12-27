"""Publish the weight-matched electric wing with independently checked heat histories.

The Pages build uses the standard library and the engineering kernels only.
The command-line archive builder additionally replays every SU2 stage and
checks the solid fields using NumPy, SciPy and meshio.
"""

import argparse
import csv
import importlib
import json
import math
import re
from hashlib import sha256
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory

from .lift_web import lift

ID = "sa-electric32"
FILES = (
    "performance.json",
    "checks.json",
    "points.csv",
    "lift.json",
    "evaluations.csv",
    "samples.csv",
    "limit.json",
    "original.json",
    "rejected.csv",
)


def read(f):
    return json.loads(f.read_bytes())


def rows(f):
    with f.open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream))


def compare_limits(lib, source, d, controls, result, admitted, history):
    """Reconstruct the candidate order for both mass caps, also when none pass."""
    original = read(source / "original.json")
    revised = read(source / "design.json")
    first = read(source / "limit.json")
    base = first["selection"]
    rejected = rows(source / "rejected.csv")
    allowed = result["selection"]
    budget = controls["budgetKg"]
    original_controls = dict(controls)
    del original_controls["budgetKg"]
    original_case = lib.engineering.study(original_controls)
    initial = lib.engineering.run(d, original_case, ["mission", "battery"])
    cap = initial["settings"]["budgetKg"]
    original["engineering"]["settings"]["budgetKg"] = budget
    if not (
        cap < budget
        and revised == original
        and lib.validate(revised["design"]) == d
        and all(
            first[k] == result[k]
            for k in (
                "schema",
                "job",
                "point",
                "design",
                "grossKg",
                "speedMS",
                "areaM2",
                "qPa",
                "grid",
                "wallSHA256",
                "leg",
                "drivePct",
                "polar",
                "rans",
            )
        )
        and first["state"] == base["state"] == "infeasible"
        and base["selected"] is None
        and "response" not in first
        and base["limitC"] == allowed["limitC"]
        and len(rejected) == base["evaluations"] == base["cases"]
        and 0 < len(rejected) < len(history)
        and rejected == history[: len(rejected)]
    ):
        raise ValueError("Original and revised cruise calculations disagree")
    for case, records, limit in (
        (initial, rejected, math.inf),
        (admitted, history, allowed["selected"]["cells"]),
    ):
        ranks = {}
        for option in sorted(case["battery"]["candidates"], key=lambda r: r["series"]):
            s = option["series"]
            for p in range(option["minParallel"], option["maxParallel"] + 1):
                if s * p > limit:
                    break
                ranks.setdefault(s * p, (s, p))
        for n, row in zip(sorted(ranks), records, strict=True):
            if not (
                (n, *ranks[n]) == tuple(int(row[k]) for k in ("cells", "series", "parallel"))
                and float(row["marginK"]) == base["limitC"] - float(row["peakCellC"])
                and 0 < float(row["kg"]) <= case["settings"]["budgetKg"]
            ):
                raise ValueError("Incomplete cruise sizing record")
    return {
        "budgetKg": cap,
        "evaluations": len(rejected),
        "lowestC": min(float(r["peakCellC"]) for r in rejected),
    }


def validate(lib, source, study):
    """Check the point selected by the lift search and rerun both electrical models."""
    importlib.import_module(lib.__name__ + ".engineering")
    result = read(source / "performance.json")
    search = read(source / "lift.json")
    checks = read(source / "checks.json")
    draft = study["draft"]
    d = lib.validate(draft["d"])
    selected = result["selection"]
    point = result["point"]
    q = result["qPa"]
    scale = q * d["area"]
    goal = d["mass"] * 9.80665 / scale
    cfg = lib.engineering.validate_study(draft["engineering"])
    controls = cfg["settings"]
    saved = search["points"]

    def sample(index, angle):
        rec = saved[index]
        if rec["angle"] != angle or rec["index"] != index:
            raise ValueError("Changed sampling order")
        return rec

    policy = search["search"]
    rerun = lift.seek(
        sample,
        policy["lower"],
        policy["upper"],
        goal,
        tolerance=policy["tolerance"],
        limit=policy["limit"],
    )
    if not (
        rerun["state"] == "met"
        and all(search[k] == v for k, v in rerun.items())
        and len(rows(source / "points.csv")) == len(saved)
        and 0 < policy["tolerance"] <= 0.0005
        and search["massKg"] == d["mass"] == result["grossKg"] == study["mass"]
        and result["schema"] == "aero-cruise-performance/1"
        and result["state"] == selected["state"] == "ok"
        and saved[search["selected"]] == point
        and result["wallSHA256"] == study["recipeSHA256"]
        and result["job"]["tetraSHA256"] == study["tetraSHA256"]
        and result["job"]["gridSHA256"] == study["gridHash"]
        and result["job"]["conditions"] == study["conditions"]
        and result["areaM2"] == d["area"] == study["area"] == search["areaM2"]
        and result["speedMS"] == d["speed"]
        and result["grid"]["resolution"] == 32
        and q == study["q"] == search["dynamicPa"]
        and math.isclose(lib.analyze(d)["q"], q, rel_tol=1e-10)
        and result["drivePct"] == controls["electricEta"]
        and controls["profile"] == "drag"
        and controls["cruiseCd"] == point["CD"] == study["ca"]["CD"]
        and point["CL"] == study["ca"]["CL"]
        and math.isclose(point["dragN"], scale * point["CD"])
        and math.isclose(point["liftN"], scale * point["CL"])
        and math.isclose(result["liftWeightRatio"], point["CL"] / goal)
    ):
        raise ValueError("Weight, wall or power source differs from the matched case")
    for name, model in (("polar", "electric"), ("rans", "drag")):
        inputs = lib.engineering.study({**controls, "profile": model})
        calc = lib.engineering.run(d, inputs, ["mission", "battery"])
        duty, b = calc["mission"], calc["battery"]
        report = result[name]
        if not (
            b["state"] == report["state"] == "ok"
            and duty["legs"][result["leg"]]["kind"] == "cruise"
            and math.isclose(duty["legs"][result["leg"]]["powerKw"], report["cruiseKw"])
            and math.isclose(duty["energyKwh"], report["energyKwh"])
            and b["best"]["kg"] == report["initialKg"]
        ):
            raise ValueError("Mission and first feasible pack differ")
    trial = importlib.import_module(lib.__name__ + ".engineering.battery").pack_trial
    choice = selected["selected"]
    pack = trial(duty["legs"], calc["settings"], choice["series"], choice["parallel"], True)
    history = rows(source / "evaluations.csv")
    sweep = rows(source / "samples.csv")
    last = sweep[-12:]
    if not (
        pack["state"] == "ok"
        and pack["cells"] == choice["cells"]
        and math.isclose(pack["lossKwh"], choice["lossKwh"])
        and math.isclose(pack["endSoc"], choice["endSoc"])
        and math.isclose(pack["kg"] + result["remainingKg"], d["mass"])
        and pack["kg"] <= calc["settings"]["budgetKg"]
        and pack["liters"] <= calc["settings"]["budgetL"]
        and len(history) == selected["evaluations"]
        and len(sweep) == selected["cases"]
        and int(history[-1]["cells"]) == choice["cells"]
        and all(float(r["marginK"]) < 0 for r in history[:-1])
        and len(last) == selected["requiredSamples"] == 12
        and all(int(r["cells"]) == choice["cells"] for r in last)
        and len({(r["resolution"], r["film"], r["maxStepS"], r["contactScale"]) for r in last})
        == 12
        and max(float(r["peakCellC"]) for r in last) == choice["peakCellC"] <= selected["limitC"]
        and result["peakCellC"] <= selected["limitC"]
        and result["response"]["recipeSHA256"] == result["wallSHA256"]
        and result["response"]["stats"]["minJ"] > 0
        and max(checks["matched"]["response"].values()) < 1e-6
        and all(c["cellErrorK"] < 1e-3 and c["solidErrorK"] < 0.05 for c in checks.values())
    ):
        raise ValueError("Selected battery and thermal histories differ")
    prior = compare_limits(lib, source, d, controls, result, calc, history)
    return {"case": ID, "run": result, "checks": checks, "points": saved, "prior": prior}


def publish(lib, source, target, dist, studies):
    detail = None
    if ID in studies:
        detail = validate(lib, source, studies[ID])
        from .mode_web import placement

        target.mkdir(parents=True, exist_ok=True)
        placement(lib, source, target, dist)
        for name in (*FILES, "design.json", "measured.json"):
            copyfile(source / name, target / name)
    (dist / "electric-cruise.json").write_text(
        json.dumps(detail, allow_nan=False, separators=(",", ":")), encoding="utf-8"
    )


def build(folder, mission, job, archive, baseline):
    from . import benchmark_prisms as bench
    from . import package_prisms as package
    from . import verify_transient as verifier

    source = package.SRC / "electric"
    perf = importlib.import_module(bench.V.__name__ + ".hybrid.performance")
    _, design, _, _ = perf.load_input(source / "design.json")
    pair = perf.paired.generate(design, 32)
    airframe, chosen, wall = perf.match(design, pair, folder)
    report = read(mission / "performance.json")
    search = read(folder / "lift.json")
    power = read(mission / "power.json")
    sizing = mission / "sizing"
    if not (
        report["state"] == "ok"
        and report["point"] == chosen
        and report["grid"] == pair.report
        and report["job"] == airframe.metadata == perf.Job.read(mission / "job.zip").metadata
        and report["wallSHA256"] == sha256(wall.read_bytes()).hexdigest()
        and read(mission / "flight/response.json") == report["response"]
        and read(sizing / "battery.json") == power["battery"]
        and read(sizing / "selection.json") == report["selection"]
        and perf.Job.read(job).metadata == search["job"]
    ):
        raise ValueError("The thermal study does not belong to this matched solution")
    checks = {
        "matched": verifier.verify(
            mission / "job.zip", mission / "power.json", mission / "flight", recipe=wall
        ),
        "warmest": verifier.verify_history(
            (sizing / "loads.tet").read_bytes(),
            power["battery"],
            read(sizing / "mission/transient.json"),
            sizing / "mission",
        ),
    }
    dest = package.SRC / ID
    if dest.exists():
        if (dest / "loads.json").read_bytes() != wall.read_bytes():
            raise FileExistsError(dest)
    else:
        bench.bundle(
            wall.parent,
            "electric32",
            package.SRC,
            archive=mission / "job.zip",
            draft=mission / "design.json",
        )
    bench.comparison(package.SRC)
    study = read(dest / "study.json")
    audit = read(dest / "audit.json")
    study.update(
        mass=design["mass"],
        recipeSHA256=sha256(wall.read_bytes()).hexdigest(),
        tetraSHA256=audit["tetraSHA256"],
        gridHash=audit["gridSHA256"],
        conditions=audit["configuration"],
        area=audit["refAreaM2"],
        ca=audit["full"],
        q=audit["scales"]["dynamicPa"],
    )
    lib = importlib.import_module(bench.PACKAGE + ".creative")
    with TemporaryDirectory() as tmp:
        target = Path(tmp)
        perf.write(target / "checks.json", checks)
        for name in ("lift.json", "points.csv"):
            copyfile(folder / name, target / name)
        for name in ("evaluations.csv", "samples.csv"):
            copyfile(sizing / name, target / name)
        copyfile(mission / "performance.json", target / "performance.json")
        copyfile(baseline / "performance.json", target / "limit.json")
        copyfile(baseline / "sizing/evaluations.csv", target / "rejected.csv")
        for name in ("design.json", "original.json"):
            copyfile(source / name, target / name)
        validate(lib, target, study)
        for name in FILES:
            copyfile(target / name, source / name)
        copyfile(mission / "design.json", source / "measured.json")

    with package.archive(archive) as add:
        add("input/design.json", source / "design.json")
        add("input/job.zip", job)
        add("baseline/input.json", source / "original.json")
        for name in (
            "performance.json",
            "design.json",
            "sizing/evaluations.csv",
            "sizing/samples.csv",
            "sizing/selection.json",
        ):
            add("baseline/" + name, baseline / name)
        add("checks.json", source / "checks.json")
        for name in ("lift.json", "points.csv"):
            add("search/" + name, folder / name)
        for i, _ in enumerate(search["points"]):
            label = f"run-{i:02d}"
            run = folder / label
            prefix = "search/" + label + "/"
            for name in ("job.zip", "coupling.json", "coupling.csv"):
                add(prefix + name, run / name)

            def put(name, path, expected=None, prefix=prefix):
                add(prefix + name, path, expected)

            package.stage_files(
                put,
                perf.Job.read(run / "job.zip"),
                read(run / "coupling.json"),
                run,
                run / "result/audit.json",
            )
            bench.verify(run / "result")
            for f in sorted((run / "result").iterdir()):
                if re.fullmatch(
                    r"(stage-\d\d-(wing\.cfg|history\.csv)|(?:audit|stats|loads|flow\.fields)\.json|loads\.(?:tet|stl)|(?:solid|skin)\.vtk|flow\.vtk\.gz)",
                    f.name,
                ):
                    add(prefix + "result/" + f.name, f)
        for f in sorted(mission.rglob("*")):
            relative = f.relative_to(mission).as_posix()
            if f.is_file() and re.fullmatch(
                r"(?:design\.json|job\.zip|performance\.json|power\.json|"
                r"sizing/(?:battery\.json|selection\.json|loads\.(?:tet|stl)|(?:evaluations|samples)\.csv)|"
                r"(?:flight|sizing/mission)/(?:transient\.json|history\.csv|solid\.vtk\.series|solid-\d{3}\.vtk)|"
                r"flight/response(?:\.json|-section\.csv|-(?:solid|section|skin)\.vtk))",
                relative,
            ):
                add("mission/" + relative, f)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("folder", "mission", "job", "archive"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--baseline", type=Path, required=True)
    build(**vars(parser.parse_args()))
