"""Check the 15 dynamic runs and quantify spatial truncation and time discretization."""

import argparse
import gzip
import json
from hashlib import sha256
from pathlib import Path

import numpy as np

from . import verify_modes, verify_pulse
from .benchmark_pulse import BASE, REFINE, SITE, files, inputs, pulse
from .electric_cruise import ID
from .package_prisms import archive

COUNTS = (1, 2, 4, 6, 8)


def gram(mesh, result):
    """Independent quadratic forms for modal peak displacement and J2 stress."""
    xyz, ids, grad, _ = verify_modes.geometry(mesh)
    _, mu = verify_modes.material(result.summary)
    shapes = np.asarray(result.vectors).reshape(-1, len(xyz), 3)
    stresses = []
    for u in shapes:
        h = u[ids].transpose(0, 2, 1) @ grad
        dev = mu * (h + h.transpose(0, 2, 1))
        dev[:, range(3), range(3)] -= dev.trace(axis1=1, axis2=2)[:, None] / 3
        stresses.append(dev.reshape(len(ids), -1) * np.sqrt(1.5))
    fields = [shapes.transpose(1, 0, 2), np.array(stresses).transpose(1, 0, 2)]
    return [m @ m.transpose(0, 2, 1) for m in fields]


def peaks(form, coordinates):
    i, j = np.triu_indices(coordinates.shape[1])
    coeff = coordinates[:, i] * coordinates[:, j] * np.where(i == j, 1, 2)
    values = form[:, i, j].T.copy()
    out = np.empty(len(coordinates))
    for start in range(0, len(coordinates), 64):
        end = min(start + 64, len(coordinates))
        square = coeff[start:end] @ values
        out[start:end] = np.sqrt(np.maximum(0, square.max(1)))
    return out


def peak_table(series):
    return {
        key: {"step": int(v.argmax()), "value": float(v.max())}
        for key, v in series.items()
        if key in ("rmsM", "maxM", "maxVonMisesPa")
    }


def errors(approx, ref):
    return {
        key: float(np.linalg.norm(approx[key] - ref[key]) / np.linalg.norm(ref[key]))
        for key in ("rmsM", "maxM", "maxVonMisesPa", "probeZM")
    }


def comparison(folder, site, items):
    mesh, force, result, _ = items
    shape, stress = gram(mesh, result)
    drive = pulse.Pulse(steps=REFINE[-1])
    modal = pulse.modal(mesh, result, force, drive)
    data = verify_pulse.columns(folder / "direct.csv")
    measured = verify_pulse.columns(folder / "projected.csv")
    resolved = np.column_stack([measured[f"q{k + 1}M"] for k in range(8)])
    probe = int(data["probeNode"][0])
    total = data["rmsM"] @ data["rmsM"]
    if not (np.sum(resolved**2) <= total * (1 + 1e-9)):
        raise ValueError("The projected displacement cannot exceed the full displacement")
    charts = {k: data[k] for k in ("timeS", "load", "rmsM", "maxM", "maxVonMisesPa", "probeZM")}
    trials = []
    for count in COUNTS:
        q = modal.q[:, :count]
        picked = resolved[:, :count]
        # Pythagoras in the mass inner product over every node and sample.
        unresolved = max(0, total - np.sum(picked**2))
        missing = np.sum((q - picked) ** 2)
        fields = {
            "rmsM": np.linalg.norm(q, axis=1),
            "maxM": peaks(shape, q),
            "maxVonMisesPa": peaks(stress, q),
            "probeZM": q @ modal.basis[:count, 3 * probe + 2],
        }
        trials.append(
            {
                "count": count,
                "maxima": peak_table(fields),
                "fieldError": float(np.sqrt((unresolved + missing) / total)),
                "omitted": float(np.sqrt(unresolved / total)),
                "traceErrors": errors(fields, data),
            }
        )
        charts.update({f"{k}{count}": v for k, v in fields.items()})
    rows = [{"step": i, **{k: a[i] for k, a in charts.items()}} for i in range(len(data["timeS"]))]
    return {
        "site": site,
        "probeNode": probe,
        "probeM": verify_modes.geometry(mesh)[0][probe].tolist(),
        "loadsN": modal.generalized.tolist(),
        "frequencies": (modal.omega / (2 * np.pi)).tolist(),
        "dampingRatio": (drive.damping * modal.omega[0] / modal.omega).tolist(),
        "trials": trials,
        "maxima": peak_table(data),
    }, files.table(rows)


def evaluate(root, site, add):
    items = inputs(site)
    mesh, force, result, _ = items
    verify_modes.check(mesh, result)
    ref = verify_modes.spectrum(mesh, result.summary)
    fine = root / f"{site}-neo-{REFINE[-1]}"
    data = verify_pulse.columns(fine / "direct.csv")
    study, table = comparison(fine, site, items)
    study.update(
        frequencyError=ref["frequencyError"],
        modes=result.summary,
        refinement=[],
        historySHA256=sha256(table).hexdigest(),
    )
    for n, law in [*((n, "neo") for n in REFINE), (REFINE[-1], "linear")]:
        src = root / f"{site}-{law}-{n}"
        print("checking", src.name, flush=True)
        check = verify_pulse.verify(src, mesh, force, result)
        raw = json.loads((src / "response.json").read_bytes())
        if raw["pulse"] != vars(pulse.Pulse(steps=n)) or raw["input"] != items[-1]:
            raise ValueError("Check the controlled pulse and wall input")
        history = verify_pulse.columns(src / "direct.csv")
        ref = {key: v[:: REFINE[-1] // n] for key, v in data.items()}
        np.testing.assert_allclose(history["timeS"], ref["timeS"])
        summary = raw["direct"]
        study["refinement"].append(
            {
                **{
                    k: summary[k]
                    for k in (
                        "law",
                        "steps",
                        "dtS",
                        "maxIterations",
                        "relativeResidual",
                        "minJ",
                        "maxAxisErrorM",
                        "relativeEnergyError",
                    )
                },
                "maxima": peak_table(history),
                "traceErrors": errors(history, ref),
                "check": check,
            }
        )
        for p in sorted(src.iterdir()):
            if p.name == "loads.tet":
                continue
            add(src.name + "/" + p.name, p)
    return study, table


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--to", type=Path, default=BASE / "pulse")
    args = parser.parse_args()
    args.to.mkdir(parents=True, exist_ok=True)
    digest = {}
    report = {"schema": "aero-pulse-study/1", "pulse": vars(pulse.Pulse(steps=REFINE[-1]))}
    notice = """# Pulse response of an electric blended wing

See DYNAMICS.md, study.json and the examples/volume/prisms guide in the
IAEA or AircraftPlot v1.9.0 source release. Verify SHA256SUMS after extraction.

There are three prescribed battery locations and five integration runs
at each site. SU2 8.6.0 supplied the fixed reference traction at cruise.
Each analysis starts at rest with a synthetic 3 ms load pulse. The chemistry,
mass placement and homogenized tetrahedral structure are study assumptions.
The output gives relative elastic motion, not an aircraft trajectory.
These data cannot establish a safe operating envelope.
"""
    with archive(args.archive, notice=notice) as add:
        for name in ("loads.json", "loads.tet", "loads.stl"):
            path = BASE / ID / name
            digest[name] = sha256(path.read_bytes()).hexdigest()
            add(name, path)
        add(
            "DYNAMICS.md",
            (
                b"# Pulsed response of the electric blended wing\n\n"
                b"Start with study.json and center.csv, aft.csv or pair.csv. Each compares direct "
                b"finite-strain results to 1, 2, 4, 6 and 8 free elastic modes in SI units. "
                b"The suffix on each trace is the mode count. Unsuffixed values use all DOFs.\n\n"
                b"Each folder is one run. Use the shared loads.tet and loads.json. "
                b"Step and point numbers start at zero. Peaks are sampled maxima. "
                b"The prescribed fixed-wall pulse starts at rest and reaches 25% of the reference "
                b"traction at 1.5 ms. This synthetic solid is untrimmed. "
                b"No flight dynamics, gust field, flutter or failure limit is computed.\n"
            ),
        )
        report.update(sha256=digest, cases=[])
        for site in SITE:
            trial, table = evaluate(args.folder, site, add)
            add(site + ".csv", table)
            (args.to / (site + ".csv.gz")).write_bytes(gzip.compress(table, mtime=0))
            report["cases"].append(trial)
        data = files.encode(report)
        add("study.json", data)
    (args.to / "study.json").write_bytes(data)


if __name__ == "__main__":
    main()
