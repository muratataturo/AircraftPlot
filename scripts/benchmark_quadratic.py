"""Compare linear and quadratic tetrahedra with one archived full-span CFD load.

Only the structural solve is repeated. No CFD executable or network needed.
The optional direct-wall check uses the raw SU2 solution and NASA UGRID.
"""

import argparse
import gzip
import json
import struct
from hashlib import sha256
from importlib import import_module
from pathlib import Path

import numpy as np

from .lift_web import ROOT, VOLUME, read

V = import_module(VOLUME)
q = import_module(VOLUME + ".quadratic")
sec = import_module(VOLUME + ".sections10")
resultants = import_module(VOLUME + ".resultants")
layout = import_module(VOLUME + ".rans.pressure").LAYOUT
DATA = ROOT / "examples/volume"
SOURCE = DATA / "prisms/sa-cl-131"


def baseline(source=SOURCE, geometry=DATA / "rans"):
    record = read(source / "loads.json")
    body = V.Surface.load(
        geometry / "loads.stl",
        area_m2=record["geometry"]["areaM2"],
        pressure=record["pressure"],
        expected=record["geometry"]["sha256"],
        tetra=geometry / "loads.tet",
        expected_tetra=record["tetraSha256"],
    )
    sol = V.solve(body, dict(record["volume"]["settings"], wallLoad="total"), budget=384)
    if (
        sol.stats["solidState"] != "converged"
        or sol.inputs["law"] != "neo"
        or sol.stats["loadFactor"] != 1
    ):
        raise ValueError("Expected the full, converged neo-Hookean reference solution")
    f = sol.fields
    sp = q.Space(
        np.asarray(f["Points"]).reshape(-1, 3),
        np.asarray(f["Tets"]).reshape(-1, 4),
        f["Held"],
    )
    face = sec.Surface.from_nodal(
        sp,
        np.asarray(f["Boundary"]).reshape(-1, 3),
        np.asarray(f["Load"]).reshape(-1, 3),
    )
    return sol, face


def wall_forces(space, faces, points, forces):
    """Sensitivity to direct P2 transfer of the individual CFD wall forces.

    Keep the three original vertex forces of the gap-correcting couple.
    Add quadratic virtual work at the projected contact point only.
    """
    projection = import_module(VOLUME + ".rans.projection")
    face, weights, gap = projection.project(points, space.xyz[faces])
    if gap.max() > 0.05:
        raise ValueError("Wall too far from the structural surface")
    corner, relative = projection.nodal(points, forces, space.xyz, faces, face, weights)
    key = space.codes(faces[face][:, q.FACE_EDGES])
    ix = np.searchsorted(space.keys, key)
    if ix.max() >= len(space.keys) or not np.array_equal(space.keys[ix], key):
        raise ValueError("Missing structural edge")
    edge = 4 * np.prod(weights[:, q.FACE_EDGES], axis=2)
    loads = space.zeros()
    loads[: space.n] = corner
    np.add.at(loads, space.n + ix, edge[:, :, None] * forces[:, None])
    return loads, {
        "points": len(points),
        "gapM": float(gap.max()),
        "relativeCouple": float(relative),
    }


def wall_reference(grid, run):
    transfer = import_module(VOLUME + ".rans.coupling")
    audit, wall, _ = transfer.inspect_wall(grid, run, normal_stress=True)
    x, _, p, t, _, normal = wall
    return np.stack((x, (p + t + normal) * audit["scales"]["dynamicPa"]), axis=1)


def solve(face, force=None, rule=4, initial=None):
    def progress(data):
        print(
            f"Q{rule}  Newton {data['newton']:.0f}  PCG {data['iterations']:.0f}  residual {data['relative']:.5g}",
            flush=True,
        )

    return q.solve(
        face.space,
        face.forces if force is None else force,
        rule=rule,
        initial=initial,
        tolerance=2e-8,
        limit=4000,
        progress=progress,
        batch=500,
    )


def measure(points, disp):
    norm = np.linalg.norm(disp, axis=1)
    i = int(norm.argmax())
    return {
        "peakMm": float(norm[i] * 1000),
        "atNode": i,
        "atM": points[i].tolist(),
        "vectorM": disp[i].tolist(),
    }


def volume_check(model, solution):
    """Integrate element forces again with NumPy, including support nodes."""
    sp = model.space
    xyz = np.vstack((sp.xyz, sp.midpoints()))
    u = sp.lagrange(solution.coefficients)
    inner = sp.physical_forces(solution.internal)
    physical = sp.zeros()
    for idx in np.array_split(np.arange(len(sp.cells)), max(1, len(sp.cells) // 768)):
        np.add.at(physical, sp.cells[idx], model.internal(idx))
    err = float(np.max(abs(inner - physical)))
    applied = sp.physical_forces(model.surface.forces)
    reactions = inner - applied
    reactions[~sp.fixed] = 0
    total = resultants.wrench(xyz + u, applied + reactions, np.zeros(3))
    free = ~sp.fixed
    rel = float(np.linalg.norm((physical - applied)[free]) / np.linalg.norm(applied[free]))
    if not (
        err < 0.001
        and rel < 1e-6
        and np.linalg.norm(total[:3]) < 0.01
        and np.linalg.norm(total[3:]) < 0.2
    ):
        raise ValueError(f"Independent force recovery failed {err} {rel} {total}")
    return {
        "relativePhysical": rel,
        "internalMaxN": err,
        "imbalance": resultants.named(total),
    }


def section(model, y, side):
    item = model.cut(y, side, samples=True)
    values = item.pop("samples")
    w = values["weightsM2"]
    syy = (values["cauchyPa"][:, :, 1, 1] * w).sum(1) / w.sum(1)
    return item, values["cell"], values["triangles"], syy


def peak_difference(sp, a, b):
    return float(np.linalg.norm(sp.lagrange(a - b), axis=1).max() * 1e6)


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def binary(path, header, *arrays):
    data = struct.pack("<8I", *header) + b"".join(
        np.ascontiguousarray(a, dtype=t).tobytes() for a, t in arrays
    )
    with (
        path.open("wb") as out,
        gzip.GzipFile(filename="", fileobj=out, mode="wb", mtime=0) as f,
    ):
        f.write(data)
    return sha256(data).hexdigest()


def write_results(root, source, base, surface, main, high, wall=None):
    """Keep 64-bit solver inputs separate from compact display coordinates."""
    sp = surface.space
    root.mkdir(exist_ok=True, parents=True)
    xyz = np.vstack((sp.xyz, sp.midpoints()))
    u4 = np.asarray(base.fields["Disp"]).reshape(-1, 3)
    u10 = sp.lagrange(main.coefficients)
    first = sec.SectionModel(surface, u4, linear_space=True)
    second = sec.SectionModel(surface, main.coefficients)
    quad = sec.SectionModel(surface, high.coefficients, rule=14)
    original = np.asarray(base.fields["Stress"]).reshape(-1, 6)
    cauchy = original[:, [0, 3, 5, 3, 1, 4, 5, 4, 2]].reshape(-1, 3, 3) * 1e6
    check4 = resultants.Airframe(sp.xyz, u4, sp.tets, cauchy, {"applied": surface.forces[: sp.n]})
    selected = (
        "minJ",
        "maxJ",
        "newton",
        "relative",
        "strainEnergyJ",
        "nodes",
        "fixedNodes",
        "dofs",
        "meshVolume",
    )
    audit = read(source / "audit.json")
    t4 = dict(**measure(sp.xyz, u4), stats={key: base.stats[key] for key in selected})
    t10 = dict(
        **measure(xyz, u10),
        stats=main.stats,
        history=main.history,
        check=volume_check(second, main),
    )
    t14 = dict(
        **measure(xyz, sp.lagrange(high.coefficients)),
        stats=high.stats,
        history=high.history,
        maxDifferenceUm=peak_difference(sp, high.coefficients, main.coefficients),
    )
    data = {
        "schema": "quadratic-bending/1",
        "source": source.name,
        "geometry": audit["tetraSHA256"],
        "loads": digest(source / "loads.json"),
        "solver": digest(Path(q.__file__).with_suffix(".wasm")),
        "flow": {
            **audit["configuration"],
            **audit["full"],
            "dynamicPa": audit["scales"]["dynamicPa"],
            "cells": int(base.stats["solverCells"]),
            "iterations": audit["iterations"],
            "logRho": audit["logRho"],
        },
        "material": {
            "youngGPa": base.inputs["youngGpa"],
            "poisson": base.inputs["poisson"],
            "law": "neo",
        },
        "mesh": {
            "vertices": sp.n,
            "nodes": sp.count,
            "clamped": int(sp.fixed.sum()),
            "tetrahedra": len(sp.tets),
            "faces": len(surface.faces),
            "surfaceVertices": len(np.unique(surface.faces)),
        },
        "tet4": t4,
        "tet10": t10,
        "fourteen": t14,
        "rows": [],
    }
    if wall is not None:
        direct, ds = wall
        data["direct"] = dict(
            **ds,
            **measure(xyz, sp.lagrange(direct.coefficients)),
            stats=direct.stats,
            maxDifferenceUm=peak_difference(sp, direct.coefficients, main.coefficients),
        )
    cells, tiles, s4, s10 = [], [], [], []
    for eta, wbl, _ in layout:
        for side in (-1, 1):
            y = side * 0.0254 * wbl
            a, ids, tri, sigma = section(first, y, side)
            b, ids_b, tri_b, tau = section(second, y, side)
            c = quad.cut(y, side)
            ref = check4.cut(y, side)
            np.testing.assert_allclose(
                list(ref["fromPlane"].values()),
                list(a["fromPlane"].values()),
                rtol=1e-9,
                atol=3e-5,
            )
            np.testing.assert_array_equal(ids, ids_b)
            np.testing.assert_array_equal(tri, tri_b)
            for item in (a, b, c):
                if max(abs(d) for d in item["nodeDifference"].values()) > 0.01:
                    raise ValueError("Imbalance at outboard nodes")
            data["rows"].append(
                {
                    "eta": eta,
                    "wblIn": wbl,
                    "side": side,
                    "yM": y,
                    "triangles": len(ids),
                    "tet4": a,
                    "tet10": b,
                    "fourteen": c,
                }
            )
            cells.append(ids)
            tiles.append(tri[:, :, [0, 2]])
            s4.append(sigma)
            s10.append(tau)
    tile = np.concatenate(tiles)
    ids = np.concatenate(cells)
    vertices, panel = np.unique(surface.faces, return_inverse=True)
    header = (
        0x30315451,
        1,
        sp.n,
        sp.count,
        len(sp.cells),
        len(surface.faces),
        len(vertices),
        len(ids),
    )
    data["modelSHA256"] = binary(
        root / "model.bin.gz",
        header,
        (sp.xyz, "<f8"),
        (surface.corners, "<f8"),
        (tile, "<f8"),
        (sp.cells, "<i4"),
        (sp.edge, "<i4"),
        (surface.nodes, "<i4"),
        (ids, "<i4"),
        (sp.fixed, "u1"),
    )
    data["viewSHA256"] = binary(
        root / "view.bin.gz",
        header,
        (vertices, "<i4"),
        (panel, "<i4"),
        (sp.xyz[vertices], "<f4"),
        (u4[vertices], "<f4"),
        (u10[vertices], "<f4"),
        (tile, "<f4"),
        (np.concatenate(s4), "<f4"),
        (np.concatenate(s10), "<f4"),
    )
    (root / "comparison.json").write_text(
        json.dumps(data, indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    parser.add_argument("--source", type=Path, default=SOURCE)
    parser.add_argument(
        "--wall",
        type=Path,
        help="Raw wall points and forces from the companion archive",
    )
    parser.add_argument("--ugrid", type=Path, help="NASA REV01 L1 UGRID")
    parser.add_argument("--su2", type=Path, help="Corresponding converged run directory")
    parser.add_argument(
        "--fields",
        type=Path,
        help="Also export quadratic VTU files and a multiblock view",
    )
    args = parser.parse_args()
    if bool(args.ugrid) != bool(args.su2) or (args.wall and args.ugrid):
        parser.error("Use either --wall or --ugrid together with --su2")
    if args.out.exists() or (args.fields and args.fields.exists()):
        parser.error("Choose new output directories")
    b, face = baseline(args.source)
    sp = face.space
    main = solve(face)
    high = solve(face, rule=14, initial=main.coefficients)
    raw = None
    wall = None
    if args.wall or args.ugrid:
        raw = (
            np.load(args.wall, allow_pickle=False)
            if args.wall
            else wall_reference(args.ugrid, args.su2)
        )
        force, params = wall_forces(sp, face.faces, raw[:, 0], raw[:, 1])
        difference = float(np.abs(force[: sp.n] - face.forces[: sp.n]).max())
        if difference > 1e-7:
            raise ValueError("Wall forces do not reproduce the reference vertex loads")
        wall = (
            solve(face, force=force, initial=main.coefficients),
            dict(params, vertexErrorN=difference),
        )
    data = write_results(args.out, args.source, b, face, main, high, wall)
    from .quadratic_web import csv_bytes

    (args.out / "sections.csv").write_bytes(csv_bytes(data))
    if args.fields:
        from .package_quadratic import fields

        fields(args.fields, b, face, main, high, raw)
    print({key: data[key]["peakMm"] for key in ("tet4", "tet10", "fourteen")})


if __name__ == "__main__":
    main()
