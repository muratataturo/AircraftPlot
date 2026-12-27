"""Generate one SU2 wing–body case from the NASA DPW5 L1 REV01 UGRID.

Input grid and licensing information at https://dpw.larc.nasa.gov/DPW5/ .
Read the supplied member directly. No CAD, grid download or solver is bundled.
"""

import json
import math
import struct
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path

SOURCE = "https://dpw.larc.nasa.gov/DPW5/unstructured_grids.REV01/L1.T.rev01.p3d.hex.r8.ugrid"
UGRID = "89d3c18f9cff94161b755651d6abeccd1a0384e5454dcccfffcf166a808d4214"
SU2_MESH = "65decf508a98e12732dbe969848d975160dd994da8674354124fe53f0a1b1e8b"
# Number of intervals grouped in the PLOT3D i, k (wall-normal), j axes.
# 222, 212 and 131 are independent levels for sensitivity checks. They are
# not official workshop grids. Every supported SU2 file is fingerprinted.
MESHES = {
    "L1": SU2_MESH,
    "full-L1": "96b6b643f43b93daeba7251562afcb1f9db81b62f523c7212eb4f3269b9935fb",
    "full-222": "7612367756393192601ede7a0796627d8d2c92bf6c613da398215be4248a6b8a",
    "full-131": "ff35ece6e24502ba88dd4741a72d0039a645a8a74586cc170b1528da4d8b600d",
    "full-212": "6cff99682352e1d884724061ef02e460c2c8f62e4dbfe920c76a606cb51eea88",
    "222": "0e3e340aaf10bc1d739b63afc75d2c17e49455f0a7afd6858e00d5e88ebde2d1",
    "212": "569f16613d50265e8b72b57911585c0e9155ff8416a7f37b63f9c941d1ae69c1",
    "131": "fcfc4594f3aa566a17a67df7f9d56015f8e2860f76cc2463d7478c515c404153",
}
AREA = 383.6895552
CHORD = 7.00532
ORIGIN = (33.67786, 0.0, 4.51993)
SHAPE = (660177, 0, 41984, 0, 0, 0, 638976)
TEMP = 310.9277778
REFERENCE_MACH = 0.85
ANGLE = 2.791
REYNOLDS = 5000000
DEFAULT_ITERS = 1500


@dataclass
class Grid:
    xyz: object
    quad: object
    marker: object
    hexes: object
    level: str = "L1"

    @property
    def full(self):
        return self.level.startswith("full-")

    @property
    def body(self):
        return self.quad[(self.marker > 8) & (self.marker < 14)]


def read(path, level="L1"):
    """Exactly two unformatted, big-endian records. Connectivity is one-based."""
    import numpy as np

    if level not in MESHES:
        raise ValueError("Unrecognized DPW5 grid")
    if level.startswith("full-"):
        return full_span(read(path, level[5:]))
    path = Path(path)
    if path.stat().st_size != 37131204:
        raise ValueError("Expected DPW5 L1 REV01 hex grid")
    b = path.read_bytes()
    if sha256(b).hexdigest() != UGRID:
        raise ValueError("Use the unmodified NASA DPW5 L1.T.rev01.p3d.hex.r8.ugrid")
    head = struct.unpack_from(">10i", b)
    if (
        head != (28, *SHAPE, 28, len(b) - 44)
        or struct.unpack_from(">i", b, len(b) - 4)[0] != head[-1]
    ):
        raise ValueError("Bad UGRID header or payload size")
    n, _, m, _, _, _, e = SHAPE
    xyz = np.frombuffer(b, ">f8", n * 3, 40).astype("d").reshape(-1, 3) * 0.0254
    s = 40 + 24 * n
    q = np.frombuffer(b, ">i4", 4 * m, s).astype("i").reshape(-1, 4) - 1
    s += 16 * m
    mark = np.frombuffer(b, ">i4", m, s).astype("i")
    s += 4 * m
    h = np.frombuffer(b, ">i4", 8 * e, s).astype("i").reshape(-1, 8) - 1
    if (
        s + 32 * e + 4 != len(b)
        or not np.isfinite(xyz).all()
        or min(q.min(), h.min()) < 0
        or max(q.max(), h.max()) >= n
        or not np.array_equal(np.unique(mark), np.arange(1, 19))
    ):
        raise ValueError("Bad grid connectivity or coordinates")
    g = Grid(xyz, q, mark, h)
    return g if level == "L1" else coarsen(g, level)


def full_span(g):
    """Join both sides before solving. No flow result is reflected.

    Eliminate the symmetry patch, weld every vertex on y=0 and reflect each
    off-plane node once. Flip one local brick axis and reverse face winding to
    maintain positive cell orientation and the SU2 inward boundary order.
    """
    import numpy as np

    xyz = g.xyz
    seam = np.unique(g.quad[g.marker <= 8])
    if (
        g.full
        or not len(seam)
        or not np.array_equal(np.flatnonzero(xyz[:, 1] == 0), seam)
        or (xyz[:, 1] < 0).any()
    ):
        raise ValueError("Expected a half grid with every centre-plane vertex identified")
    outer = np.flatnonzero(xyz[:, 1] > 0)
    mirror = np.arange(len(xyz), dtype=np.int32)
    mirror[outer] = np.arange(len(outer)) + len(xyz)
    points = np.vstack((xyz, xyz[outer] * [1.0, -1.0, 1.0]))
    q = g.quad[g.marker > 8]
    quad = np.vstack((q, mirror[q][:, [0, 3, 2, 1]]))
    marker = np.tile(g.marker[g.marker > 8], 2)
    hexes = np.vstack((g.hexes, mirror[g.hexes][:, [1, 0, 3, 2, 5, 4, 7, 6]]))
    return Grid(points, quad, marker, hexes, "full-" + g.level)


def coarsen(g, level):
    """Aggregate complete brick groups without changing the physical scale.

    PLOT3D L1.T.rev01.p3d has five blocks with 49 points along k. The UGRID
    stores j fastest, then k, then i. Check each neighbor pair before using
    that order. No group can cross a boundary condition or block interface.
    """
    import numpy as np

    if g.level != "L1" or level == "L1" or level not in MESHES or level.startswith("full-"):
        raise ValueError("Expected a supported reduction of the original L1")
    step = tuple(map(int, level))
    corner = np.array(
        [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1], [0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]]
    )
    pairs = [
        ([0, 3, 7, 4], [1, 5, 6, 2]),
        ([0, 1, 2, 3], [4, 7, 6, 5]),
        ([0, 4, 5, 1], [3, 2, 6, 7]),
    ]
    lookup = {tuple(sorted(row)): int(t) for row, t in zip(g.quad, g.marker, strict=True)}
    quads, hexes, markers = [], [], []
    start = 0
    for m, n in [(32, 32), (128, 32), (128, 16), (128, 32), (32, 64)]:
        shape = (m, 48, n)
        end = start + m * 48 * n
        block = g.hexes[start:end].reshape(*shape, 8)
        start = end
        coarse = np.stack(
            [
                block[(*[slice((w - 1) * v, None, w) for w, v in zip(step, node, strict=True)], i)]
                for i, node in enumerate(corner)
            ],
            -1,
        )
        hexes.append(coarse.reshape(-1, 8))
        for axis, banks in enumerate(pairs):
            count = block.shape[axis]
            first, second = banks
            if not np.array_equal(
                block.take(np.arange(1, count), axis=axis)[..., first],
                block.take(np.arange(count - 1), axis=axis)[..., [second[i] for i in (0, 3, 2, 1)]],
            ):
                raise ValueError("Unexpected brick ordering")
            for pos, f in zip((0, -1), banks, strict=True):
                whole = block.take(pos, axis=axis)[..., f]
                raw = np.array(
                    [lookup.get(tuple(sorted(row)), 0) for row in whole.reshape(-1, 4)]
                ).reshape(whole.shape[:2])
                r, t = np.delete(step, axis)
                patch = raw[::r, ::t]
                if not np.array_equal(np.repeat(np.repeat(patch, r, axis=0), t, axis=1), raw):
                    raise ValueError("A coarse face crosses a grid or marker boundary")
                section = coarse.take(pos, axis=axis)[..., f]
                quads.append(section[patch != 0])
                markers.append(patch[patch != 0])
    pts, labels = np.unique(np.vstack(hexes).ravel(), return_inverse=True)
    idx = np.full(len(g.xyz), -1, dtype=int)
    idx[pts] = np.arange(len(pts))
    boundary = idx[np.vstack(quads)].astype(np.int32)
    if boundary.min() < 0 or start != len(g.hexes):
        raise ValueError("Missing boundary vertex or block")
    return Grid(
        g.xyz[pts], boundary, np.concatenate(markers), labels.reshape(-1, 8).astype(np.int32), level
    )


def grid_report(g):
    """Verify face orientation topologically. Preserve the original cyclic order.

    A single off-surface corner test cannot distinguish a reversed face from
    a highly warped thin boundary-layer cell. Check the adjacent hex on every
    face, all 8 Gauss points per cell and report any nonpositive corner tests.
    """
    from collections import Counter

    import numpy as np

    q, h, x = g.quad, g.hexes, g.xyz
    edges = Counter(
        (int(a), int(b)) for a, b in zip(q.ravel(), np.roll(q, -1, axis=1).ravel(), strict=True)
    )
    if len(edges) != 4 * len(q) or any((b, a) not in edges for a, b in edges):
        raise ValueError("Boundary is not closed and consistently oriented")
    if g.full:
        if (g.marker <= 8).any() or not x[:, 1].min() < 0 < x[:, 1].max():
            raise ValueError("A full-span domain cannot contain a symmetry plane boundary")
    elif np.any(x[np.unique(q[g.marker <= 8]), 1] != 0) or x[:, 1].min() < 0:
        raise ValueError("Expected a y-symmetric half domain")
    corners = np.array(
        [
            [-1, -1, -1],
            [1, -1, -1],
            [1, 1, -1],
            [-1, 1, -1],
            [-1, -1, 1],
            [1, -1, 1],
            [1, 1, 1],
            [-1, 1, 1],
        ]
    )
    faces = np.array(
        [
            [0, 1, 2, 3],
            [4, 7, 6, 5],
            [0, 4, 5, 1],
            [3, 2, 6, 7],
            [1, 5, 6, 2],
            [0, 3, 7, 4],
        ]
    )
    boundary = np.zeros(len(x), bool)
    boundary[np.unique(q)] = True
    lookup = {tuple(sorted(t)): i for i, t in enumerate(q)}
    matches = np.zeros(len(q), int)

    def gradients(pt):
        t = 1 + pt[None, :] * corners
        return corners * t[:, [1, 2, 0]] * t[:, [2, 0, 1]] / 8

    minimum = math.inf
    min_ratio = math.inf
    low = 0
    for start in range(0, len(h), 8192):
        e = h[start : start + 8192]
        for face in faces:
            nodes = e[:, face]
            for direct in nodes[boundary[nodes].all(1)]:
                ix = lookup.get(tuple(sorted(direct)))
                if ix is None:
                    continue
                if not np.array_equal(np.roll(direct, -list(direct).index(q[ix, 0])), q[ix]):
                    raise ValueError("Boundary normal disagrees with the adjacent volume")
                matches[ix] += 1
        points = x[e].transpose(0, 2, 1)
        gp = np.stack(
            [np.linalg.det(points @ gradients(pt / math.sqrt(3))) for pt in corners],
            axis=1,
        )
        if not (gp > 0).all():
            raise ValueError("Invalid Gauss-point Jacobian")
        minimum = min(minimum, float(gp.sum(1).min()))
        min_ratio = min(min_ratio, float((gp.min(1) / gp.max(1)).min()))
        # Corner singularities are reported separately from integration point tests.
        j = np.stack([np.linalg.det(points @ gradients(pt)) for pt in corners], axis=1)
        low += int((j.min(1) <= 1e-10 * gp.max(1)).sum())
    if np.any(matches != 1):
        raise ValueError("Boundary must have one adjacent volume per face")
    return {
        "source": SOURCE,
        "sourceSHA256": UGRID,
        "meshSHA256": MESHES[g.level],
        "level": g.level,
        "nodes": len(x),
        "cells": len(h),
        "boundaryQuads": len(q),
        "wallQuads": len(g.body),
        "areaM2": AREA,
        "halfAreaM2": AREA / 2,
        "referenceLengthM": CHORD,
        "minVolumeM3": minimum,
        "minGaussRatio": min_ratio,
        "lowOrNegativeCornerCells": low,
        "cornerThresholdRelative": 1e-10,
        "symmetric": not g.full,
        **({"halfDomain": False, "centrePlaneNodes": int(np.sum(x[:, 1] == 0))} if g.full else {}),
        "units": "m",
    }


def mesh(g, path):
    import numpy as np

    with path.open("w", encoding="ascii", newline="\n") as f:
        print("NDIME= 3", file=f)
        print("NELEM=", len(g.hexes), file=f)
        np.savetxt(f, np.c_[g.hexes, np.arange(len(g.hexes))], fmt="12 " + " ".join(["%i"] * 9))
        print("NPOIN=", len(g.xyz), file=f)
        np.savetxt(f, np.c_[g.xyz, np.arange(len(g.xyz))], fmt="%.16g %.16g %.16g %i")
        print("NMARK= 2" if g.full else "NMARK= 3", file=f)
        for name, patch in (
            ("body", g.body),
            ("symmetry", g.quad[g.marker <= 8]),
            ("farfield", g.quad[g.marker >= 14]),
        ):
            if g.full and name == "symmetry":
                continue
            print("MARKER_TAG=", name, file=f)
            print("MARKER_ELEMS=", len(patch), file=f)
            np.savetxt(f, patch, fmt="9 %i %i %i %i")
    if sha256(path.read_bytes()).hexdigest() != MESHES[g.level]:
        raise ValueError("Conversion does not match the reference grid")


def scales(mach=REFERENCE_MACH, temperature=TEMP, reynolds=REYNOLDS, *, length=CHORD):
    """SU2 STANDARD_AIR with Sutherland viscosity, INIT_OPTION=REYNOLDS."""
    velocity = mach * math.sqrt(1.4 * 287.058 * temperature)
    mu = 1.716e-5 * (temperature / 273.15) ** 1.5 * (273.15 + 110.4) / (temperature + 110.4)
    rho = reynolds * mu / (velocity * length)
    return {
        "velocityMS": velocity,
        "viscosityPas": mu,
        "densityKgM3": rho,
        "dynamicPa": 0.5 * rho * velocity**2,
        "staticPa": rho * 287.058 * temperature,
    }


def configuration(
    mach=REFERENCE_MACH,
    angle=ANGLE,
    temperature=TEMP,
    reynolds=REYNOLDS,
    iterations=DEFAULT_ITERS,
    cfl=50.0,
    linear_steps=5,
    restart=False,
    full=False,
    sideslip=0.0,
    *,
    length=CHORD,
    area=AREA,
    origin=ORIGIN,
):
    if (
        not 0 < area <= 1e7
        or not 0 < length <= 1e6
        or len(origin) != 3
        or any(not -1e6 <= v <= 1e6 for v in origin)
        or not (0.15 if full else 0.2) <= mach <= 0.9
        or not -3 <= angle <= 6
        or not 200 <= temperature <= 350
        or not 1e6 <= reynolds <= 3e7
        or type(iterations) != int
        or not 100 <= iterations <= 20000
        or type(restart) is not bool
        or type(full) is not bool
        or type(sideslip) not in (int, float)
        or not -10 <= sideslip <= 10
        or (not full and sideslip != 0)
        or type(linear_steps) is not int
        or not 1 <= linear_steps <= 15
        or not 1 <= cfl <= 500
    ):
        raise ValueError(
            "Check Mach, incidence, sideslip (nonzero requires full span), temperature, "
            "Reynolds number, CFL and iteration budgets"
        )
    symmetry = "" if full else "MARKER_SYM= ( symmetry )\n"
    return f"""SOLVER= RANS
KIND_TURB_MODEL= SA
MATH_PROBLEM= DIRECT
RESTART_SOL= {"YES" if restart else "NO"}
MACH_NUMBER= {mach:.16g}
AOA= {angle:.16g}
SIDESLIP_ANGLE= {float(sideslip)}
INIT_OPTION= REYNOLDS
FREESTREAM_OPTION= TEMPERATURE_FS
FREESTREAM_TEMPERATURE= {temperature:.16g}
REYNOLDS_NUMBER= {reynolds:.16g}
REYNOLDS_LENGTH= {length}
REF_DIMENSIONALIZATION= FREESTREAM_VEL_EQ_ONE
FLUID_MODEL= STANDARD_AIR
VISCOSITY_MODEL= SUTHERLAND
MU_REF= 1.716E-5
MU_T_REF= 273.15
SUTHERLAND_CONSTANT= 110.4
CONDUCTIVITY_MODEL= CONSTANT_PRANDTL
PRANDTL_LAM= 0.72
PRANDTL_TURB= 0.90
REF_ORIGIN_MOMENT_X= {origin[0]}
REF_ORIGIN_MOMENT_Y= {origin[1]}
REF_ORIGIN_MOMENT_Z= {origin[2]}
REF_LENGTH= {length}
REF_AREA= {area if full else area / 2}
MARKER_HEATFLUX= ( body, 0.0 )
MARKER_FAR= ( farfield )
{symmetry}MARKER_PLOTTING= ( body )
MARKER_MONITORING= ( body )
NUM_METHOD_GRAD= GREEN_GAUSS
CFL_NUMBER= {float(cfl)}
CFL_ADAPT= NO
ITER= {iterations}
LINEAR_SOLVER= FGMRES
LINEAR_SOLVER_PREC= ILU
LINEAR_SOLVER_ERROR= 1E-4
LINEAR_SOLVER_ITER= {linear_steps}
MGLEVEL= 0
CONV_NUM_METHOD_FLOW= JST
MUSCL_FLOW= NO
JST_SENSOR_COEFF= ( 0.5, 0.02 )
CENTRAL_JACOBIAN_FIX_FACTOR= 4.0
TIME_DISCRE_FLOW= EULER_IMPLICIT
CONV_NUM_METHOD_TURB= SCALAR_UPWIND
MUSCL_TURB= NO
TIME_DISCRE_TURB= EULER_IMPLICIT
CONV_FIELD= RMS_DENSITY
CONV_RESIDUAL_MINVAL= -9
CONV_STARTITER= {100 if restart else 60}
MESH_FILENAME= fluid.su2
MESH_FORMAT= SU2
REORIENT_ELEMENTS= NO
TABULAR_FORMAT= CSV
CONV_FILENAME= history
VOLUME_FILENAME= flow
SURFACE_FILENAME= surface
OUTPUT_FILES= ( RESTART, SURFACE_CSV, SURFACE_PARAVIEW, PARAVIEW )
OUTPUT_WRT_FREQ= ( 150, 150, 150, {iterations} )
SCREEN_WRT_FREQ_INNER= 10
SCREEN_OUTPUT= ( INNER_ITER, WALL_TIME, RMS_DENSITY, RMS_ENERGY, RMS_NU_TILDE, LIFT, DRAG, CFL_NUMBER )
HISTORY_OUTPUT= ( ITER, RMS_RES, AERO_COEFF )
VOLUME_OUTPUT= ( COORDINATES, SOLUTION, PRIMITIVE )
WRT_FORCES_BREAKDOWN= YES
BREAKDOWN_FILENAME= forces_breakdown.dat
"""


def prepare(source, destination, *, level="L1", **options):
    grid = read(source, level=level)
    cfg = configuration(restart=False, full=grid.full, **options)
    report = grid_report(grid)
    destination = Path(destination)
    destination.mkdir(exist_ok=False, parents=True)
    mesh(grid, destination / "fluid.su2")
    (destination / "wing.cfg").write_text(cfg, encoding="ascii", newline="\n")
    (destination / "grid.json").write_text(json.dumps(report, indent=2) + "\n", encoding="ascii")
    return report
