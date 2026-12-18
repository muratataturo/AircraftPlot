"""Collect or replay a static aeroelastic sequence, ending in a checked fixed point.

The original flow and all revised flows use one invariant reference structure.
No CFD process is started. All external solver inputs and outputs are passed in.
"""

import argparse
import json
from importlib import import_module
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from .benchmark_crm import write
from .pack_flow import PACKAGE, ROOT, convert
from .volume_web import add

aero = import_module(PACKAGE + ".creative.volume.aeroelastic")
su2 = import_module(PACKAGE + ".creative.volume.su2")
REFERENCE = ROOT / "examples/volume/vertical"


def verify(stages, *, replay=False, custom=False):
    if len(stages) < 2:
        raise ValueError("Include the rigid baseline and all displaced cases in order")
    path = stages[0]
    if not custom:
        for actual, stored in (
            ("loads.stl", "loads.stl"),
            ("loads.tet", "loads.tet"),
            ("loads.json", "fin85.json"),
            ("wing.cfg", "fin85-wing.cfg"),
        ):
            if aero.digest(path / actual) != aero.digest(REFERENCE / stored):
                raise ValueError("Start with fin85 from the vertical example")
    reports = []
    for i, stage in enumerate(stages):
        data = json.loads((stage / "iteration.json").read_bytes())
        previous = reports[-1] if reports else None
        origin, stamp, settings = aero.check_case(path, stage, previous)
        inputs = json.loads((stage / "loads.json").read_bytes())
        if (
            data["referenceSHA256"] != origin
            or data["runSHA256"] != stamp
            or data["iteration"] != i
            or data["thresholds"] != aero.LIMITS
            or data["recipeSHA256"] != aero.digest(stage / "loads.json")
            or any(aero.digest(stage / k) != origin[k] for k in ("loads.tet", "loads.stl"))
            or (i > 0) != (inputs["pressure"]["schema"] == "aero-displaced/1")
            or data["settled"] != (i == len(stages) - 1)
            or data["settled"]
            != (i > 0 and all(data[k] <= limit for k, limit in aero.LIMITS.items()))
            or data["logRho"] > -8
            or data["minFluidJ"] < 0.2
            or data["maxFluidJ"] > 5
            or data["solid"]["minJ"] <= 0
            or data["transferError"] > 1e-10
        ):
            raise ValueError(f"Invalid aeroelastic iteration {i}")
        history = su2.history_row(stage / "history.csv")
        if (
            any(v != history[k] for k, v in data["fluid"].items())
            or data["logRho"] != history["rms[Rho]"]
        ):
            raise ValueError(f"Inconsistent force or residual {i}")
        if replay:
            limit = (
                int(su2.parameters(stages[i + 1])["ITER"])
                if i + 1 < len(stages)
                else int(settings["ITER"])
            )
            with TemporaryDirectory() as tmp:
                actual = aero.advance(
                    path,
                    stage,
                    Path(tmp) / "copy",
                    previous=stages[i - 1] if i else None,
                    relaxation=data["relaxation"],
                    iterations=limit,
                )
                if data != actual:
                    raise ValueError(f"Iteration {i} could not be reproduced exactly on this build")
        reports.append(data)
    return reports


def samples(reports):
    return [
        {
            **{
                k: a[k]
                for k in (
                    "iteration",
                    "innerIterations",
                    "logRho",
                    "minFluidJ",
                    "maxFluidJ",
                    "motionMaxMm",
                    "interfaceMm",
                    "relativeL2",
                    "deltaCL",
                    "deltaCD",
                    "deltaCMy",
                    "integrationError",
                    "transferError",
                )
            },
            **{k: a["fluid"][k] for k in ("CL", "CD", "CMy")},
            **a["solid"],
            "settled": int(a["settled"]),
        }
        for a in reports
    ]


def collect(dest, stages, reports, *, key="flex85"):
    final = stages[-1]
    dest.mkdir(parents=True, exist_ok=False)
    write(dest / "coupling.csv", samples(reports))
    (dest / "iterations.json").write_text(
        json.dumps(reports, allow_nan=False, indent=2) + "\n", encoding="ascii"
    )
    for filename in ("loads.stl", "loads.tet", "loads.json", "wing.cfg"):
        target = {"loads.json": key + ".json", "wing.cfg": key + "-wing.cfg"}.get(
            filename, filename
        )
        copyfile(final / filename, dest / target)
    history = (final / "history.csv").read_text(encoding="utf-8")
    (dest / (key + "-history.csv")).write_text(
        "\n".join(v.rstrip() for v in history.splitlines()) + "\n", encoding="utf-8"
    )
    su2.dump(dest / (key + "-integrals.json"), reports[-1]["fluid"])
    convert(final, dest / ("flow" + key[-2:]))


def archive(filename, stages, reports, *, key="flex85"):
    """Keep the raw output separate from the small, browser-ready files."""
    from hashlib import sha256

    published = ROOT / "examples/volume" / ("custom" if key == "bwb35" else "elastic")
    if json.loads((published / "iterations.json").read_bytes()) != reports:
        raise ValueError("These runs are not the published sequence")
    if json.loads((published / ("flow" + key[-2:] + ".fields.json")).read_bytes())[
        "source"
    ] != aero.digest(stages[-1] / "flow.vtu"):
        raise ValueError("Published VTK does not match final CFD output")
    with ZipFile(filename, "x") as z:
        manifest = []

        def include(name, path):
            raw = path.read_bytes()
            add(z, name, raw)
            manifest.append(f"{sha256(raw).hexdigest()}  {name}\n")

        include("README.md", published / "README.md")
        for name in ("LICENSE", "VOLUME.md"):
            include(name, ROOT / name)
        if key == "bwb35":
            for name in ("design.json", "study.json", "solid.json", "mesh.json"):
                include(name, published / name)
        for name in ("coupling.csv", "iterations.json"):
            include(name, published / name)
        for i, case in enumerate(stages):
            for name in (
                "wing.cfg",
                "fluid.su2",
                "history.csv",
                "surface.csv",
                "flow.vtu",
                "loads.stl",
                "loads.tet",
                "loads.json",
                "iteration.json",
            ):
                include(f"stage{i}/" + name, case / name)
        add(z, "SHA256SUMS.txt", "".join(manifest).encode())


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("stages", type=Path, nargs="+", help="Stage directories from rigid to converged")
    p.add_argument("--collect", type=Path, help="Write the portable final case and outer history")
    p.add_argument("--bwb", action="store_true", help="Collect the additional Creative BWB example")
    p.add_argument("--archive", type=Path, help="Bundle the published, raw runs in a new ZIP")
    p.add_argument(
        "--replay",
        action="store_true",
        help="Repeat all FEM and mesh motion solves on the same build",
    )
    a = p.parse_args()
    verified = verify(a.stages, replay=a.replay, custom=a.bwb)
    key = "bwb35" if a.bwb else "flex85"
    if a.collect:
        collect(a.collect, a.stages, verified, key=key)
    if a.archive:
        archive(a.archive, a.stages, verified, key=key)
    print(json.dumps(samples(verified), allow_nan=False, indent=2))


if __name__ == "__main__":
    main()
