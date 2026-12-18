"""Independent comparisons with the NASA NTF 197 and AIAA DPW4 wind-tunnel tables.

See examples/volume/crm/README.md for sources and run commands. No external program
or network request is started by the module. Nominal Mach bins are compared at
the same incidence, with a separate interpolation within each repeat.
"""

import argparse
import csv
import json
import math
import shutil
from hashlib import sha256
from importlib import import_module
from itertools import pairwise
from pathlib import Path
from statistics import fmean

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "iaea" if (ROOT / "iaea").exists() else "aircraftplot"
su2 = import_module(PACKAGE + ".creative.volume.su2")
crm = import_module(PACKAGE + ".creative.volume.crm")

# Test 197 configuration 2 is WBPN and 3 is WB with horizontal tail at 0 deg.
RUNS = {
    "wbnp": {70: [69, 78, 80], 85: [74, 79, 81], 87: [77]},
    "wbt": {70: [87, 96, 98], 85: [92, 97, 99], 87: [95]},
}
# Published DPW4 untrimmed, fixed-CL interpolation points. Compare at the
# reported angle, not by retuning numerical incidence until CL matches.
DPW = {"wb": (2.791, 0.500, 0.02489), "wbt": (3.028, 0.500, 0.02672)}
URL = "https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/2014/10/t197R{}.csv"
DPW_URL = "https://www.aiaa-dpw.org/Workshop4/wind_tunnel_data_4.html"


def settings():
    for prefix, shape in (("np", "wbnp"), ("tail", "wbt")):
        yield prefix + "85", shape, 85, 2.5, "NTF197"
        for tag, m, alpha in (("70", 70, 2.5), ("87", 87, 2.5), ("a30", 85, 3.0), ("a35", 85, 3.5)):
            yield prefix + "-" + tag, shape, m, alpha, "NTF197"
    for key, shape in (("wb-dpw", "wb"), ("tail-dpw", "wbt")):
        yield key, shape, 85, DPW[shape][0], "DPW4"


def prepare(archive, destination):
    """Make one independent CAD-derived mesh per experimental configuration."""
    destination.mkdir(parents=True, exist_ok=False)
    first = {}
    for key, shape, m, angle, _ in settings():
        case = destination / key
        if shape in first:
            case.mkdir()
            base = first[shape]
            for f in ("fluid.su2", "mesh.json"):
                shutil.copyfile(base / f, case / f)
            cfg = (base / "wing.cfg").read_text(encoding="ascii")
            cfg = cfg.replace("MACH_NUMBER= 0.85\n", f"MACH_NUMBER= {m / 100:.2f}\n")
            cfg = cfg.replace("AOA= 2.5\n", f"AOA= {angle}\n")
            (case / "wing.cfg").write_text(cfg, encoding="ascii")
        else:
            data, info = crm.build(archive, configuration=shape, mesh="fine")
            (destination / (shape + ".stl")).write_bytes(data)
            su2.dump(destination / (shape + ".json"), info)
            body = su2.Surface.load(data, unit="m", area_m2=crm.REFERENCE_AREA)
            su2.prepare(
                case,
                body,
                mach=m / 100,
                angle=angle,
                sideslip=0.0,
                size=0.018,
                keep_surface=True,
                muscl=True,
                origin=crm.ORIGIN,
            )
            first[shape] = case
        print(key, shape, m / 100, angle, flush=True)


def interpolate(path, run, shape, m, angle):
    """Linear interpolation bracketing AWALL. No extrapolation or mixing of runs."""
    if shape not in RUNS or run not in RUNS[shape].get(m, ()):
        raise ValueError("Unexpected NTF run, Mach or configuration")
    points = []
    config = 2 if shape == "wbnp" else 3
    with path.open(encoding="utf-8-sig", newline="") as f:
        for values in csv.DictReader(f):
            row = {
                k: float(values[k])
                for k in (
                    "TEST",
                    "RUN",
                    "CONFIG",
                    "CONFT",
                    "CREYN",
                    "AWALL",
                    "MWALL",
                    "POINT",
                    "CLWALL",
                    "CDWALL",
                )
            }
            if not all(math.isfinite(x) for x in row.values()) or (
                row["TEST"] != 197
                or row["RUN"] != run
                or row["CONFIG"] != config
                or row["CONFT"] != (99 if config == 2 else 0)
                or not 4.8 <= row["CREYN"] <= 5.2
                or abs(row["MWALL"] - m / 100) > 0.01
            ):
                raise ValueError(f"Wrong NTF conditions in {path.name}")
            points.append(row)
    if len({p["POINT"] for p in points}) != len(points):
        raise ValueError(f"Duplicate sample in {path.name}")
    points.sort(key=lambda p: p["AWALL"])
    if any(a["AWALL"] >= b["AWALL"] for a, b in pairwise(points)):
        raise ValueError(f"Duplicate incidence in {path.name}")
    for left, right in pairwise(points):
        if left["AWALL"] <= angle <= right["AWALL"]:
            t = (angle - left["AWALL"]) / (right["AWALL"] - left["AWALL"])

            def value(k, weight=t, a=left, b=right):
                return (1 - weight) * a[k] + weight * b[k]

            return {
                "run": run,
                "left": int(left["POINT"]),
                "right": int(right["POINT"]),
                "low": left["AWALL"],
                "high": right["AWALL"],
                "weight": t,
                "CL0": left["CLWALL"],
                "CL1": right["CLWALL"],
                "CD0": left["CDWALL"],
                "CD1": right["CDWALL"],
                "CL": value("CLWALL"),
                "CD": value("CDWALL"),
                "M": value("MWALL"),
                "ReMillion": value("CREYN"),
                "sha256": sha256(path.read_bytes()).hexdigest(),
                "source": URL.format(run),
            }
    raise ValueError(f"Angle {angle} outside run {run}")


def write(path, rows):
    with path.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def measure(folder):
    samples = []
    refs = {}
    for key, shape, m, angle, source in settings():
        if source == "NTF197":
            points = []
            for run in RUNS[shape][m]:
                path = folder / f"t197R{run}.csv"
                result = interpolate(path, run, shape, m, angle)
                points.append(result)
                samples.append(
                    dict(case=key, shape=shape, nominalMach=m / 100, alpha=angle, **result)
                )
            cl = [r["CL"] for r in points]
            cd = [r["CD"] for r in points]
            refs[key] = {
                "repeats": len(points),
                "measuredCL": fmean(cl),
                "measuredCD": fmean(cd),
                "minCL": min(cl),
                "maxCL": max(cl),
                "minCD": min(cd),
                "maxCD": max(cd),
                "meanMach": fmean(r["M"] for r in points),
                "meanReMillion": fmean(r["ReMillion"] for r in points),
            }
        else:
            _, cl, cd = DPW[shape]
            refs[key] = {
                "repeats": "",
                "measuredCL": cl,
                "measuredCD": cd,
                "minCL": "",
                "maxCL": "",
                "minCD": "",
                "maxCD": "",
                "meanMach": "",
                "meanReMillion": "",
            }
    return refs, samples


def compare(directory, raw, out):
    refs, samples = measure(raw)
    outputs = []
    hashes = {}
    for key, shape, m, alpha, source in settings():
        case = directory / key
        cfg = su2.parameters(case)
        mesh = json.loads((case / "mesh.json").read_bytes())
        digest = sha256((case / "fluid.su2").read_bytes()).hexdigest()
        if (
            cfg["SOLVER"] != "EULER"
            or float(cfg["MACH_NUMBER"]) != m / 100
            or float(cfg["AOA"]) != alpha
            or float(cfg["SIDESLIP_ANGLE"]) != 0
            or cfg.get("MUSCL_FLOW") != "YES"
            or cfg.get("SLOPE_LIMITER_FLOW") != "BARTH_JESPERSEN"
            or cfg.get("NUM_METHOD_GRAD") != "GREEN_GAUSS"
            or cfg.get("LIMITER_ITER") != "100"
            or cfg.get("CONV_NUM_METHOD_FLOW") != "ROE"
            or not math.isclose(float(cfg["REF_AREA"]), crm.REFERENCE_AREA)
            or mesh["meshSha256"] != digest
            or mesh["warnings"]
            or hashes.setdefault(shape, digest) != digest
        ):
            raise ValueError(f"Unexpected CFD configuration at {key}")
        history = su2.history_row(case / "history.csv")
        if history["rms[Rho]"] > -8 or history["CD"] <= 0:
            raise ValueError(f"Unusable flow at {key}, do not compare")
        # Reintegrate the actual exterior pressures and check all force and
        # moment components before accepting the coefficients.
        result = su2.collect(case)
        r = refs[key]
        outputs.append(
            dict(
                case=key,
                source=source,
                configuration=shape,
                nominalMach=m / 100,
                alpha=alpha,
                **r,
                CL=result["CL"],
                CD=result["CD"],
                CLdiff=result["CL"] - r["measuredCL"],
                CDdiff=result["CD"] - r["measuredCD"],
                CLerrorPct=100 * (result["CL"] / r["measuredCL"] - 1),
                CDerrorPct=100 * (result["CD"] / r["measuredCD"] - 1),
                iterations=result["iterations"],
                logRho=result["logRho"],
                integralError=result["integrationError"],
                fluidCells=mesh["cells"],
                points=mesh["nodes"],
                facets=mesh["facets"],
                meshSHA256=digest,
            )
        )
    if len(set(hashes.values())) != len(hashes):
        raise ValueError("Each measured configuration needs its own mesh")
    out.mkdir(parents=True, exist_ok=True)
    write(out / "wind-tunnel.csv", outputs)
    write(out / "interpolation.csv", samples)
    return outputs


def main():
    p = argparse.ArgumentParser(description=__doc__)
    commands = p.add_subparsers(dest="command", required=True)
    build = commands.add_parser("prepare")
    build.add_argument("archive", type=Path)
    build.add_argument("directory", type=Path)
    read = commands.add_parser("compare")
    read.add_argument("directory", type=Path)
    read.add_argument("measurements", type=Path)
    read.add_argument("output", type=Path)
    commands.add_parser("sources")
    a = p.parse_args()
    if a.command == "prepare":
        prepare(a.archive, a.directory)
    elif a.command == "compare":
        for r in compare(a.directory, a.measurements, a.output):
            print(r["case"], r["CLdiff"], r["CDdiff"])
    else:
        for r in sorted(n for group in RUNS.values() for items in group.values() for n in items):
            print(URL.format(r))


if __name__ == "__main__":
    main()
