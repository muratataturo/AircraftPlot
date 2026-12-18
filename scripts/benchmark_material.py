"""Independent finite-strain plasticity checks and airframe load cycles.

Use the full matrix logarithm/exponential in SciPy, central finite differences,
observer rotations and volume checks to test the WebAssembly point update.
All stresses and energies in the point test are divided by Young's modulus.
"""

import argparse
import csv
import json
from importlib import import_module
from pathlib import Path

import numpy as np
from scipy.linalg import expm, logm
from scipy.spatial.transform import Rotation

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "examples/volume"
PKG = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
creative = import_module(PKG + ".creative")
v = import_module(PKG + ".creative.volume")
I = np.eye(3)
ORDER = [0, 4, 8, 1, 5, 6]
NU = 0.3
MU = 0.5 / (1 + NU)
BULK = 1 / (3 * (1 - 2 * NU))
STRENGTH = 0.004
SLOPE = 0.02


def matrix(d):
    return np.array([[d[0], d[3], d[5]], [d[3], d[1], d[4]], [d[5], d[4], d[2]]])


class Point:
    def __init__(self):
        self.kernel = v.Kernel()
        self.ptr = self.kernel.raw("reserve", 121 * 8)

    def __call__(self, F, old):
        inp = np.r_[(F - I).ravel(), old].astype("<f8")
        m = self.kernel
        m.memory.write(m.store, inp.tobytes(), self.ptr)
        m.call("log_point", self.ptr, NU, STRENGTH, SLOPE)
        d = np.array(m.read(self.ptr, "d", 121))
        return d[31:40].reshape(3, 3), d[40:].reshape(9, 9), d[16:23], matrix(d[23:29]), d[29]


def reference(F, old):
    """Independent matrix calculation, without diagonalizing in the material routine."""
    trial = F @ (I + matrix(old)) @ F.T
    log = 0.5 * logm(trial)
    dev = log - I * (np.trace(log) / 3)
    t = 2 * MU * dev
    q = np.linalg.norm(t) * np.sqrt(1.5)
    dp = max(0, (q - STRENGTH - SLOPE * old[-1]) / (3 * MU + SLOPE))
    elastic = dev - 1.5 * dp * t / max(q, 1e-30)
    tau = 2 * MU * elastic + I * BULK * np.trace(log)
    sigma = tau / np.linalg.det(F)
    P = np.linalg.solve(F, tau).T
    W = (
        MU * np.sum(elastic * elastic)
        + 0.5 * BULK * np.trace(log) ** 2
        + 0.5 * SLOPE * (old[-1] + dp) ** 2
    )
    R = np.linalg.inv(F)
    metric = R @ expm(2 * (elastic + I * (np.trace(log) / 3))) @ R.T
    metric = 0.5 * (metric + metric.T)
    hist = np.r_[(metric - I).ravel()[ORDER], old[-1] + dp]
    return P, hist, sigma, W


def peak(x):
    return float(np.abs(x).max())


def errors(run, F, old, Q):
    P, C, hist, sigma, W = run(F, old)
    p, h, s, w = reference(F, old)
    d = []
    for i in range(9):
        step = np.eye(9)[i].reshape(3, 3) * 3e-7
        d.append(((run(F + step, old)[0] - run(F - step, old)[0]) / 6e-7).ravel())
    p2, _, h2, s2, _ = run(Q @ F, old)
    return {
        "piola": peak(P - p),
        "internal": peak(hist - h),
        "cauchy": peak(sigma - s),
        "energy": float(abs(W - w)),
        "symmetry": peak(C - C.T),
        "relativeTangent": peak(C - np.array(d).T) / peak(C),
        "rotatedPiola": peak(p2 - Q @ P),
        "rotatedState": peak(h2 - hist),
        "rotatedCauchy": peak(s2 - Q @ sigma @ Q.T),
        "plasticVolume": float(abs(1 - np.linalg.det(I + matrix(hist)))),
    }


def audit(samples=180):
    rng = np.random.default_rng(140)
    run = Point()
    checks = []
    state = np.zeros(7)
    for F in (
        I,
        np.diag([1.02, 0.99, 0.99]),
        I * 0.98,
        I * 1.0000001,
        I + np.ones((3, 3)) * 0.005,
        np.diag([1.5, 0.9, 0.9]),
        np.diag([1.15, 0.92, 0.92 + 1e-15]),
    ):
        checks.append(errors(run, F, state, Rotation.random(random_state=rng).as_matrix()))
    for i in range(samples):
        size = [0.00001, 0.001, 0.008, 0.08, 0.2][i % 5]
        U = rng.normal(size=(3, 3)) * size
        F = Rotation.random(random_state=rng).as_matrix() @ expm(0.5 * (U + U.T))
        if i % 15 == 0:
            state = np.zeros(7)
        checks.append(errors(run, F, state, Rotation.random(random_state=rng).as_matrix()))
        state = run(F, state)[2]
    for x in checks:
        if any(not 0 <= v < (3e-7 if k == "relativeTangent" else 2e-10) for k, v in x.items()):
            raise ValueError(f"Point update check failed {x}")
    return {
        "seed": 140,
        "points": len(checks),
        "maxima": {k: max(row[k] for row in checks) for k in checks[0]},
    }


def cycle(label, geometry, settings):
    r = v.solve(geometry, settings)
    a = r.stats
    s = r.inputs
    rows = [row for row in r.history["solid"] if row["relative"] <= s["tolerance"]]
    dissipation = [x["dissipatedJ"] for x in rows]
    if (
        len(rows) != 2 * s["steps"]
        or a["solidState"] != "converged"
        or a["loadFactor"] != 0
        or dissipation != sorted(dissipation)
        or min(x["minJ"] for x in rows) <= 0
    ):
        raise ValueError(f"Incomplete load cycle {label}")
    names = (
        "solidCells",
        "atLoadMm",
        "maxDispMm",
        "maxPlasticPct",
        "plasticVolumePct",
        "peakGradient",
        "dissipatedJ",
        "relative",
        "newton",
    )
    props = ("law", "youngGpa", "poisson", "yieldMpa", "hardeningGpa", "steps")
    row = {
        "case": label,
        **{k: s[k] for k in props},
        "gLoad": s["gLoad"] if label == "box" else "",
        **{k: a[k] for k in names},
        "minJ": min(x["minJ"] for x in rows) if s["law"] == "finiteJ2" else "",
    }
    return row, rows


def cases():
    opts = json.loads((SOURCE / "conditions.json").read_bytes())["finite"]
    box = creative.design("box")
    for law in ("j2", "finiteJ2"):
        for g in (2, 3, 4, 6):
            yield "box", box, {**opts, "law": law, "gLoad": g}
        for n in (2, 4, 16, 32):
            yield "box", box, {**opts, "law": law, "steps": n}
    folder = SOURCE / "su2"
    p = json.loads((folder / "loads.json").read_bytes())
    body = v.Surface.load(
        folder / "loads.stl",
        area_m2=p["geometry"]["areaM2"],
        expected=p["geometry"]["sha256"],
        pressure=p["pressure"],
        tetra=folder / "loads.tet",
    )
    for law in ("j2", "finiteJ2"):
        yield (
            "body",
            body,
            {
                **p["volume"]["settings"],
                "pressureGrid": "tet4",
                "youngGpa": 1.4,
                "law": law,
                "yieldMpa": 2.0,
                "hardeningGpa": 0.14,
                "steps": 4,
                "cycle": "unload",
            },
        )


def save(path, rows):
    with path.open("x", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("directory", type=Path)
    a = p.parse_args()
    dest = a.directory
    dest.mkdir(parents=True, exist_ok=False)
    report = audit()
    print(report, flush=True)
    (dest / "points.json").write_text(
        json.dumps(report, allow_nan=False, indent=2) + "\n", encoding="utf-8"
    )
    runs = []
    trace = []
    for label, geometry, opts in cases():
        row, steps = cycle(label, geometry, opts)
        runs.append(row)
        trace.extend({"run": len(runs), **s} for s in steps)
        print(label, row["law"], row["steps"], row["atLoadMm"], row["maxDispMm"], flush=True)
    save(dest / "cycles.csv", runs)
    save(dest / "history.csv", trace)


if __name__ == "__main__":
    main()
