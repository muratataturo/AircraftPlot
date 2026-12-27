"""Compare full-span CFD to the NASA CRM wing–body pressure rows.

The force and pressure tables refer to the same tunnel points. Match on
the wall-corrected angle or lift within each repeat before averaging.
"""

import bisect
import math
from itertools import pairwise
from statistics import fmean, median

# Vassberg et al., AIAA 2010-4547, Fig. 4. Run-file label, WBL and chord
# in inches at full scale. Use WBL, not the rounded label times b/2.
LAYOUT = (
    (0.131, 151.074, 448.8),
    (0.201, 232.444, 400.7),
    (0.283, 327.074, 345.0),
    (0.397, 459.370, 278.1),
    (0.502, 581.148, 248.3),
    (0.603, 697.333, 219.9),
    (0.727, 840.704, 184.8),
    (0.846, 978.148, 151.2),
    (0.95, 1098.926, 121.7),
)

PANEL = "https://ntrs.nasa.gov/api/citations/20100025833/downloads/20100025833.pdf#page=20"
DATABASE = "https://commonresearchmodel.larc.nasa.gov/experiment-results-search/"
METRICS = ("alpha", "lift", "drag", "pitch", "mach", "reMillions")
RUNS = (44, 51, 53)
AMES = (126, 130, 133)


def bracket(rows, key, target):
    """Use adjacent points on the pre-stall branch in recorded order.

    A repeat that does not straddle the requested state stays absent.
    In particular, there is just one NTF 197 repeat near 2 degrees.
    """
    if key not in ("alpha", "lift") or not math.isfinite(target):
        raise ValueError("Use a finite angle or lift")
    low = [r[key] for r in rows]
    if not all(map(math.isfinite, low)) or any(a >= b for a, b in pairwise(low)):
        raise ValueError("Choose the increasing branch within a single run")
    if not rows or not low[0] <= target <= low[-1]:
        return None
    i = bisect.bisect_left(low, target)
    if low[i] == target:
        return i, i, 0.0
    return i - 1, i, (target - low[i - 1]) / (low[i] - low[i - 1])


def match(records, key, target):
    """Interpolate each tap using the weights of the same force bracket."""
    mixes = []
    cps = []
    for r in records:
        points = r["points"]
        window = bracket(points, key, target)
        if window is None:
            continue
        i, j, w = window
        lo, hi = points[i], points[j]

        def blend(x, y, t=w):
            return x + (y - x) * t if x is not None and y is not None else None

        mix = {m: blend(lo[m], hi[m]) for m in METRICS}
        taps = [blend(a, b) for a, b in zip(lo["cp"], hi["cp"], strict=True)]
        mixes.append({"run": r["run"], "lo": lo["point"], "hi": hi["point"], "weight": w, **mix})
        cps.append(taps)
    if not mixes:
        raise ValueError("No repeat spans the requested condition")
    return {
        "reference": {k: fmean(m[k] for m in mixes) for k in METRICS},
        "weights": mixes,
        "taps": cps,
    }


def stats(values):
    """One vote per comparable location, independent of repeat count."""
    if not values or not all(map(math.isfinite, values)):
        raise ValueError("No finite tap residuals")
    return {
        "n": len(values),
        "bias": fmean(values),
        "mae": fmean(map(abs, values)),
        "medianAbsolute": median(map(abs, values)),
        "rms": math.sqrt(fmean(v * v for v in values)),
        "max": max(map(abs, values)),
    }


def score(layout, computed, taps):
    """Omit ambiguous endpoints and preserve the distinction from missing data."""
    total = []
    stations = []
    for station in layout:
        errors = []
        for i, tap in enumerate(station["taps"], start=station["start"]):
            if 0 < tap["x"] < 1:
                field = computed[i]
                observed = [c[i] for c in taps]
                if None not in observed:
                    errors.append(field - fmean(observed))
        total.extend(errors)
        stations.append(stats(errors))
    return {"all": stats(total), "byStation": stations}


def prediction(trace, x):
    """Linearly sample the projected horizontal chord of one side of a cut."""
    if not 0 < x < 1:
        return None
    i = bisect.bisect_left(trace, x, key=lambda row: row[0])
    if i < 1 or i >= len(trace):
        raise ValueError("Section trace does not bracket this tap")
    (a, _, p), (b, _, q) = trace[i - 1 : i + 1]
    return p + (q - p) * (x - a) / (b - a)


def section(points, faces, cp, y):
    """Cut a connected quadrilateral shell using actual shared edge IDs.

    Interpolate Cp and xyz on crossed mesh edges, connect within each quad
    and walk the two branches from min-x to max-x, including the blunt tip.
    This assumes a single smooth wing section, clear of the fuselage.
    """
    import numpy as np

    level = points[:, 1] - y
    mask = level[faces] > 0
    hit = mask != np.roll(mask, -1, axis=1)
    if np.any(level == 0) or not np.isin(hit.sum(axis=1), [0, 2]).all():
        raise ValueError("Ambiguous cut through a vertex or saddle face")
    edges = np.sort(np.column_stack((faces[hit], np.roll(faces, -1, axis=1)[hit])), axis=1)
    ids, inverse, counts = np.unique(edges, axis=0, return_inverse=True, return_counts=True)
    if len(ids) < 4 or np.any(counts != 2):
        raise ValueError("Expected a closed wing section")
    i, j = ids.T
    q = level[i] / (level[i] - level[j])
    if not np.all((q > 0) & (q < 1)):
        raise ValueError("Section does not intersect mesh edges")
    x = points[i, 0] + q * (points[j, 0] - points[i, 0])
    z = points[i, 2] + q * (points[j, 2] - points[i, 2])
    p = cp[i] + q * (cp[j] - cp[i])
    if not (np.isfinite(x).all() and np.isfinite(z).all() and np.isfinite(p).all()):
        raise ValueError("Non-finite wall field")
    graph = [[] for _ in range(len(ids))]
    for a, b in inverse.reshape(-1, 2):
        graph[a].append(b)
        graph[b].append(a)
    nose, tail = int(x.argmin()), int(x.argmax())
    chord = float(x[tail] - x[nose])
    if chord <= 0:
        raise ValueError("Degenerate chord")
    s = (x - x[nose]) / chord
    branches = []
    used = {nose, tail}
    for first in graph[nose]:
        path = [nose]
        prev, now = nose, first
        while now != tail:
            if now in used:
                raise ValueError("Repeated edge on cut")
            path.append(now)
            used.add(now)
            a, b = graph[now]
            prev, now = now, (b if prev == a else a)
        path.append(tail)
        if not np.all(np.diff(s[path]) > 0):
            raise ValueError("A branch folds in the projected chord direction")
        branches.append(
            (
                float(np.interp(0.5, s[path], z[path])),
                np.column_stack((s[path], z[path], p[path])).tolist(),
            )
        )
    if len(used) != len(ids) or len(branches) != 2 or branches[0][0] == branches[1][0]:
        raise ValueError("Non-unique upper or lower surface")
    (bottom, lo), (top, hi) = sorted(branches)
    if top - bottom <= 0:
        raise ValueError("Crossing pressure traces")
    return {"le": float(x[nose]), "chord": chord, "upper": hi, "lower": lo}


def sample(stations, sections):
    """Preserve the tunnel file order for the predictions."""
    return [
        prediction(profile[t["side"]], t["x"])
        for station, profile in zip(stations, sections, strict=True)
        for t in station["taps"]
    ]


def integrate_trace(samples, start=0.04, end=0.85):
    """Integrate a piecewise-linear Cp curve on a closed chordwise interval.

    Samples are pairs of (projected x/c, Cp) from one side, in any order.
    Return the integral and the largest *original* gap the integration uses.
    An endpoint on a tap does not require the interval beyond that tap.
    """
    if not 0 <= start < end <= 1:
        raise ValueError("Use a finite, increasing chordwise interval in [0, 1]")
    entries = sorted(samples, key=lambda item: item[0])
    if len(entries) < 2 or entries[0][0] > start or entries[-1][0] < end:
        raise ValueError("The window must be bracketed by actual samples")
    if not all(0 <= x <= 1 and math.isfinite(p) for x, p in entries):
        raise ValueError("Each sample needs a finite location and pressure")
    terms = []
    gap = 0.0
    for (x, p), (y, q) in pairwise(entries):
        if not x < y:
            raise ValueError("Aggregate coincident samples before integration")
        a, b = max(x, start), min(y, end)
        if a < b:
            slope = (q - p) / (y - x)
            terms.append((b - a) * (p + slope * ((a - x) + (b - x)) * 0.5))
            gap = max(gap, y - x)
    return math.fsum(terms), gap


def strip_load(upper, lower, start=0.04, end=0.85):
    """Return partial body-z pressure force per unit span divided by q*c.

    Both surfaces use the same projected chord. Skin friction and the
    excluded ends of the chord are absent. The second value is the largest
    chord fraction between samples used by either integration.
    """
    a, u = integrate_trace(upper, start, end)
    b, v = integrate_trace(lower, start, end)
    return b - a, max(u, v)
