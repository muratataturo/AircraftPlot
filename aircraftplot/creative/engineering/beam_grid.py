"""A 3D visualization grid recovered from the 1D linear beam solution.

The eight points at each station bound a hollow section. Four hexahedra
per interval connect matching walls. These cells carry interpolated beam
fields and have no independent three-dimensional stiffness formulation.
"""

# Shared with the browser


def beam_grid(d, beam, c):
    points = []
    cells = []
    trace = beam["trace"]
    for i in range(len(trace)):
        station = trace[i]
        chord = beam["chordM"] * (1 + (d["taper"] - 1) * station["eta"])
        for inside in [0, 1]:
            inset = inside * chord * c["wallMm"] / (beam["chordM"] * 1000)
            half_width = chord * c["boxWidth"] / 200 - inset
            half_height = chord * c["boxHeight"] / 200 - inset
            for j in range(4):
                y = half_width if j in [1, 2] else -half_width
                z = half_height if j >= 2 else -half_height
                # Linear kinematics, x spanwise, y chordwise and z up.
                stress = -1000 * c["youngGpa"] * z * station["curvature"]
                points.append(
                    [
                        station["xM"],
                        y,
                        z,
                        -z * station["slope"],
                        0,
                        station["deflectionMm"] / 1000,
                        stress,
                        abs(stress) / c["yieldMpa"],
                    ]
                )
        if i > 0:
            for j in range(4):
                a = (i - 1) * 8 + j
                b = (i - 1) * 8 + (j + 1) % 4
                cells.append([a, b, b + 4, a + 4, a + 8, b + 8, b + 12, a + 12])
    return {"points": points, "cells": cells}


def vtk_text(grid):
    points = grid["points"]
    cells = grid["cells"]
    lines = [
        "# vtk DataFile Version 3.0",
        "Equivalent half wing - 1D Euler-Bernoulli response on a display grid",
        "ASCII",
        "DATASET UNSTRUCTURED_GRID",
        "POINTS " + str(len(points)) + " double",
    ]
    for p in points:
        lines.append(str(p[0]) + " " + str(p[1]) + " " + str(p[2]))
    lines.append("CELLS " + str(len(cells)) + " " + str(len(cells) * 9))
    for cell in cells:
        line = "8"
        for value in cell:
            line += " " + str(value)
        lines.append(line)
    lines.append("CELL_TYPES " + str(len(cells)))
    for _cell in cells:
        lines.append("12")
    lines.append("POINT_DATA " + str(len(points)))
    lines.append("VECTORS displacement_m double")
    for p in points:
        lines.append(str(p[3]) + " " + str(p[4]) + " " + str(p[5]))
    for index, field in [[6, "sigma_xx_MPa"], [7, "elastic_yield_ratio"]]:
        lines.append("SCALARS " + field + " double 1")
        lines.append("LOOKUP_TABLE default")
        for p in points:
            lines.append(str(p[index]))
    return "\n".join(lines) + "\n"
