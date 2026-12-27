"""Safeguarded incidence search, translated verbatim for the browser.

Each (angle in degrees, signed relative force error) pair must come from
a distinct fully converged solve. Only a measured point may be selected.
"""

import math as Math


def next_trial(lo, hi, tol, limit, points):
    """Return [state, angle]. A non-sampling state never requests another solve."""
    count = len(points)
    if count == 0:
        return ["sample", lo]
    last = points[count - 1]
    if abs(last[1]) <= tol:
        return ["matched", last[0]]
    if count == 1:
        return ["sample", hi]
    a = points[0]
    b = points[1]
    if (a[1] < 0) == (b[1] < 0):
        return ["unbracketed", last[0]]
    for i in range(2, count):
        p = points[i]
        if (p[1] < 0) == (a[1] < 0):
            a = p
        else:
            b = p
    if count >= limit:
        return ["limit", last[0]]
    # Keep a minimum distance from either endpoint on strongly curved polars.
    # Round only a proposed interior incidence, to a reproducible unit of 1e-7°.
    fraction = max(0.04, min(0.96, a[1] / (a[1] - b[1])))
    angle = Math.floor(1e7 * (a[0] + (b[0] - a[0]) * fraction) + 0.5) / 1e7
    if not a[0] < angle < b[0]:
        return ["resolution", last[0]]
    return ["sample", angle]


def resultant(scale, length, angle, beta, cl, cd, cmy, mass, ax, ay, az, arm_x, arm_z):
    """Resolve transmitted nodal forces and shift the pressure moment to the CG.

    The +x direction is downstream. CG displacement for zero pitch is a
    frozen-load diagnostic at fixed CG height, not another structural solve.
    """
    x = mass * ax
    y = mass * ay
    z = mass * az
    a = angle * (3.141592653589793 / 180)
    b = beta * (3.141592653589793 / 180)
    lift = z * Math.cos(a) - x * Math.sin(a)
    axial = x * Math.cos(a) + z * Math.sin(a)
    drag = axial * Math.cos(b) + y * Math.sin(b)
    side = y * Math.cos(b) - axial * Math.sin(b)
    pitch = cmy * scale * length + arm_x * z - arm_z * x
    shift = None if abs(z) <= 1e-10 * scale else -pitch / z
    error = max(abs(lift - cl * scale), abs(drag - cd * scale)) / scale
    return [lift, drag, side, pitch, shift, error]


def seeded(lo, hi, tol, limit, points, initial):
    """Try the previous incidence on a changed airframe, always recomputing loads.

    A positive lift slope only determines which endpoint to visit first.
    If it fails to bracket a root, check the other endpoint before rejecting.
    """
    if initial is None:
        return next_trial(lo, hi, tol, limit, points)
    count = len(points)
    if count == 0:
        return ["sample", initial]
    last = points[count - 1]
    if abs(last[1]) <= tol:
        return ["matched", last[0]]
    if count == 1:
        return ["sample", lo if last[1] > 0 else hi]
    i = 1
    if (points[0][1] < 0) == (points[1][1] < 0):
        if count == 2:
            if count >= limit:
                return ["limit", last[0]]
            return ["sample", hi if last[0] == lo else lo]
        i = 2
        if (points[0][1] < 0) == (points[i][1] < 0):
            return ["unbracketed", last[0]]
    left = points[0]
    right = points[i]
    if left[0] > right[0]:
        left, right = right, left
    bracket = [left, right]
    for j in range(i + 1, count):
        bracket.append(points[j])
    state = next_trial(left[0], right[0], tol, limit - (i - 1), bracket)
    return [state[0], state[1] if state[0] == "sample" else last[0]]
