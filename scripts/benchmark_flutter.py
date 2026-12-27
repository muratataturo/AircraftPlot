"""Build the CRM V15 wing study, including independently reassembled design changes."""

import argparse
import gzip
from hashlib import sha256
from importlib import import_module
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ("iaea" if (ROOT / "iaea").is_dir() else "aircraftplot") + ".creative.volume.flutter."
study = import_module(PACKAGE + "study")
direct = import_module(PACKAGE + "direct")
files = import_module(PACKAGE + "files")
variation = import_module(PACKAGE + "variation")
aero = study.aero
OPTIONS = {
    "w32": {"count": 32},
    "rot0": {"rotations": False},
    "noedge": {"device_scale": 0.0},
    "skinUp": {"shell_a": 1.1},
    "skinDown": {"shell_a": 0.9},
    "sparDown": {"shell_b": 0.9},
    "sparUp": {"shell_b": 1.1},
    "light": {"device_scale": 0.9},
    "heavy": {"device_scale": 1.1},
    "low": {"shell_a": 0.9, "shell_b": 0.9, "device_scale": 1.1},
    "high": {"shell_a": 1.1, "shell_b": 1.1, "device_scale": 0.9},
}
GRIDS = {125: 0.5, 500: 1.0, 1125: 1.5, 2000: 2.0}


def batch(wing, path, names):
    """Solve the common pressure operator with multiple right-hand sides."""
    k = study.samples(wing, extended=True)
    lat = aero.lattice(wing.panels)
    models = {}
    for name in names:
        print("Structural modes", name, flush=True)
        models[name] = study.modes.solve(wing, **OPTIONS[name])
    basis = np.column_stack([item.vectors for item in models.values()])
    values, slope = aero.generalized(
        wing,
        lat,
        basis,
        k,
        block=175,
        progress=lambda x, _: print(f"{names[0]} k={x:.6g}", flush=True),
    )
    start = 0
    for name, model in models.items():
        stop = start + len(model.omega)
        table = study.Table(model, k, values[:, start:stop, start:stop], lat.grid["n"], slope)
        (path / (name + ".npz")).write_bytes(files.table_bytes(table))
        start = stop


def tables(wing, path):
    path.mkdir(exist_ok=True, parents=True)
    main = study.compute(wing, progress=lambda x, _: print(f"main k={x:.6g}", flush=True))
    (path / "w20.npz").write_bytes(files.table_bytes(main))
    batch(wing, path, list(OPTIONS)[:5])
    batch(wing, path, list(OPTIONS)[5:])


def validate_table(wing, name, table):
    opt = {"count": 20, "device_scale": 1.0, "rotations": True, "shell_a": 1.0, "shell_b": 1.0}
    opt.update(OPTIONS.get(name, {}))
    n = opt["count"]
    basis = table.basis
    if not (
        basis.summary["settings"] == opt
        and basis.vectors.shape == (wing.solid.x.size * 2, n)
        and len(basis.omega) == n
        and np.array_equal(table.k, study.samples(wing, extended=name != "w20"))
        and np.max(abs(basis.vectors[wing.solid.held.ravel()])) == 0
        and table.panels == 500
        and abs(table.lift_slope - 4.3093565) < 0.0001
        and np.allclose(
            [m["frequencyHz"] for m in basis.summary["modes"]], basis.omega / (2 * np.pi)
        )
    ):
        raise ValueError(f"Inconsistent source table {name}")


def sensitivity(wing, path, main):
    result = []
    for count in (2, 3, 4, 5, 6, 8, 10, 12, 16, 20):
        data = study.scan(wing, main, count=count)[0]
        result.append(dict(data, case="retained"))
    for damping in (0.005, 0.01, 0.02):
        result.append(dict(study.scan(wing, main, damping=damping)[0], case="damping"))
    for step in (0.004, 0.001, 0.0005):
        result.append(dict(study.scan(wing, main, step=step)[0], case="scan"))
    for name in OPTIONS:
        print("Independent scan", name, flush=True)
        table = files.read_table(path / (name + ".npz"))
        validate_table(wing, name, table)
        for n in [20, 24, 28, 32] if name == "w32" else [20]:
            info = table.basis.summary
            result.append(
                dict(
                    study.scan(wing, table, count=n)[0],
                    case=name,
                    massKg=info["mass"]["totalKg"],
                    settings=info["settings"],
                    firstHz=info["modes"][0]["frequencyHz"],
                    worst=max(m["residual"] for m in info["modes"]),
                )
            )
    return result


def checks(wing, table, model, scans):
    """Re-diagonalize the projected pencil and re-scan the complete k interval."""
    entries = []
    for name, opt in OPTIONS.items():
        if name in ("rot0", "noedge", "w32"):
            continue
        a, b, scale = (opt.get(k, 1.0) for k in ("shell_a", "shell_b", "device_scale"))
        reference = next(r for r in scans if r["case"] == name)
        s, _, kg = model.transform(wing, table, a, b, scale)
        if abs(kg - reference["massKg"]) > 1e-6:
            raise ValueError("Design mass check failed")
        [(q, p)] = s.neutral(wing.pressure.max())
        h = reference["neutral"][0]
        entries.append(
            {
                "case": name,
                "inputs": [a, b, scale, 0],
                "massKg": kg,
                "firstHz": s.omega[0] / (2 * np.pi),
                "pressurePa": q,
                "frequencyHz": p.hz,
                "relativePa": q / h["pressurePa"] - 1,
                "relativeHz": p.hz / h["frequencyHz"] - 1,
            }
        )
    for args in (
        (1, 1, 1, 0.02),
        (1.063, 0.957, 0.931, 0.012),
        (0.9, 0.9, 1.1, 0.02),
        (1.1, 1.1, 0.9, 0.02),
    ):
        s, _, kg = model.transform(wing, table, *args)
        [(q, p)] = s.neutral(wing.pressure.max())
        entries.append(
            {
                "case": "damped",
                "inputs": list(args),
                "massKg": kg,
                "firstHz": s.omega[0] / (2 * np.pi),
                "pressurePa": q,
                "frequencyHz": p.hz,
            }
        )
    return entries


def design_data(wing, main, model, reference):
    system = main.system(wing)
    k = main.k[(main.k >= 0.28) & (main.k <= 0.6)]
    data = (
        model.coefficients.astype("<f8").tobytes()
        + model.edge.astype("<f8").tobytes()
        + system.gaf(k).astype("<c16").tobytes()
        + system.gaf(k, 1).astype("<c16").tobytes()
    )
    meta = {
        "weights": model.weights.tolist(),
        "errors": model.errors,
        "k": k.tolist(),
        "reference": np.column_stack((reference.u.real, reference.u.imag)).tolist(),
    }
    return data, meta


def geometry(wing, main, traces, field):
    nodes = wing.solid.x
    quad, tri, _ = wing.solid.elements
    faces = np.vstack([quad.nodes[:, [0, 1, 2]], quad.nodes[:, [0, 2, 3]], tri.nodes])
    modes = main.basis.vectors.T.reshape(-1, len(nodes), 6)[:, :, :3]
    values = [
        (nodes, "<f4"),
        (faces, "<u4"),
        (modes, "<f4"),
        (files.coordinates(traces), "<c8"),
        (field.movement, "<c8"),
        (field.corners, "<f4"),
        (field.jump, "<c8"),
    ]
    return b"".join(a.astype(dtype).tobytes() for a, dtype in values)


def web(path, report, assets):
    path.mkdir(exist_ok=True, parents=True)
    fingerprints = {}
    for filename, data in assets.items():
        fingerprints[filename] = {"length": len(data), "sha256": sha256(data).hexdigest()}
        (path / (filename + ".gz")).write_bytes(gzip.compress(data, mtime=0))
    report["files"] = fingerprints
    (path / "study.json").write_bytes(files.encode(report))


def assemble(wing, folder, path, fields=None):
    main = files.read_table(folder / "w20.npz")
    validate_table(wing, "w20", main)
    print("Computing pressure branches", flush=True)
    analysis, traces, hits = study.scan(wing, main, track=True)
    [(_, reference)] = hits
    system = main.system(wing)
    grids = {}
    field_dir = path / "resolution"
    field_dir.mkdir()
    for n, scale in GRIDS.items():
        if fields:
            field = files.read_field(fields / f"grid-{n}.npz")
        else:
            field = direct.confirm(
                wing,
                main.basis.vectors,
                system,
                reference,
                scale=scale,
                compare=n == 500,
                progress=lambda n, step, k, q: print(n, step, k, q, flush=True),
            )
        if field.summary["panels"] != n:
            raise ValueError("Wrong field resolution")
        grids[n] = field
        (field_dir / f"grid-{n}.npz").write_bytes(files.field_bytes(field))
    print("Saving mode shapes and pressures", flush=True)
    field = grids[500]
    solution = files.solution(wing, main, analysis, traces, [field])
    files.write(path / "reference", solution)
    survey = sensitivity(wing, folder, main)
    print("Projecting stiffness, mass and pressure", flush=True)
    model = variation.reduce(wing, main)
    data, meta = design_data(wing, main, model, reference)
    meta["checks"] = checks(wing, main, model, survey)
    report = {
        "schema": "aero-flutter/1",
        "model": study.header(wing),
        "structure": main.basis.summary,
        "analysis": analysis,
        "sensitivity": survey,
        "resolution": [f.summary for f in grids.values()],
        "design": meta,
    }
    web(
        path / "web",
        report,
        {
            "tracks.csv": solution["tracks.csv"],
            "fields.bin": geometry(wing, main, traces, field),
            "design.bin": data,
        },
    )


def package(folder, tables_dir, target):
    from .package_prisms import archive

    notice = """# CRM V15 wing flutter study

The aircraft data source and independent numerical method are documented in
FLUTTER.md. This is a right semi-wing linear potential-flow study with
imposed symmetry. The results are for research and education only.
Download the separate NASA input archive to run the Python program.
Numerical results, modal tables and derived fields are provided here.
The original deck and the external analysis packages are not included.
Verify SHA256SUMS after extraction.
"""
    with archive(target, notice=notice) as add:
        guide = (ROOT / "examples/volume/flutter/README.md").read_text(encoding="utf-8")
        guide = guide.replace(
            "(../prisms/",
            "(https://github.com/muratataturo/IAEA/tree/v1.9.0/examples/volume/prisms/",
        )
        for name in ("study.json", "tracks.csv.gz"):
            guide = guide.replace(f"]({name})", f"](web/{name})")
        add("FLUTTER.md", guide.encode("utf-8"))
        for name in OPTIONS:
            add(f"tables/{name}.npz", tables_dir / (name + ".npz"))
        for name in (
            "tracks.csv",
            "coefficients.npz",
            "result.json",
            "table.npz",
            "neutral-1.npz",
            "neutral-1-structure.vtk",
            "neutral-1-pressure.vtk",
        ):
            add("reference/" + name, folder / "reference" / name)
        for n in GRIDS:
            add(f"resolution/grid-{n}.npz", folder / "resolution" / f"grid-{n}.npz")
        for name in ("study.json", "design.bin.gz", "fields.bin.gz", "tracks.csv.gz"):
            add("web/" + name, folder / "web" / name)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("archive", type=Path)
    p.add_argument("target", type=Path, help="New output directory")
    p.add_argument("--tables", type=Path, help="Directory with precomputed .npz tables")
    p.add_argument("--fields", type=Path, help="Directory with precomputed neutral solutions")
    p.add_argument("--zip", type=Path, help="New file for the research archive")
    a = p.parse_args()
    wing = study.source.load(a.archive)
    a.target.mkdir(exist_ok=False, parents=True)
    path = a.tables or a.target / "tables"
    if not a.tables:
        tables(wing, path)
    assemble(wing, path, a.target, a.fields)
    if a.zip:
        package(a.target, path, a.zip)


if __name__ == "__main__":
    main()
