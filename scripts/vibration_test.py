"""Recalculate mode comparisons from three public NASA X-57 Mod II datasets.

The two studies use different lists and rounding. Keep their mode numbers local
to each source. No measured shapes, inferred zeros or airframe model required.
"""

import argparse
import csv
import json
from pathlib import Path

GVT = "https://ntrs.nasa.gov/citations/20205006955"
MODEL = "https://ntrs.nasa.gov/citations/20240007439"

# Bhamidipati et al., NTRS 20240007439, Fig. 4, p. 14. Only numeric entries
# visible in the plot are supplied. An absent entry is not a known zero.
FEM = dict(
    enumerate(
        (
            8.46,
            8.87,
            10.97,
            12.27,
            14.10,
            14.15,
            16.09,
            17.26,
            17.61,
            17.68,
            18.78,
            20.77,
            22.55,
            23.89,
            25.11,
            25.63,
            26.21,
            26.68,
        ),
        7,
    )
)
# (test frequency, visible cross-orthogonality scores as printed, scale 0..100)
XOT = (
    (7.83, {7: 99}),
    (9.09, {8: 94, 16: 23}),
    (10.36, {8: 15, 9: 92, 10: 37}),
    (11.49, {9: 35, 10: 90, 11: 25, 17: 28}),
    (12.14, {11: 24, 13: 15, 14: 44, 17: 30, 21: 20}),
    (13.68, {11: 98, 17: 21}),
    (14.17, {11: 27, 12: 92, 18: 31}),
    (14.84, {13: 99}),
    (15.93, {9: 17, 10: 23, 11: 24, 14: 90, 17: 61}),
    (16.75, {14: 27, 15: 95}),
    (16.95, {8: 18, 9: 17, 10: 22, 13: 16, 14: 67, 15: 18, 17: 82, 19: 25}),
    (17.53, {12: 15, 16: 97, 18: 16}),
    (19.11, {12: 23, 16: 26, 18: 95, 22: 20}),
    (20.01, {12: 92, 18: 32}),
    (20.69, {11: 18, 13: 15, 17: 31, 19: 95}),
    (21.39, {19: 58, 20: 25, 21: 67, 22: 16, 23: 38}),
    (21.95, {8: 22, 11: 35, 14: 19, 17: 30, 21: 68, 22: 19, 23: 56}),
    (24.55, {18: 32, 22: 23, 24: 24}),
    (24.78, {10: 15, 20: 82, 21: 26, 23: 41, 24: 18}),
    (26.38, {18: 15, 20: 26, 22: 45, 23: 46, 24: 75}),
    (27.25, {22: 58, 23: 40}),
)
# Spivey, Truong & Truax, NTRS 20205006955, Table 3, p. 18.
# Stabilator counterweight block off. Free-free and on-tires frequencies, Hz.
SUPPORTS = (
    (7.83, 7.99),
    (9.06, 9.56),
    (10.46, 10.59),
    (11.51, 11.71),
    (12.67, 12.70),
    (14.17, 14.17),
    (14.91, 14.87),
    (15.98, 17.41),
    (16.79, 16.96),
    (16.95, 17.21),
    (17.55, 15.85),
    (19.11, 20.06),
    (20.02, None),
    (20.69, 20.92),
    (23.56, 23.69),
    (24.13, 27.04),
    (26.49, 26.44),
    (27.12, 20.92),
    (27.64, None),
    (28.47, 27.04),
    (29.37, None),
    (30.36, 30.14),
    (31.68, 31.61),
    (34.15, 34.18),
    (34.40, None),
    (38.17, 35.24),
)

# NTRS 20240007439, Table 1, p. 10. FEM frequency, measured damping ratio (%).
# Its frequencies must not overwrite the frequencies of Fig. 4.
DAMPING = {
    7: (8.44, 0.57),
    12: (14.15, 0.44),
    14: (17.18, 1.24),
    15: (17.34, 0.95),
    16: (17.58, 1.43),
    18: (20.72, 1.31),
}


def change(value, ref):
    return (value - ref) * 100 / ref


def comparison():
    """Select each row's strongest displayed shape and nearest frequency separately."""
    pairs = []
    for i, (gvt, scores) in enumerate(XOT, 1):
        best = max(scores, key=scores.get)
        near = min(FEM, key=lambda k: abs(FEM[k] - gvt))
        row = {
            "test": i,
            "gvtHz": gvt,
            "shape": best,
            "shapeHz": FEM[best],
            "score": scores[best],
            "shapePct": change(FEM[best], gvt),
            "nearest": near,
            "nearestHz": FEM[near],
            "nearestScore": scores.get(near),
            "nearestPct": change(FEM[near], gvt),
        }
        pairs.append(row)
    supports = [
        {
            "test": i,
            "softHz": soft,
            "tiresHz": tire,
            "shiftPct": change(tire, soft) if tire is not None else None,
            "coupledWith": next(
                (j for j, (_, f) in enumerate(SUPPORTS, 1) if j != i and tire and f == tire),
                None,
            ),
        }
        for i, (soft, tire) in enumerate(SUPPORTS, 1)
    ]
    damping = [{"mode": m, "femHz": f, "zetaPct": z} for m, (f, z) in DAMPING.items()]
    return {
        "pairs": pairs,
        "supports": supports,
        "damping": damping,
        "model": MODEL,
        "experiment": GVT,
        "fem": list(FEM.values()),
        "scores": [[s.get(k) for k in FEM] for _, s in XOT],
    }


def publish(dest, dist=None):
    out = comparison()
    dest.mkdir(exist_ok=True, parents=True)
    for key in ("pairs", "supports", "damping"):
        rows = out[key]
        with (dest / (key + ".csv")).open("w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, list(rows[0]), lineterminator="\n")
            w.writeheader()
            w.writerows(rows)
    with (dest / "scores.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["test", "gvtHz", *(f"fem{k}" for k in FEM)])
        for i, (gvt, s) in enumerate(XOT, 1):
            w.writerow([i, gvt, *(s.get(k) for k in FEM)])
    if dist:
        (dist / "gvt.json").write_text(
            json.dumps(out, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf-8"
        )
    return out


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("dest", type=Path)
    summary = publish(cli.parse_args().dest)
    print(sum(r["shape"] != r["nearest"] for r in summary["pairs"]), "different mode choices")
    print(sum(r["tiresHz"] is None for r in summary["supports"]), "unobserved on tires")
