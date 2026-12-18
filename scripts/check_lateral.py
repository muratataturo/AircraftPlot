"""Measure the sensitivity of peak stress to the unsymmetric structural grid.

Use the two independently converged ±3° wall loads on exactly the same
structure. Reflect each in turn and conservatively distribute it onto the
same discretization. This is a load diagnostic, not another CFD solution.
"""

import argparse
import json
import math
from importlib import import_module
from pathlib import Path

from .benchmark_crm import write
from .benchmark_fin import volume


def solve(body, settings, cp, values, reverse):
    import numpy as np

    kernel = volume.Kernel(384)
    kernel.mesh(body.triangles, settings["resolution"], 0)
    kernel.call("reference", settings["mountPct"] / 100)
    a, b = (
        math.radians(settings["angle"]),
        math.radians(settings["sideslip"] * (-1 if reverse else 1)),
    )
    kernel.call(
        "skin_pressure",
        kernel.doubles(cp),
        len(cp),
        body.area_m2,
        math.cos(a) * math.cos(b),
        math.sin(b),
        math.sin(a) * math.cos(b),
    )
    kernel.call("skin_traction", kernel.doubles(values.ravel()), len(values), 0)
    kernel.tetra_mesh(body.tetra)
    kernel.call("fem_init", *volume.solid_parameters(body, settings, body))
    while kernel.call("fem_next"):
        pass
    info = kernel.info()
    if info["relative"] > settings["tolerance"] or info["minJ"] <= 0:
        raise ValueError("Check the reflected equilibrium")
    fields = volume.capture(kernel, info, True, False)
    stress = fields["Mises"]
    tet = np.asarray(fields["Tets"]).reshape(-1, 4)
    points = np.asarray(fields["Points"]).reshape(-1, 3)
    k = int(np.argmax(stress))
    xyz = points[tet[k]].mean(0)
    displacement = np.linalg.norm(np.asarray(fields["Disp"]).reshape(-1, 3), axis=1)
    diag = volume.stress_diagnostics(stress, fields["Volumes"], fields["Tets"], fields["Held"])
    return {
        **{k: info[k] for k in ("meanLift", "meanDrag", "relative", "maxDispMm", "maxMisesMPa")},
        **diag,
        "peakStressX": xyz[0],
        "peakStressY": xyz[1],
        "peakStressZ": xyz[2],
        "peakDispY": points[displacement.argmax(), 1],
    }


def compare(folder):
    import numpy as np

    projection = import_module(volume.__name__ + ".rans.projection")
    rows = []
    mesh = None
    for name in ("fin85n", "fin85p"):
        case = json.loads((folder / (name + ".json")).read_bytes())
        audit = json.loads((folder / (name + "-integrals.json")).read_bytes())
        p = case["pressure"]
        body = volume.Surface.load(
            folder / "loads.stl",
            area_m2=case["geometry"]["areaM2"],
            expected=case["geometry"]["sha256"],
            pressure=p,
            tetra=folder / "loads.tet",
            expected_tetra=case["tetraSha256"],
        )
        cfg = volume.settings(case["volume"]["settings"])
        if cfg["law"] != "neo" or cfg["mode"] != "coupled" or cfg["pressureGrid"] != "tet4":
            raise ValueError("Expected the original finite-strain pressure case")
        x = np.asarray(body.triangles).reshape(-1, 10)[:, :9].reshape(-1, 3, 3)
        pts, first, tri = np.unique(
            x.reshape(-1, 3), axis=0, return_index=True, return_inverse=True
        )
        order = first.argsort()
        tri = tri.reshape(-1, 3)
        cp = np.asarray(p["cp"])
        # Pressure-only Euler measurement, integrated on the original skin.
        a = -np.cross(x[:, 1] - x[:, 0], x[:, 2] - x[:, 0]) / 6
        loads = np.zeros_like(pts)
        for i in range(3):
            np.add.at(loads, tri[:, i], a * cp[i::3, None])
        sign = np.array([1, -1, 1])
        if mesh is None:
            mesh = case["tetraSha256"]
            ids, weights, gap = projection.project(pts * sign, x)
        if mesh != case["tetraSha256"]:
            raise ValueError("Use one common structural grid")
        for reverse in (False, True):
            force, corr = (
                projection.nodal(pts * sign, loads * sign, pts, tri, ids, weights)
                if reverse
                else (loads, 0.0)
            )
            vectors = np.zeros((len(first), 9))
            vectors[:, 0] = first[order]
            vectors[:, 1:4] = force[order]
            data = solve(body, cfg, cp, vectors, reverse)
            if (
                max(abs(data[k] - audit[c]) for k, c in (("meanLift", "CL"), ("meanDrag", "CD")))
                > 1e-7
            ):
                raise ValueError("Reflected transfer does not preserve projected forces")
            rows.append(
                {
                    "case": name,
                    "reflected": int(reverse),
                    "sideslip": p["sideslip"] * (-1 if reverse else 1),
                    "gapMaxM": float(gap.max()) if reverse else 0,
                    "relativeCouple": corr,
                    **data,
                }
            )
            print(
                name,
                reverse,
                data["maxDispMm"],
                data["maxMisesMPa"],
                data["misesP99MPa"],
                flush=True,
            )
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    write(args.output, compare(args.folder))
