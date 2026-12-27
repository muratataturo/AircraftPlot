"""Create reproducible research downloads. Package only named, checked files.

Run from a source checkout with the rans dependencies. No solver or command
from the supplied folders is run. Each raw archive can be replayed by passing
its step directories to the hybrid driver without re-running SU2.
"""

import argparse
import csv
import importlib
import json
import re
from contextlib import contextmanager
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

from .benchmark_prisms import BASE, DATA, ROOT, J, V, read
from .verify_prisms import verify

LIB = importlib.import_module(V.__name__ + ".hybrid.case")
SRC = DATA / BASE
NOTICE = """# Full-span study files

Reproduction and limitations are documented in the source repository under
examples/volume/prisms. Study files are the same in IAEA and AircraftPlot.
Use the corresponding v1.8.0 source tag. Verify SHA256SUMS after extraction.

The mixed grids were solved with SU2 8.6.0, steady RANS, Spalart–Allmaras.
Each step holds a wall position fixed. Each stage continues the previous
one from its binary restart. For the full-span HEX8 case see grid.json for
the NASA DPW5 source and the source repository for projection details.
The source of the CRM CAD geometry and all design approximations are
documented in examples/volume. The pressure and shear solutions use
adiabatic walls. The solid uses a separate thermal boundary model.
The battery studies use assumed properties and a lumped cell group.

These are concept studies with simplified geometry and material assumptions.
They do not establish airworthiness or a safe operating envelope.
"""


def file_hash(path):
    value = sha256()
    with path.open("rb") as f:
        for data in iter(lambda: f.read(512 * 1024), b""):
            value.update(data)
    return value.hexdigest()


def verify_zip(path):
    with ZipFile(path) as z:
        names = z.namelist()
        expected = z.read("SHA256SUMS").decode().splitlines()
        if names[-1] != "SHA256SUMS" or len(set(names)) != len(names):
            raise ValueError("Unexpected archive members")
        for name, entry in zip(names[:-1], expected, strict=True):
            digest = sha256()
            with z.open(name) as stream:
                for data in iter(lambda: stream.read(512 * 1024), b""):
                    digest.update(data)
            if entry != f"{digest.hexdigest()}  {name}":
                raise ValueError(f"Changed archive member {name}")


@contextmanager
def archive(output, *, notice=NOTICE):
    """Publish atomically and omit usernames, timestamps and executable bits."""
    if output.exists():
        raise FileExistsError(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output.parent) as tmp:
        stored = Path(tmp) / "delivery.zip"
        with ZipFile(stored, "x", compression=ZIP_DEFLATED) as z:
            hashes = {}

            def add(name, source, expected=None):
                if (
                    not re.fullmatch(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*", name)
                    or any(x.startswith(".") for x in name.split("/"))
                    or name in hashes
                    or name == "SHA256SUMS"
                ):
                    raise ValueError(f"Unsafe or duplicate file {name}")
                entry = ZipInfo(name)
                entry.compress_type = ZIP_STORED if name.endswith((".zip", ".gz")) else ZIP_DEFLATED
                entry.external_attr = 0o100644 << 16
                if isinstance(source, Path) and (source.is_symlink() or not source.is_file()):
                    raise ValueError(f"Expected a regular file for {name}")
                file = source.open("rb") if isinstance(source, Path) else BytesIO(source)
                digest = sha256()
                with file, z.open(entry, "w") as stream:
                    tail = b""
                    for data in iter(lambda: file.read(512 * 1024), b""):
                        if any(
                            tag in tail + data
                            for tag in (b"/Users/", b"/home/", b"/private/var/", b"/var/folders/")
                        ):
                            raise ValueError(f"Local path in {name}")
                        tail = data[-32:]
                        digest.update(data)
                        stream.write(data)
                hashes[name] = digest.hexdigest()
                if expected is not None and hashes[name] != expected:
                    raise ValueError(f"Archive differs from record for {name}")

            add("README.md", notice.encode("utf-8"))
            add("LICENSE", ROOT / "LICENSE")
            yield add
            z.writestr(ZipInfo("SHA256SUMS"), "".join(f"{v}  {k}\n" for k, v in hashes.items()))
        verify_zip(stored)
        if output.exists():
            raise FileExistsError(output)
        stored.rename(output)
    print(f"{file_hash(output)}  {output.name}", flush=True)


def study(key):
    if not re.fullmatch("sa-[a-z0-9-]+", key):
        raise ValueError("Expected an sa- study ID")
    d = SRC / key
    item = read(d / "study.json")
    if item["id"] != key:
        raise ValueError("Unexpected study")
    return d, item


def include_exchange(add, key, source):
    src, item = study(key)
    geometry = DATA / item["geometry"] if item["geometry"] else src
    checked = verify(source)
    if (
        checked["fluid"] != item["verification"]["fluid"]
        or checked["solidNodes"] != item["verification"]["solidNodes"]
        or checked["surfaceTriangles"] != item["verification"]["surfaceTriangles"]
    ):
        raise ValueError("Mesh differs from publication")
    for name in (
        "loads.stl",
        "loads.tet",
        "loads.json",
        "flow.vtk.gz",
        "flow.fields.json",
        "audit.json",
    ):
        canonical = (geometry if name in ("loads.stl", "loads.tet") else src) / name
        add(key + "/" + name, source / name, file_hash(canonical))
    for name in ("solid.vtk", "skin.vtk"):
        add(key + "/" + name, source / name)
    add(key + "/study.json", src / "study.json")
    for path in sorted(src.iterdir()):
        if re.fullmatch(
            r"(wall\.bin\.gz|job\.zip|power\.json|(?:stage-\d\d-)?(?:history\.csv|wing\.cfg)|coupling\.(json|csv)|grid\.json)",
            path.name,
        ):
            add(key + "/" + path.name, path)
    if (source / "stats.json").exists():
        add(key + "/stats.json", source / "stats.json")


def raw(add, key, run):
    """Check every stage against its SU2 configuration and the canonical job."""
    src, item = study(key)
    job = J.Job.read(src / "job.zip")
    chain = read(src / "coupling.json")
    if (
        read(run / "coupling.json") != chain
        or job.metadata != chain["job"]
        or chain["coupled"] != item["coupled"]
        or chain["coupled"]
        and not chain["settled"]
    ):
        raise ValueError("Mismatched coupling path")
    add("job.zip", src / "job.zip")
    if (src / "power.json").is_file():
        add("power.json", src / "power.json")
    for name in ("coupling.json", "coupling.csv"):
        add(name, run / name, file_hash(src / name))
    stage_files(add, job, chain, run, src / "audit.json")


def stage_files(add, job, chain, run, final):
    """Recheck one or more complete outer iterations before preserving their raw files."""
    if not chain["steps"] or chain["job"] != job.metadata:
        raise ValueError("The staged solution does not match the job")
    for index, step in enumerate(chain["steps"]):
        folder = run / f"step-{index:02}"
        meta = f"audit-{index:02}.json"
        audit = read(run / meta)
        add(meta, run / meta)
        grid = LIB.euler.Grid.read((folder / "stage-01/current.eg3").read_bytes())
        model = LIB.Case.create(job, grid)
        _, stages = LIB.replay(model, folder)
        if not (
            stages == audit["stages"]
            and step["currentGridSHA256"]
            == model.report["currentGridSHA256"]
            == audit["currentGridSHA256"]
            and (index > 0 or grid.data == LIB.reference(job).data)
            and step["iterations"] == audit["iterations"]
            and audit["sourceSHA256"] == stages[-1]["sha256"]
            and all(step[k] == audit["full"][k] for k in ("CL", "CD", "CSF"))
        ):
            raise ValueError(f"Wrong operating point at step {index}")
        for n, stage in enumerate(stages, 1):
            root = folder / f"stage-{n:02}"
            prefix = f"{folder.name}/{root.name}/"
            if read(root / "grid.json") != {
                **model.report,
                "meshSHA256": stage["sha256"]["fluid.su2"],
            }:
                raise ValueError("Stage grid metadata mismatch")
            for name, signature in stage["sha256"].items():
                add(prefix + name, root / name, signature)
            add(prefix + "current.eg3", root / "current.eg3", step["currentGridSHA256"])
            for name in ("grid.json", "complete.json"):
                add(prefix + name, root / name)
            if n > 1:
                add(
                    prefix + "solution.dat",
                    root / "solution.dat",
                    stages[n - 2]["sha256"]["restart.dat"],
                )
    if audit != read(final):
        raise ValueError("The last step is not the published solution")


def hex_case(add, run, grid, key):
    src, _ = study(key)
    coupling = importlib.import_module(V.__name__ + ".rans.coupling")
    audit = coupling.inspect_wall(grid, run, normal_stress=True)[0]
    public = read(src / "audit.json")
    if not all(
        audit[k] == public[k] for k in ("sourceSHA256", "full", "configuration", "gridSHA256")
    ):
        raise ValueError("Unexpected NASA grid or solution")
    for name in LIB.FILES:
        if name == "fluid.su2":
            expected = read(src / "grid.json")["meshSHA256"]
        else:
            expected = public["sourceSHA256"].get(name)
        add("su2/" + name, run / name, expected)
    add("su2/grid.json", run / "grid.json", file_hash(src / "grid.json"))


def encoded(value):
    return (json.dumps(value, ensure_ascii=False, allow_nan=False, indent=2) + "\n").encode("utf-8")


def transient_check(row, folder, add):
    """Rebuild the design, pack, thermal system and solve independently with BDF."""
    from .verify_transient import verify_history

    survey = importlib.import_module(V.__name__ + ".hybrid.survey")
    key = row["id"]
    if not re.fullmatch("[A-Za-z0-9_-]+", key):
        raise ValueError("Unexpected catalog key")
    d = survey.design(key, archived=True)
    data = survey.mission.battery(d)
    pair = survey.paired.generate(d, 24, scale=8)
    history = read(folder / "transient.json")
    if (
        history["job"] != pair.report
        or history["design"] != key
        or history["parameters"] != survey.transient.parameters(data, survey.transient.Boundary())
        or pair.report["tetraSHA256"] != row["tetraSHA256"]
        or not all(
            history[k] == float(row[k])
            for k in ("peakCellC", "peakTimeS", "peakSolidC", "steps", "maxImbalanceJ")
        )
        or history["legEnds"][-1]["cellC"] != float(row["endCellC"])
        or not all(data["pack"][k] == float(row[k]) for k in ("series", "parallel", "lossKwh"))
    ):
        raise ValueError("Inconsistent archived mission " + key)
    errors = verify_history(pair.tetra, data, history, folder)
    prefix = key + "/"
    add(prefix + "battery.json", encoded(data))
    add(prefix + "loads.stl", pair.grid.stl, pair.report["stlSHA256"])
    add(prefix + "loads.tet", pair.tetra, pair.report["tetraSHA256"])
    for name in (
        "history.csv",
        "transient.json",
        "solid.vtk.series",
        *(f"solid-{i:03}.vtk" for i in range(len(history["legEnds"]))),
    ):
        add(prefix + name, folder / name)
    return {
        "id": key,
        "series": data["pack"]["series"],
        "parallel": data["pack"]["parallel"],
        "sizingPeakC": data["pack"]["peakC"],
        "targetC": data["thermal"]["maxCellC"],
        "peakCellC": history["peakCellC"],
        "peakTimeS": history["peakTimeS"],
        "endCellC": history["legEnds"][-1]["cellC"],
        **errors,
    }


def histories(add, directory):
    report = read(directory / "report.json")
    name = directory / "survey.csv"
    if (
        not report["saveHeat"]
        or report["resolution"] != 24
        or report["scale"] != 8
        or file_hash(name) != report["tableSHA256"]
    ):
        raise ValueError("Use the verified survey at resolution 24 with --save-heat")
    add("report.json", directory / "report.json")
    add("survey.csv", name, report["tableSHA256"])
    with name.open(encoding="utf-8", newline="") as f:
        items = list(csv.DictReader(f))
    results = []
    for row in items:
        if row["transient"] == "solved":
            summary = transient_check(row, directory / "thermal" / row["id"], add)
            results.append(summary)
            print(
                len(results), row["id"], summary["cellErrorK"], summary["solidErrorK"], flush=True
            )
    if not results or len(results) != report["states"]["transient"]["solved"]:
        raise ValueError("Expected all solved battery cases")
    from io import StringIO

    s = StringIO()
    c = csv.DictWriter(s, fieldnames=list(results[0]), lineterminator="\n")
    c.writeheader()
    c.writerows(results)
    raw = s.getvalue().encode("utf-8")
    add("time-checks.csv", raw)
    return raw


def reselected(add, directory):
    """Deliver the complete integer search and every selected mission."""
    import gzip

    from .benchmark_sizing import evaluate
    from .sizing_web import key_check, rows

    data = SRC / "survey"
    prior = {
        r["id"]: r
        for r in rows(gzip.decompress((data / "survey.csv.gz").read_bytes()))
        if r["transient"] == "solved" and float(r["peakCellC"]) > float(r["targetC"])
    }
    stored = (data / "sizing.csv").read_bytes()
    selected = rows(stored)
    if [r["id"] for r in selected] != list(prior) or stored != (
        directory / "sizing.csv"
    ).read_bytes():
        raise ValueError("Expected the complete sizing table")
    add("sizing.csv", stored)
    for item in selected:
        key = key_check(item["id"])
        case = directory / key
        if not (case / "selection.json").is_file():
            raise ValueError("Missing search " + key)
        checked = evaluate(directory, prior[key])
        if any(str(checked[k]) != item[k] for k in item):
            raise ValueError("Search does not match the published selection")
        for name in (
            "comparison.json",
            "selection.json",
            "battery.json",
            "loads.stl",
            "loads.tet",
            "evaluations.csv",
        ):
            digest = {
                "evaluations.csv": item["tableSHA256"],
                "loads.tet": prior[key]["tetraSHA256"],
            }.get(name)
            add(key + "/" + name, case / name, digest)
        count = len(read(case / "mission/transient.json")["legEnds"])
        for name in (
            "history.csv",
            "transient.json",
            "solid.vtk.series",
            *(f"solid-{i:03}.vtk" for i in range(count)),
        ):
            add(key + "/mission/" + name, case / "mission" / name)


def margin_results(add, directory):
    """Review the discrete choices, then add the reduced-contact solution and VTKs."""
    from .benchmark_margin import audit, lib
    from .sizing_web import key_check, rows

    src = SRC / "survey"
    summary = (src / "margin.csv").read_bytes()
    checks = rows((src / "time-checks.csv").read_bytes())
    if (directory / "margin.csv").read_bytes() != summary:
        raise ValueError("Different set of margin searches")
    add("margin.csv", summary)
    add("thresholds.csv", src / "thresholds.csv")
    add("sensitivity.csv", src / "sensitivity.csv")
    add("sizing-sensitivity.csv", src / "sizing-sensitivity.csv")
    for item, expected in zip(rows(summary), checks, strict=True):
        key = key_check(item["id"])
        if key != expected["id"]:
            raise ValueError("Margin search order changed")
        case = directory / key
        verified = audit(key, lib.design(key, archived=True), case, float(expected["targetC"]) - 1)
        for k, value in verified.items():
            if str(value) != item[k]:
                raise ValueError("Publication differs from the audited result")
        for fname in ("counts.csv", "samples.csv"):
            if fname == "samples.csv" and item["state"] != "ok":
                continue
            ref = src / "margin" / (key + "-" + fname)
            add(key + "/" + fname, case / fname, file_hash(ref))
        if item["state"] != "ok":
            continue
        for fname in ("battery.json", "loads.stl", "loads.tet"):
            add(key + "/" + fname, case / fname)
        count = len(read(case / "mission/transient.json")["legEnds"])
        for fname in (
            "history.csv",
            "transient.json",
            "solid.vtk.series",
            *(f"solid-{i:03}.vtk" for i in range(count)),
        ):
            add(key + "/mission/" + fname, case / "mission" / fname)


def heat(add, steady, transient):
    import meshio

    from .verify_transient import assemble, verify_response
    from .verify_wall_heat import check

    comparison = SRC / "thermal/comparison.csv"
    add("thermal/comparison.csv", comparison)
    with comparison.open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            key = row["variant"]
            folder = steady / key
            record = SRC / "thermal" / (key + ".json")
            item = read(record)
            if (
                read(folder / "settings.json") != item["settings"]
                or item["recipeSHA256"] != file_hash(SRC / item["run"] / "loads.json")
                or check(folder / "solid.vtk", folder / "skin.vtk", item["settings"])
                != item["verification"]
            ):
                raise ValueError(f"Steady thermal verification failed for {key}")
            add(f"thermal/{key}/case.json", record)
            for name in ("settings.json", "solid.vtk", "skin.vtk"):
                add(f"thermal/{key}/{name}", folder / name)
    src = SRC / "transient"
    tests = read(src / "check.json")
    add("transient/check.json", src / "check.json")
    for name, signature in tests["files"].items():
        add("transient/" + name, src / name, signature)
    job = J.Job.read(src / "job.zip")
    wall = SRC / tests["source"] / "loads.json"
    add("transient/loads.json", wall, tests["wallSHA256"])
    for row in tests["responses"]:
        for prefix in ("", "isothermal-"):
            key = prefix + row["case"]
            folder = transient / key
            report = read(folder / "transient.json")
            leg = row["leg"]
            sequence = report["legEnds"]
            end = sequence[leg + 1]
            field = meshio.read(folder / "cruise.vtk")
            system = assemble(job.tetra, report["parameters"])
            frames = [None] * len(sequence)
            frames[leg + 1] = (end["index"], field.point_data["temperature_C"].ravel())
            checks = verify_response(folder, system, report, frames, recipe=wall)
            values = read(folder / "response.json")["stats"]
            if (
                report["job"] != job.metadata
                or end["cellC"] != row["cellC"]
                or not all(v == row[prefix + k] for k, v in checks.items())
                or not all(
                    values[k] == row[prefix + k]
                    for k in ("maxDispMm", "maxMisesMPa", "relative", "minJ")
                )
            ):
                raise ValueError(f"Response verification failed for {key}")
            for name in (
                "response.json",
                "response-solid.vtk",
                "response-skin.vtk",
                "response-section.vtk",
                "response-section.csv",
                "transient.json",
                "cruise.vtk",
            ):
                add(f"cruise/{key}/{name}", folder / name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(required=True, dest="mode")
    for cmd in ("raw", "results", "thermal", "histories", "resized", "margin", "verify"):
        sub = modes.add_parser(cmd)
        sub.add_argument("archive", type=Path)
        if cmd == "raw":
            sub.add_argument("study")
            sub.add_argument("run", type=Path)
            sub.add_argument(
                "--grid", type=Path, help="Original DPW5 L1 HEX UGRID for full-span HEX8"
            )
        if cmd == "results":
            sub.add_argument(
                "--exchange", nargs=2, metavar=("ID", "FOLDER"), action="append", required=True
            )
        if cmd == "thermal":
            sub.add_argument("steady", type=Path, help="benchmark_wall_heat --vtk output")
            sub.add_argument("transient", type=Path, help="benchmark_transient --vtk output")
        if cmd in ("resized", "margin"):
            sub.add_argument("directory", type=Path)
        if cmd == "histories":
            sub.add_argument("survey", type=Path)
            sub.add_argument("--checks", type=Path, help="Also copy the BDF comparison CSV here")
    args = parser.parse_args()
    if args.mode == "verify":
        verify_zip(args.archive)
        print(f"{file_hash(args.archive)}  {args.archive.name}")
        return
    with archive(args.archive) as add:
        if args.mode == "raw":
            if study(args.study)[1]["geometry"] == "rans":
                if args.grid is None:
                    parser.error("Use --grid")
                hex_case(add, args.run, args.grid, args.study)
            else:
                raw(add, args.study, args.run)
        elif args.mode == "results":
            for key, directory in sorted(args.exchange):
                include_exchange(add, key, Path(directory))
            if {k for k, _ in args.exchange} == {
                p.parent.name for p in SRC.glob("sa-*/study.json")
            }:
                add("comparison.csv", SRC / "comparison.csv")
                for name in ("levels.csv", "README.md"):
                    if (SRC / name).is_file():
                        add("studies/" + name, SRC / name)
        elif args.mode == "thermal":
            heat(add, args.steady, args.transient)
        elif args.mode == "margin":
            margin_results(add, args.directory)
        elif args.mode == "resized":
            reselected(add, args.directory)
        elif args.mode == "histories":
            table = histories(add, args.survey)
    if args.mode == "histories" and args.checks:
        args.checks.write_bytes(table)


if __name__ == "__main__":
    main()
