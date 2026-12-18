"""Check the V15 archive against independent load-step, shear and transfer solves.

The seven input directories are CLI results. The three base cases include
both kinematics. Only the step-count check needs a second nonlinear solve.
"""

import argparse
import json
from hashlib import sha256
from pathlib import Path

import numpy as np

from .benchmark_crm import write
from .pack_wingbox import MEMBER, collect, inspect


def read(directory, law):
    r = json.loads((directory / "report.json").read_bytes())
    if r["memberSHA256"] != MEMBER:
        raise ValueError("Different source deck")
    csv = directory / (law + "-nodes.csv")
    vtk = directory / (law + ".vtk")
    for f in (csv, vtk):
        if r["files"][f.name] != sha256(f.read_bytes()).hexdigest():
            raise ValueError("Replaced results in " + str(directory))
    inspect(vtk.read_bytes(), r, law)
    a = np.loadtxt(csv, delimiter=",", skiprows=1)
    if a.shape != (13858, 16) or not np.isfinite(a).all():
        raise ValueError("Missing grid results")
    return r, a


def compare(name, law, reference, variant):
    base, x = read(reference, law)
    other, y = read(variant, law)
    s, t = base["settings"].copy(), other["settings"].copy()
    load = base["loading"]
    alt = other["loading"]
    if name == "steps":
        if not (law == "nonlinear" and s.pop("steps") == 4 and t.pop("steps") == 8):
            raise ValueError("Expected four and eight nonlinear steps")
    elif name == "shear":
        if not (s.pop("shear") == 1e6 and t.pop("shear") == 1e4):
            raise ValueError("Expected the two transverse shear factors")
    elif name.startswith("support"):
        if (
            load["inputSHA256"] != alt["inputSHA256"]
            or alt["neighbors"] != int(name[7:])
            or load["neighbors"] != 48
            or load["wallLoad"] != "total"
            or alt["wallLoad"] != "total"
        ):
            raise ValueError("Mismatch in RANS source or support")
        # Only linear solutions are compared, independent of nominal steps.
        s.pop("steps")
        t.pop("steps")
    else:
        raise ValueError("Unknown sensitivity")
    if s != t or not np.array_equal(x[:, :4], y[:, :4]):
        raise ValueError("Different node ordering or solver settings")
    if name in ("steps", "shear"):
        if load != alt or not np.array_equal(x[:, 10:13], y[:, 10:13]):
            raise ValueError("Static input load changed")
    else:

        def net(z):
            f = z[:, 10:13]
            return np.r_[f.sum(0), np.cross(z[:, 1:4], f).sum(0)]

        if np.max(np.abs(net(x) - net(y))) > 1e-5:
            raise ValueError("Total force or moment changed with support")
    a, b = base["results"][law], other["results"][law]
    d = y[:, 4:7] - x[:, 4:7]
    relative = np.linalg.norm(d) / np.linalg.norm(x[:, 4:7])
    delta = np.linalg.norm(d, axis=1).max()
    if name == "steps" and relative > 1e-6 or name == "shear" and relative > 1e-4:
        raise ValueError("Excessive load step or shear sensitivity")
    return {
        "test": name,
        "kinematics": law,
        "referenceM": a["maxDispM"],
        "variantM": b["maxDispM"],
        "peakChangePct": 100 * (b["maxDispM"] / a["maxDispM"] - 1),
        "maxNodeDifferenceM": delta,
        "relativeL2": relative,
        "relativeResidual": b["relativeResidual"],
        "relativeMoment": b["relativeMoment"],
        "strainEnergyJ": b["strainEnergyJ"],
        "shellMeanMembranePeakMPa": b["shellMembranePeakMPa"],
        "beamAxialMinMPa": b["beamAxialMinMPa"],
        "beamAxialMaxMPa": b["beamAxialMaxMPa"],
        "variantNodeSHA256": other["files"][law + "-nodes.csv"],
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("gvw", "viscous", "normal", "eight", "shear", "support24", "support96"):
        p.add_argument(key, type=Path)
    p.add_argument("--output", type=Path, help="Create a new verified example directory")
    a = p.parse_args()
    checks = [
        compare("steps", "nonlinear", a.gvw, a.eight),
        compare("shear", "linear", a.gvw, a.shear),
    ]
    for n in (24, 96):
        name = "support" + str(n)
        checks.append(compare(name, "linear", a.viscous, getattr(a, name)))
    for r in checks:
        print(
            r["test"], "max |delta u| (m)", r["maxNodeDifferenceM"], "relative L2", r["relativeL2"]
        )
    if a.output:
        a.output.mkdir(parents=True, exist_ok=False)
        for key in ("gvw", "viscous", "normal"):
            collect(key, getattr(a, key), a.output)
        write(a.output / "checks.csv", checks)


if __name__ == "__main__":
    main()
