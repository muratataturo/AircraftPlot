"""Optional, local SU2 Euler bridge for a closed, single-body STL.

Prepare the external mesh here, run SU2_CFD wing.cfg separately, then collect.
Only the matching, outward-oriented STL and its pressure JSON enter the FEM.
"""

import argparse
import csv
import json
import math
import struct
from hashlib import sha256
from pathlib import Path

from .settings import SCHEMA
from .surface import MODEL_SCHEMA, PRESSURE_SCHEMA, UNITS, Surface


def dump(path, data):
    path.write_text(
        json.dumps(data, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8"
    )


def read_mesh(path):
    """Read the ASCII tetrahedral SU2 file produced by the case generator."""
    import numpy as np

    xyz = faces = count = None
    with path.open(encoding="ascii") as stream:
        for line in stream:
            if line.startswith("NELEM="):
                count = int(line.split("=")[1])
            if line.startswith("NPOIN="):
                n = int(line.split("=")[1].split()[0])
                xyz = np.empty((n, 3))
                for i in range(n):
                    row = next(stream).split()
                    if len(row) > 3 and int(row[-1]) != i:
                        raise ValueError("Mesh nodes must be consecutively indexed")
                    xyz[i] = row[:3]
            if line.startswith("MARKER_TAG=") and line.split("=")[1].strip() == "body":
                n = int(next(stream).split("=")[1])
                if not 4 <= n <= 150000:
                    raise ValueError("Choose a coarser surface grid (150,000 face limit)")
                faces = np.empty((n, 3), dtype=int)
                for i in range(n):
                    row = next(stream).split()
                    if row[0] != "5":
                        raise ValueError("Body elements must be triangles")
                    faces[i] = row[1:4]
    if (
        xyz is None
        or faces is None
        or count is None
        or faces.min() < 0
        or faces.max() >= len(xyz)
        or not np.isfinite(xyz).all()
    ):
        raise ValueError("Incomplete SU2 mesh or missing body marker")
    return xyz, faces, count


def oriented(xyz, faces):
    """Check shared edge directions, then make body normals point into the air."""
    import numpy as np

    directed = set()
    for a, b, c in faces:
        for i, j in ((a, b), (b, c), (c, a)):
            if i == j or (i, j) in directed:
                raise ValueError("Inconsistent body winding or non-manifold surface")
            directed.add((i, j))
    if any((j, i) not in directed for i, j in directed):
        raise ValueError("Open surface in SU2 mesh")
    pts = xyz[faces]
    area = 0.5 * np.cross(pts[:, 1] - pts[:, 0], pts[:, 2] - pts[:, 0])
    volume = np.sum(area * (pts[:, 0] - pts[0, 0])) / 3
    if not math.isfinite(volume) or volume == 0:
        raise ValueError("Empty or degenerate surface")
    return (faces if volume > 0 else faces[:, [0, 2, 1]]), abs(float(volume))


def binary_stl(points):
    import numpy as np

    normals = np.cross(points[:, 1] - points[:, 0], points[:, 2] - points[:, 0])
    normals /= np.linalg.norm(normals, axis=1)[:, None]
    data = bytearray(b"Creative Mode - SU2 pressure interface / m".ljust(80, b" "))
    data.extend(struct.pack("<I", len(points)))
    for n, tri in zip(normals, points, strict=True):
        data.extend(struct.pack("<12fH", *n, *tri.ravel(), 0))
    return bytes(data)


def parameters(directory):
    cfg = {}
    for line in (directory / "wing.cfg").read_text(encoding="utf-8-sig").splitlines():
        param, sep, value = line.partition("%")[0].partition("=")
        if sep:
            cfg[param.strip()] = value.strip()
    if (
        cfg.get("SOLVER") != "EULER"
        or cfg.get("MESH_FILENAME") != "fluid.su2"
        or cfg.get("FLUID_MODEL", "STANDARD_AIR") != "STANDARD_AIR"
    ):
        raise ValueError("Expected the generated standard air Euler configuration")
    return cfg


def surface_values(path, xyz, faces, p_inf, q):
    """Recover Cp from the conservative standard-air SI surface solution."""
    import numpy as np

    with path.open(encoding="utf-8-sig") as h:
        headers = [x.strip() for x in next(csv.reader(h, skipinitialspace=True))]
    names = ["x", "y", "z", "Density", "Momentum_x", "Momentum_y", "Momentum_z", "Energy"]
    raw = np.loadtxt(
        path, delimiter=",", skiprows=1, usecols=[headers.index(k) for k in names], ndmin=2
    )
    if not np.isfinite(raw).all() or np.any(raw[:, 3] <= 0):
        raise ValueError("Invalid flow solution")
    p = 0.4 * (raw[:, 7] - 0.5 * (raw[:, 4:7] ** 2).sum(axis=1) / raw[:, 3])
    if np.any(p <= 0):
        raise ValueError("Nonpositive surface pressure")
    nodes = np.unique(faces)

    def key(v):
        return tuple(np.round(v, 9))

    mapping = {key(v): cp for v, cp in zip(raw[:, :3], (p - p_inf) / q, strict=True)}
    if (
        len(nodes) != len(mapping)
        or len(nodes) != len(raw)
        or len({key(x) for x in xyz[nodes]}) != len(nodes)
    ):
        raise ValueError("SU2 surface points and body mesh do not match")
    values = np.empty(len(xyz))
    try:
        values[nodes] = [mapping[key(v)] for v in xyz[nodes]]
    except KeyError as exc:
        raise ValueError("Use the surface.csv from this mesh") from exc
    return values[faces]


def coefficients(points, cp, area, length, ref):
    """Median dual of a triangle assigns one third of its area to each vertex."""
    import numpy as np

    v = np.cross(points[:, 1] - points[:, 0], points[:, 2] - points[:, 0])
    loads = -v[:, None, :] * cp[:, :, None] / (6 * area)
    return np.r_[loads.sum(axis=(0, 1)), np.cross(points - ref, loads).sum(axis=(0, 1)) / length]


def history_row(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        rows = csv.reader(f, skipinitialspace=True)
        keys = [k.strip().strip('"') for k in next(rows)]
        last = None
        for row in rows:
            if row:
                last = row
    if last is None:
        raise ValueError("Empty SU2 history")
    result = dict(zip(keys, map(float, last), strict=True))
    if not all(math.isfinite(x) for x in result.values()):
        raise ValueError("Non-finite flow history")
    return result


def dynamic_pressure(p_inf, mach):
    """Use the same rounding in both import and bitwise replay of Cp."""
    return 0.7 * p_inf * mach**2


def collect(directory, *, mass_kg=0):
    """Generate a checked load case. Never execute commands from an imported file."""
    import numpy as np

    directory = Path(directory)
    cfg = parameters(directory)
    mach = float(cfg["MACH_NUMBER"])
    p_inf = float(cfg["FREESTREAM_PRESSURE"])
    area = float(cfg["REF_AREA"])
    length = float(cfg["REF_LENGTH"])
    q = dynamic_pressure(p_inf, mach)
    if not 0.01 <= q <= 1e5 or not 0 < area <= 1e7 or length <= 0:
        raise ValueError("Check flow scale, reference length, and area")
    pole = np.array([float(cfg["REF_ORIGIN_MOMENT_" + axis]) for axis in "XYZ"])
    row = history_row(directory / "history.csv")
    if row["rms[Rho]"] > -8 or row["CD"] <= 0:
        raise ValueError("Review the CFD residual and drag before exporting these loads")
    xyz, faces, cells = read_mesh(directory / "fluid.su2")
    faces, volume = oriented(xyz, faces)
    cp = surface_values(directory / "surface.csv", xyz, faces, p_inf, q)
    ref = np.array([row[k] for k in ("CFx", "CFy", "CFz", "CMx", "CMy", "CMz")])
    points = xyz[faces]
    exact = coefficients(points, cp, area, length, pole)
    serialized = coefficients(points.astype("f").astype("d"), cp, area, length, pole)
    if not np.allclose(exact, ref, rtol=1e-7, atol=1e-8) or not np.allclose(
        serialized, ref, rtol=2e-5, atol=2e-6
    ):
        raise ValueError(f"Pressure integral and CFD force/moment mismatch: {exact - ref}")
    b = binary_stl(points)
    angle = float(cfg["AOA"])
    slip = float(cfg["SIDESLIP_ANGLE"])
    profile = {
        "schema": PRESSURE_SCHEMA,
        "solver": "SU2 Euler",
        "cells": cells,
        "mach": mach,
        "angle": angle,
        "sideslip": slip,
        "dynamicPa": q,
        "iterations": int(row["Inner_Iter"]) + 1,
        "logRho": row["rms[Rho]"],
        "cp": cp.ravel().tolist(),
    }
    if cfg.get("CONV_NUM_METHOD_FLOW") == "ROE" and cfg.get("MUSCL_FLOW") == "YES":
        profile["method"] = "roe-muscl"
    body = Surface.load(
        b, mass_kg=mass_kg, area_m2=area, expected=sha256(b).hexdigest(), pressure=profile
    )
    record = {
        "schema": MODEL_SCHEMA,
        "geometry": body.metadata(),
        "pressure": profile,
        "volume": {
            "schema": SCHEMA,
            "settings": {"mode": "coupled", "pressurePa": q, "angle": angle, "sideslip": slip},
        },
    }
    result = {
        "cells": cells,
        "points": len(xyz),
        "facets": len(faces),
        "volumeM3": volume,
        "mach": mach,
        "angle": angle,
        "sideslip": slip,
        "qPa": q,
        "iterations": profile["iterations"],
        "logRho": profile["logRho"],
        **{k: row[k] for k in ("CL", "CD", "CSF", "CFx", "CFy", "CFz", "CMx", "CMy", "CMz")},
        "integrationError": float(np.max(abs(exact - ref))),
        "stlError": float(np.max(abs(serialized - ref))),
    }
    (directory / "loads.stl").write_bytes(b)
    dump(directory / "loads.json", record)
    dump(directory / "integrals.json", result)
    return result


def farfield(center, radius, level=3):
    import numpy as np

    eye = np.eye(3)
    tri = []
    for i in (1, -1):
        for j in (1, -1):
            for k in (1, -1):
                a, b, c = i * eye[0], j * eye[1], k * eye[2]
                tri.append((a, b, c) if i * j * k > 0 else (a, c, b))

    def mid(a, b):
        return (a + b) / np.linalg.norm(a + b)

    for _ in range(level):
        acc = []
        for a, b, c in tri:
            p, q, r = mid(a, b), mid(b, c), mid(c, a)
            acc.extend([(a, p, r), (p, b, q), (q, c, r), (p, q, r)])
        tri = acc
    return np.array(tri) * radius + center


def _exterior(gmsh, tri, domain, target, crease, netgen, destination, preserve=False):
    import numpy as np

    model = gmsh.model
    model.add("fluid")
    opt = gmsh.option.setNumber
    opt("General.NumThreads", 1)
    opt("General.Verbosity", 2)
    opt("Mesh.Optimize", 1)
    opt("Mesh.OptimizeThreshold", 0.35)
    opt("Mesh.Algorithm3D", 1)
    opt("Mesh.Algorithm", 6)
    opt("Mesh.MeshSizeExtendFromBoundary", 0)
    opt("Mesh.MeshSizeFromPoints", 0)
    opt("Mesh.MeshSizeFromCurvature", 0)
    flat = tri.reshape(-1, 3)
    centre = 0.5 * (flat.max(axis=0) + flat.min(axis=0))
    length = np.ptp(flat, axis=0).max()
    count = 0

    def surface(faces):
        nonlocal count
        tag = model.addDiscreteEntity(2)
        xyz, idx = np.unique(faces.reshape(-1, 3), axis=0, return_inverse=True)
        model.mesh.addNodes(2, tag, np.arange(len(xyz)) + count + 1, xyz.ravel())
        model.mesh.addElementsByType(tag, 2, [], idx.ravel() + 1 + count)
        count += len(xyz)
        return tag

    inside = surface(tri[:, [0, 2, 1]])
    if preserve:
        inner = [inside]
    else:
        model.mesh.classifySurfaces(math.radians(crease), True, True, math.pi)
        model.mesh.createGeometry()
        inner = [t for d, t in model.getEntities(2)]
        count = max(model.mesh.getNodes()[0])
    outside = surface(farfield(centre, domain * length))
    v = model.geo.addVolume([model.geo.addSurfaceLoop([outside]), model.geo.addSurfaceLoop(inner)])
    model.geo.synchronize()
    for d, tag, name in [(2, inside, "body"), (2, outside, "farfield"), (3, v, "fluid")]:
        group = model.addPhysicalGroup(d, inner if name == "body" else [tag])
        model.setPhysicalName(d, group, name)
    field = model.mesh.field
    if preserve:
        # There is no parametric surface to sample in this mode. Grow the volume
        # cells with distance from the bounding box, keeping all skin nodes.
        distance = "+".join(
            f"(Max(Abs({axis}-({center}))-({span / 2}),0))^2"
            for axis, center, span in zip("xyz", centre, np.ptp(flat, axis=0), strict=True)
        )
        formula = f"{target * length}+0.39*Sqrt({distance})"
    else:
        dist = field.add("Distance")
        field.setNumbers(dist, "SurfacesList", inner)
        opt("Mesh.MeshSizeMin", target * length * 0.5)
        field.setNumber(dist, "Sampling", 64)
        formula = f"{target * length}+0.37*F{dist}"
    size = field.add("MathEval")
    field.setString(size, "F", formula)
    field.setAsBackgroundMesh(size)
    model.mesh.generate(3)
    if netgen:
        model.mesh.optimize("Netgen", force=True, niter=3)
    t, _p, _ = model.mesh.getNodes()
    elem = model.mesh.getElements(3)[1][0]
    q = model.mesh.getElementQualities(elem, "minSICN")
    if len(q) == 0 or not np.isfinite(q).all() or np.min(q) <= 0:
        raise ValueError("Nonpositive tetrahedral Jacobian in the fluid volume")
    skins = model.mesh.getElements(2)[1][0]
    sq = model.mesh.getElementQualities(skins, "minSICN")
    if len(sq) == 0 or not np.isfinite(sq).all() or np.min(sq) <= 0:
        raise ValueError("Invalid boundary triangles")
    gmsh.write(str(destination))
    return {
        "minSICN": float(np.min(q)),
        "minSurfaceSICN": float(np.min(sq)),
        "cells": len(q),
        "nodes": len(t),
        "length": float(length),
    }


def generate(func, *args):
    import gmsh

    if gmsh.isInitialized():
        raise ValueError("Generate this case in an independent Gmsh session")
    gmsh.initialize(readConfigFiles=False)
    try:
        gmsh.logger.start()
        result = func(gmsh, *args)
        items = [line for line in gmsh.logger.get() if line.lower().startswith("warning")]
        result["gmsh"] = gmsh.__version__
        result["warnings"] = items
        return result
    finally:
        gmsh.logger.stop()
        gmsh.finalize()


def prepare(
    directory,
    body,
    *,
    mach=0.35,
    static_pa=101325.0,
    temperature_k=288.15,
    angle=6,
    sideslip=3,
    size=0.009,
    far=8,
    crease=24,
    origin=None,
    netgen=True,
    keep_surface=False,
    muscl=False,
):
    """Tetrahedral outer domain. Geometry and length inputs are SI after STL import."""
    import numpy as np

    directory = Path(directory)
    if not (
        0.05 <= mach <= 1
        and 1 <= static_pa <= 130000
        and 100 <= temperature_k <= 400
        and 0.01 <= dynamic_pressure(static_pa, mach) <= 1e5
        and -20 <= angle <= 20
        and -15 <= sideslip <= 15
        and 0.002 <= size <= 0.1
        and 2 <= far <= 40
        and 5 <= crease < 90
        and body.area_m2 > 0
    ):
        raise ValueError("Check area, angles, Mach number and meshing parameters")
    if directory.exists() and any(directory.iterdir()):
        raise ValueError("Use an empty case directory to keep the mesh and solution together")
    directory.mkdir(parents=True, exist_ok=True)
    tri = np.asarray(body.triangles).reshape(-1, 10)[:, :9].reshape(-1, 3, 3)
    lo = tri.min(axis=(0, 1))
    hi = tri.max(axis=(0, 1))
    pole = list(origin) if origin else list(0.5 * (lo + hi))
    if not origin:
        pole[0] = lo[0] + 0.42 * (hi[0] - lo[0])
    if len(pole) != 3 or not all(math.isfinite(x) for x in pole):
        raise ValueError("Check moment origin")
    areaM2 = body.area_m2
    meshpath = directory / "fluid.su2"
    if keep_surface:
        points, index = np.unique(tri.reshape(-1, 3), axis=0, return_inverse=True)
        faces, _ = oriented(points, index.reshape(-1, 3))
        tri = points[faces]
    info = generate(_exterior, tri, far, size, crease, netgen, meshpath, keep_surface)
    length = info["length"]
    xyz, faces, _ = read_mesh(meshpath)
    _, vol = oriented(xyz, faces)
    if keep_surface:
        # Vertex ordering may change in SU2. Check every input face modulo permutation.
        def signature(soup):
            coords, ids = np.unique(soup.reshape(-1, 3), axis=0, return_inverse=True)
            mapping = np.sort(ids.reshape(-1, 3), axis=1)
            return coords, mapping[np.lexsort(mapping.T)]

        actual, connectivity = signature(xyz[faces])
        original, expected = signature(tri)
        if not np.array_equal(expected, connectivity) or not np.allclose(
            actual, original, rtol=1e-12, atol=1e-12
        ):
            raise ValueError("The generated boundary no longer matches the supplied surface")
        info["preserved"] = True
    info.update(
        stlSha256=body.digest,
        meshSha256=sha256(meshpath.read_bytes()).hexdigest(),
        areaM2=areaM2,
        bodyVolumeM3=vol,
        facets=len(faces),
        size=size,
        far=far,
        crease=crease,
        netgen=netgen,
    )
    dump(directory / "mesh.json", info)
    cfg = configuration(
        mach, angle, sideslip, static_pa, temperature_k, pole, length, areaM2, muscl
    )
    (directory / "wing.cfg").write_text(cfg, encoding="ascii")
    return info


def configuration(mach, angle, sideslip, static_pa, temperature_k, pole, length, areaM2, muscl):
    """Return the same checked Euler configuration for both volume meshers."""
    cfg = f"""SOLVER= EULER
MATH_PROBLEM= DIRECT
MACH_NUMBER= {mach}
AOA= {angle}
SIDESLIP_ANGLE= {sideslip}
FREESTREAM_PRESSURE= {static_pa}
FREESTREAM_TEMPERATURE= {temperature_k}
REF_ORIGIN_MOMENT_X= {pole[0]}
REF_ORIGIN_MOMENT_Y= {pole[1]}
REF_ORIGIN_MOMENT_Z= {pole[2]}
REF_LENGTH= {length}
REF_AREA= {areaM2}
MARKER_EULER= ( body )
MARKER_FAR= ( farfield )
MARKER_PLOTTING= ( body )
MARKER_MONITORING= ( body )
NUM_METHOD_GRAD= {"GREEN_GAUSS" if muscl else "WEIGHTED_LEAST_SQUARES"}
CFL_NUMBER= 5.0
CFL_ADAPT= YES
CFL_ADAPT_PARAM= ( 0.5, 1.25, 1.0, 150.0, 0.001, 20 )
ITER= 500
LINEAR_SOLVER= FGMRES
LINEAR_SOLVER_PREC= LU_SGS
LINEAR_SOLVER_ERROR= 1E-4
LINEAR_SOLVER_ITER= 8
MGLEVEL= 0
CONV_NUM_METHOD_FLOW= ROE
JST_SENSOR_COEFF= ( 0.5, 0.02 )
TIME_DISCRE_FLOW= EULER_IMPLICIT
CONV_FIELD= RMS_DENSITY
CONV_RESIDUAL_MINVAL= -9
CONV_STARTITER= 20
MESH_FILENAME= fluid.su2
MESH_FORMAT= SU2
TABULAR_FORMAT= CSV
CONV_FILENAME= history
VOLUME_FILENAME= flow
SURFACE_FILENAME= surface
OUTPUT_FILES= ( SURFACE_CSV, SURFACE_PARAVIEW, PARAVIEW )
OUTPUT_WRT_FREQ= 10000
SCREEN_WRT_FREQ_INNER= 20
SCREEN_OUTPUT= ( INNER_ITER, RMS_DENSITY, RMS_ENERGY, LIFT, DRAG, CFL_NUMBER )
HISTORY_OUTPUT= ( ITER, RMS_RES, AERO_COEFF )
MUSCL_FLOW= {"YES" if muscl else "NO"}
SLOPE_LIMITER_FLOW= {"BARTH_JESPERSEN" if muscl else "VENKATAKRISHNAN"}
VENKAT_LIMITER_COEFF= 0.02
VOLUME_OUTPUT= ( COORDINATES, SOLUTION, PRIMITIVE )
"""
    if muscl:
        cfg += "LIMITER_ITER= 100\n"
    return cfg


def _interior(gmsh, tri, size, path, digest, optimize=False):
    """Preserve every boundary vertex of the pressure triangulation."""
    import numpy as np

    pts, idx = np.unique(tri.reshape(-1, 3), axis=0, return_inverse=True)
    idx = idx.reshape(-1, 3)
    _, volume = oriented(pts, idx)
    model = gmsh.model
    model.add("solid")
    opt = gmsh.option.setNumber
    opt("General.NumThreads", 1)
    opt("General.Verbosity", 2)
    opt("Mesh.Algorithm3D", 1)
    opt("Mesh.Optimize", 1)
    opt("Mesh.OptimizeThreshold", 0.35)
    opt("Mesh.MeshSizeMax", size)
    opt("Mesh.MeshSizeExtendFromBoundary", 0)
    opt("Mesh.MeshSizeFromPoints", 0)
    tag = model.addDiscreteEntity(2)
    model.mesh.addNodes(2, tag, np.arange(len(pts)) + 1, pts.ravel())
    model.mesh.addElementsByType(tag, 2, [], idx.ravel() + 1)
    model.geo.addVolume([model.geo.addSurfaceLoop([tag])])
    model.geo.synchronize()
    model.mesh.generate(3)
    if optimize:
        model.mesh.optimize("Netgen", force=True, niter=3)
    ids, xyz, _ = model.mesh.getNodes()
    elem = model.mesh.getElements(3)
    if len(elem[0]) != 1 or elem[0][0] != 4:
        raise ValueError("Only linear tetrahedra are supported")
    q = model.mesh.getElementQualities(elem[1][0], "minSICN")
    if not len(q) or not np.isfinite(q).all() or q.min() <= 0:
        raise ValueError("Invalid structural element quality")
    lookup = np.full(int(ids.max()) + 1, -1, dtype=int)
    lookup[ids] = np.arange(len(ids))
    cells = lookup[elem[2][0].reshape(-1, 4)]
    points = xyz.reshape(-1, 3)
    if len(points) > 55000 or len(cells) > 260000:
        raise ValueError("Use a coarser structural mesh")
    if not np.array_equal(points[: len(pts)], pts) or np.min(cells) < 0:
        raise ValueError("Unexpected boundary node renumbering")
    x = points[cells]
    vols = np.linalg.det(x[:, 1:] - x[:, :1]) / 6
    if np.any(vols <= 0) or not math.isclose(float(vols.sum()), volume, rel_tol=1e-8):
        raise ValueError("The solid mesh does not fill the body consistently")
    data = struct.pack(
        "<8s32s4I", b"AEROTET1", bytes.fromhex(digest), len(points), len(cells), len(idx), 1
    )
    data += (
        points.astype("<f8").tobytes() + cells.astype("<i4").tobytes() + idx.astype("<i4").tobytes()
    )
    path.write_bytes(data)
    return {
        "tetraSha256": sha256(data).hexdigest(),
        "volumeM3": volume,
        "minSICN": float(q.min()),
        "nodes": len(points),
        "elements": len(cells),
        "maxSizeM": float(size),
    }


def fit_surface(directory, model, *, size=0.009, optimize=False):
    """Build a matching TET4 solid independently of any flow result."""
    import numpy as np

    if not 0.002 <= size <= 0.25 or model.unit != "m":
        raise ValueError("Use a surface in metres and a relative size in [.002, .25]")
    directory = Path(directory)
    triangles = np.asarray(model.triangles).reshape(-1, 10)[:, :9].reshape(-1, 3, 3)
    bound = float(np.ptp(triangles.reshape(-1, 3), axis=0).max()) * size
    result = generate(_interior, triangles, bound, directory / "loads.tet", model.digest, optimize)
    if optimize:
        result["netgen"] = True
    dump(directory / "solid.json", result)
    return result


def fit(directory, *, size=0.009, optimize=False):
    """Build a fitted solid on the exported skin and select it in loads.json."""
    directory = Path(directory)
    record = json.loads((directory / "loads.json").read_text(encoding="utf-8"))
    g = record["geometry"]
    model = Surface.load(
        directory / "loads.stl",
        area_m2=g["areaM2"],
        expected=g["sha256"],
        pressure=record["pressure"],
    )
    result = fit_surface(directory, model, size=size, optimize=optimize)
    record["tetraSha256"] = result["tetraSha256"]
    record["volume"]["settings"].update(pressureGrid="tet4", steps=1)
    dump(directory / "loads.json", record)
    return result


def grid_skin(design, resolution=64):
    """Extract an isosurface from the filled mask. The result depends on grid size."""
    import numpy as np
    from scipy.ndimage import gaussian_filter
    from skimage.measure import marching_cubes

    from .engine import Kernel, facets

    if not 16 <= resolution <= 160:
        raise ValueError("Grid size must be 16..160")
    m = Kernel()
    a = m.mesh(facets(design), resolution, 0)
    if a["components"] != 1:
        raise ValueError("Separate parts in grid. Check the aircraft and resolution.")
    dims = tuple(int(a[k]) for k in ("nz", "ny", "nx"))
    mask = np.array(m.read(a["ptrMask"], "B", a["gridCells"])).reshape(dims).transpose(2, 1, 0)
    field = gaussian_filter((mask > 0).astype("f"), sigma=0.42, mode="constant")
    points, tri, _, _ = marching_cubes(field, 0.5, allow_degenerate=False)
    points = (points.astype("d") + 0.5) * a["h"] + np.array([a["x0"], a["y0"], a["z0"]])
    faces, _ = oriented(points, tri)
    data = binary_stl(points[faces])
    Surface.load(data)
    return data


def loft(design, *, tolerance=0.0001):
    """Boolean union of the static, closed lofts. Reject disconnected airframes."""
    import manifold3d as m
    import numpy as np

    from ..loft import surfaces

    if not 0 <= tolerance <= 0.01:
        raise ValueError("Invalid relative simplification tolerance")
    parts = []
    for name, _, _, raw, faces in surfaces(design, True, True):
        if name == "propeller":
            continue
        x = np.array(raw).reshape(-1, 3)
        f = np.array(faces).reshape(-1, 3)
        p = x[f]
        signed = np.sum(p[:, 0] * np.cross(p[:, 1], p[:, 2])) / 6
        if signed < 0:
            f = f[:, [0, 2, 1]]
        part = m.Manifold(m.Mesh64(x, np.ascontiguousarray(f, np.uint64)))
        if part.status() != m.Error.NoError or part.volume() <= 0:
            raise ValueError(f"The {name} surface could not be closed. Use an inspected STL.")
        parts.append(part)
    union = m.Manifold.batch_boolean(parts, m.OpType.Add)
    if union.status() != m.Error.NoError:
        raise ValueError("Part union failed")
    # Discard enclosed cavities (negative orientation) and zero-volume debris.
    components = [p for p in union.decompose() if p.volume() > 1e-10 * union.volume()]
    if len(components) != 1:
        raise ValueError("Separate external bodies. Join them in CAD before generating a volume.")
    body = components[0].as_original()
    size = max(design["length"], design["span"]) * tolerance
    if size:
        body = body.simplify(size)
    mesh = body.to_mesh64()
    pts = np.asarray(mesh.vert_properties)[:, :3]
    faces, _ = oriented(pts, mesh.tri_verts)
    raw = binary_stl(pts[faces])
    Surface.load(raw)
    return raw


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)
    cad = sub.add_parser("loft", help="Union an aircraft's static parts into a metre-scale STL")
    cad.add_argument("path", type=Path)
    source = cad.add_mutually_exclusive_group(required=True)
    source.add_argument("--key")
    source.add_argument("--read", type=Path)
    cad.add_argument("--grid", type=int, default=64, help="Regular grid for the contour surface")
    cad.add_argument(
        "--boolean",
        action="store_true",
        help="Try a direct static part union instead of the mask isosurface",
    )
    cad.add_argument("--tolerance", type=float, default=0.0001)
    gen = sub.add_parser("prepare", help="Build a compressible inviscid case from a closed STL")
    gen.add_argument("path", type=Path)
    gen.add_argument("--stl", type=Path, required=True)
    gen.add_argument("--unit", choices=UNITS, default="m")
    gen.add_argument("--area-m2", type=float, required=True)
    gen.add_argument(
        "--no-netgen", action="store_true", help="Skip optional volume mesh optimization"
    )
    gen.add_argument(
        "--keep-surface",
        action="store_true",
        help="Use the submitted closed triangulation as the CFD boundary without remeshing",
    )
    gen.add_argument(
        "--muscl",
        action="store_true",
        help="Use Roe MUSCL, Green-Gauss and Barth-Jespersen with limiter frozen after 100 iterations",
    )
    gen.add_argument("--origin", type=float, nargs=3, help="Moment reference in metres, x y z")
    for name, default in [
        ("mach", 0.35),
        ("static-pa", 101325.0),
        ("temperature-k", 288.15),
        ("angle", 6),
        ("sideslip", 3),
        ("size", 0.009),
        ("far", 8),
        ("crease", 24),
    ]:
        gen.add_argument("--" + name, type=float, default=default)
    read = sub.add_parser("collect", help="Check SU2 forces and export loads.stl with loads.json")
    read.add_argument("path", type=Path)
    read.add_argument("--mass-kg", type=float, default=0)
    tet = sub.add_parser("fit", help="Mesh the solid, preserving the pressure triangulation")
    tet.add_argument("path", type=Path)
    tet.add_argument("--size", type=float, default=0.009)
    tet.add_argument(
        "--netgen", action="store_true", help="Optimize interior tetrahedra with Netgen"
    )
    args = p.parse_args(argv)
    try:
        if args.command == "loft":
            from .. import design
            from ..engineering.__main__ import load_input

            d = design(args.key) if args.key else load_input(args.read)[1]
            data = loft(d, tolerance=args.tolerance) if args.boolean else grid_skin(d, args.grid)
            args.path.write_bytes(data)
            out = {
                "surface": "boolean" if args.boolean else f"grid-{args.grid}",
                "triangles": (len(data) - 84) // 50,
                "unit": "m",
                "planformM2": d["area"],
            }
        elif args.command == "prepare":
            body = Surface.load(args.stl, unit=args.unit, area_m2=args.area_m2)
            out = prepare(
                args.path,
                body,
                mach=args.mach,
                static_pa=args.static_pa,
                temperature_k=args.temperature_k,
                angle=args.angle,
                sideslip=args.sideslip,
                size=args.size,
                far=args.far,
                crease=args.crease,
                origin=args.origin,
                netgen=not args.no_netgen,
                keep_surface=args.keep_surface,
                muscl=args.muscl,
            )
            print("Inspect the mesh. Run SU2_CFD wing.cfg in the new directory.")
        elif args.command == "collect":
            out = collect(args.path, mass_kg=args.mass_kg)
        else:
            out = fit(args.path, size=args.size, optimize=args.netgen)
        print(json.dumps(out, indent=2, allow_nan=False))
    except ImportError as exc:
        p.error(f"Install the optional su2 dependencies. {exc}")
    except (ValueError, IndexError, KeyError, TypeError, OSError, StopIteration) as exc:
        p.error(str(exc))


if __name__ == "__main__":
    main()
