"""Independently reconstruct finite-strain J2 from every TET4 displacement file.

The verifier uses NumPy eigenpairs on the elastic trial metric, dimensional
stresses, and a new assembly of element forces. Accept only monotone step numbers
in a complete small-load-increment sequence without a membrane or thermal strain.
It does not import the simulation engine or any stored plastic metric.
"""

import argparse
import csv
import json
from hashlib import sha256
from pathlib import Path

import numpy as np


def norm(v):
    return np.linalg.norm(v.ravel())


def check_series(folder):
    import meshio

    conditions = json.loads((folder / "conditions.json").read_bytes())
    s = conditions["settings"]
    if (
        conditions["grid"] != "TET4"
        or s["mode"] != "coupled"
        or s["law"] != "finiteJ2"
        or s["skinThicknessMm"]
        or s["cycle"] != "unload"
    ):
        raise ValueError("Use finiteJ2, TET4, no membrane, load and unload")
    shear = s["youngGpa"] * 1e9 / (2 + 2 * s["poisson"])
    bulk = s["youngGpa"] * 1e9 / (3 - 6 * s["poisson"])
    hard = s["hardeningGpa"] * 1e9
    initial = s["yieldMpa"] * 1e6
    with (folder / "steps.csv").open("r", encoding="utf-8-sig", newline="") as f:
        steps = list(csv.DictReader(f))
    n = s["steps"]
    index = json.loads((folder / "solid.vtk.series").read_bytes())
    if len(steps) != 2 * n or len(index["files"]) != len(steps):
        raise ValueError("Incomplete loading sequence")
    results = []
    work = 0.0
    last_amplitude = 0.0
    last_factor = 0.0
    identity = np.eye(3)
    for i, row in enumerate(steps, 1):
        stage = {k: float(v) for k, v in row.items() if k not in ("file", "sha256")}
        factor = min(i, 2 * n - i) / n
        key = f"solid-{i:03d}.vtk"
        if (
            index["files"][i - 1] != {"name": key, "time": i}
            or row["file"] != key
            or stage["step"] != i
            or stage["loadFactor"] != factor
            or stage["relative"] > s["tolerance"]
            or sha256((folder / key).read_bytes()).hexdigest() != row["sha256"]
        ):
            raise ValueError("Modified or unconverged load history")
        model = meshio.read(folder / key)
        if len(model.cells) != 1 or model.cells[0].type != "tetra":
            raise ValueError("Expected a single TET4 mesh")
        pd = model.point_data
        cd = {k: v[0] for k, v in model.cell_data.items()}
        if i == 1:
            x = model.points.copy()
            ids = model.cells[0].data.copy()
            edge = x[ids[:, 1:]] - x[ids[:, 0:1]]
            inv = np.linalg.inv(edge)
            grad = np.concatenate((-inv.sum(axis=2, keepdims=True), inv), axis=2).transpose(0, 2, 1)
            volume = np.linalg.det(edge) / 6
            if not np.all(volume > 0):
                raise ValueError("Inverted mesh")
            np.testing.assert_allclose(volume, cd["volume_m3"].ravel(), rtol=1e-8)
            metric = np.broadcast_to(identity, (len(ids), 3, 3))
            ep = np.zeros(len(ids))
            reference = pd["applied_N"] / factor
            if (
                not norm(reference)
                or conditions["cells"] != len(ids)
                or conditions["nodes"] != len(x)
            ):
                raise ValueError("Missing prescribed load or wrong mesh size")
            held = pd["clamped"].ravel().astype(bool)
        if not (np.array_equal(ids, model.cells[0].data) and np.array_equal(x, model.points)):
            raise ValueError("All steps must refer to the same undeformed TET4 mesh")
        np.testing.assert_allclose(pd["applied_N"], reference * factor, rtol=1e-12, atol=1e-9)
        u = pd["displacement_m"]
        np.testing.assert_array_equal(pd["clamped"].ravel(), held)
        np.testing.assert_allclose(u[held], 0.0, atol=1e-10)
        np.testing.assert_allclose(pd["reaction_N"][~held], 0.0, atol=1e-10)
        # The force shape stays fixed. Work is conjugate to F_ref·u, not to
        # the peak nodal norm. Trapezoidal quadrature is approximate on a
        # nonlinear path, even at tightly converged end states.
        amplitude = float((reference * u).sum())
        work += 0.5 * (factor + last_factor) * (amplitude - last_amplitude)
        last_amplitude, last_factor = amplitude, factor
        F = identity + u[ids].transpose(0, 2, 1) @ grad
        J = np.linalg.det(F)
        if J.min() <= 0:
            raise ValueError("Inverted deformation")
        np.testing.assert_allclose(cd["min_det_F"].ravel(), J, rtol=1e-8)
        # Work entirely in principal elastic stretches, in Pa.
        eig, V = np.linalg.eigh(F @ metric @ F.transpose(0, 2, 1))
        log = 0.5 * np.log(eig)
        tr = log.sum(1)
        dev = log - tr[:, None] / 3
        trial = 2 * shear * dev
        seq = np.sqrt(1.5 * (trial * trial).sum(1))
        dp = np.maximum(0, (seq - initial - hard * ep) / (3 * shear + hard))
        dev -= 1.5 * (dp / np.maximum(seq, 1e-25))[:, None] * trial
        ep += dp
        tau = 2 * shear * dev + (bulk * tr)[:, None]
        spatial = (V * tau[:, None, :]) @ V.transpose(0, 2, 1)
        sigma = spatial / J[:, None, None] / 1e6
        inverse = np.linalg.inv(F)
        elastic = inverse @ (V * np.exp(dev + tr[:, None] / 3)[:, None, :])
        metric = elastic @ elastic.transpose(0, 2, 1)
        P = spatial @ inverse.transpose(0, 2, 1)
        internal = np.zeros_like(x)
        np.add.at(internal, ids, (grad @ P.transpose(0, 2, 1)) * volume[:, None, None])
        target = pd["applied_N"] + pd["reaction_N"]
        sigma_ref = cd["cauchy_MPa"]
        diss = initial * (volume @ ep)
        energy = volume @ (shear * (dev * dev).sum(1) + 0.5 * bulk * tr**2 + 0.5 * hard * ep**2)
        peak = float(np.linalg.norm(u, axis=1).max() * 1e3)
        np.testing.assert_allclose(peak, stage["maxDispMm"], rtol=1e-10)
        result = {
            "step": i,
            "factor": factor,
            "tipOrBodyPeakMm": peak,
            "stressRelL2": float(norm(sigma - sigma_ref) / max(1.0, norm(sigma_ref))),
            "forceRelL2": float(norm(internal - target) / norm(reference)),
            "energyRel": float(abs(energy - stage["strainEnergyJ"]) / max(1.0, energy)),
            "dissipationRel": float(abs(diss - stage["dissipatedJ"]) / max(1.0, diss)),
            "maxPlasticErrorPct": float(
                abs(100 * ep - cd["peak_equivalent_plastic_strain_pct"].ravel()).max()
            ),
            "maxPlasticVolumeError": float(abs(np.linalg.det(metric) - 1).max()),
            "minJ": float(J.min()),
            "dissipatedJ": float(diss),
            "storedJ": float(energy),
            "referenceDotDispJ": amplitude,
            "externalWorkJ": work,
            "workGapJ": float(work - diss - energy),
        }
        print(i, result, flush=True)
        if (
            not np.isfinite(list(result.values())).all()
            or result["stressRelL2"] > 1e-7
            or result["forceRelL2"] > max(1e-7, 1.05 * s["tolerance"])
            or result["energyRel"] > 1e-7
            or result["dissipationRel"] > 1e-7
            or result["maxPlasticErrorPct"] > 1e-8
            or result["maxPlasticVolumeError"] > 1e-9
        ):
            raise ValueError("Independent finite-strain check failed")
        results.append(result)
    return results


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path)
    p.add_argument("output", type=Path)
    a = p.parse_args()
    rows = check_series(a.folder)
    with a.output.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


if __name__ == "__main__":
    main()
