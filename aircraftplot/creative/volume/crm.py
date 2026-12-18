"""Turn the specific public NASA DPW6 baseline STEP assembly into a closed STL.

Download the archive listed at
https://www.nasa.gov/common_research_model/high-speed-crm/geometry/ .
No source CAD is bundled. Only the static, nominal-incidence STEP is supported.
Three open shells require different treatments at the symmetry plane and joints.
This produces a derived research mesh. It does not model an operating aircraft.
"""

import argparse
import json
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import BadZipFile, ZipFile

from .su2 import binary_stl, generate, oriented

STEP = "STEP/DPW6_CRM_wbnpt_ih+0_v09_2016-01-28_cf.stp"
DIGEST = "a965d7e6fac690c6d01f453e65d9ef1046500069d97bd01c501eb6865010beae"
PARAMETERS = {"coarse": (0.82, 12), "medium": (0.55, 16), "fine": (0.45, 18)}
REFERENCE_AREA = 594720 * 0.0254**2
ORIGIN = (1325.90 * 0.0254, 0.0, 177.95 * 0.0254)


def source(path):
    """Read just the named member. Never extract filenames from the archive."""
    path = Path(path)
    if path.suffix.lower() == ".zip":
        with ZipFile(path) as z:
            member = z.getinfo(STEP)
            if member.file_size != 20878458:
                raise ValueError("Unexpected DPW6 member size")
            raw = z.read(member)
    else:
        if path.stat().st_size > 24 * 1024**2:
            raise ValueError("Expected the DPW6 v09 nominal STEP file")
        raw = path.read_bytes()
    if sha256(raw).hexdigest() != DIGEST:
        raise ValueError("Expected the unmodified DPW6 v09 nominal STEP from NASA")
    return raw


def triangulate(gmsh, path, size, curvature):
    import numpy as np

    model = gmsh.model
    mesh = model.mesh
    opt = gmsh.option.setNumber
    opt("General.NumThreads", 1)
    opt("General.Verbosity", 2)
    gmsh.option.setString("Geometry.OCCTargetUnit", "M")
    model.occ.importShapes(str(path))
    model.occ.synchronize()
    opt("Mesh.MeshSizeExtendFromBoundary", 0)
    opt("Mesh.MeshSizeFromPoints", 0)
    opt("Mesh.MeshSizeFromCurvature", curvature)
    opt("Mesh.MeshSizeMax", size)
    opt("Mesh.MeshSizeMin", size * 0.18)
    opt("Mesh.Algorithm", 6)
    mesh.generate(2)
    tags, positions, _ = mesh.getNodes()
    index = np.zeros(int(max(tags)) + 1, dtype=int)
    index[tags] = np.arange(len(tags))
    types, _, cells = mesh.getElements(2)
    if list(types) != [2]:
        raise ValueError("Expected linear triangles")
    return {"xyz": positions.reshape(-1, 3), "faces": index[cells[0].reshape(-1, 3)]}


def shells(x, faces):
    """Split by connected component and identify the directed free edges."""
    import numpy as np
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    row = np.concatenate([faces[:, 0], faces[:, 1], faces[:, 2]])
    col = np.roll(row, -len(faces))
    adj = coo_matrix((np.ones(len(row), int), (row, col)), shape=(len(x), len(x))).tocsr()
    if adj.data.max() != 1:
        raise ValueError("Non-manifold surface mesh")
    _, component = connected_components(adj, directed=False)
    edges = (adj > adj.T).tocoo()
    for j, count in enumerate(np.bincount(component)):
        if count < 4:
            continue
        sel = component == j
        ids = np.flatnonzero(sel)
        cut = component[edges.row] == j
        boundary = np.column_stack((edges.row[cut], edges.col[cut]))
        local = np.searchsorted(ids, faces[component[faces[:, 0]] == j])
        yield x[sel], local, np.searchsorted(ids, boundary)


def close_part(x, faces, boundary, name):
    """Mirror the wing/body. Extend the mating rims inside it before union."""
    import manifold3d as mm
    import numpy as np

    rim = np.unique(boundary)
    if not len(rim):
        raise ValueError("Missing mating rim")
    if name == "wb":
        if abs(x[rim, 1]).max() > 1e-4:
            raise ValueError("Unexpected edges away from the symmetry plane")
        x[rim, 1] = 0
        other = np.arange(len(x)) + len(x)
        other[rim] = rim
        faces = np.vstack((faces, other[faces[:, ::-1]]))
        x = np.vstack((x, x * [1, -1, 1]))
    else:
        # The caps are internal. The exterior intersection is still approximate
        # and depends on sampling along the mating curves.
        extra = x[rim].copy()
        if name == "tail":
            extra[:, 1] -= 0.16
        elif name == "pylon":
            extra[:, 2] += 0.10
        else:
            raise ValueError("Unexpected component")
        i, j = boundary.T
        k, l = (len(x) + np.searchsorted(rim, boundary)).T
        cap = np.full(len(boundary), len(x) + len(extra))
        x = np.vstack((x, extra, extra.mean(0)))
        faces = np.vstack(
            (
                faces,
                np.column_stack((j, i, k)),
                np.column_stack((j, k, l)),
                np.column_stack((l, k, cap)),
            )
        )
    faces, _ = oriented(x, faces)
    solid = mm.Manifold(
        mm.Mesh64(
            vert_properties=np.ascontiguousarray(x, dtype=np.float64),
            tri_verts=np.ascontiguousarray(faces, dtype=np.uint64),
        )
    )
    if solid.status() != mm.Error.NoError or solid.is_empty():
        raise ValueError(f"Unable to close {name}")
    return solid


def assemble(x, faces, configuration):
    import numpy as np

    parts = {}
    for points, tri, rim in shells(x, faces):
        tag = "wb" if points[:, 1].min() < 0.1 else "tail" if points[:, 0].min() > 50 else "pylon"
        if tag in parts:
            raise ValueError("Expected exactly three connected components")
        parts[tag] = close_part(points, tri, rim, tag)
    if set(parts) != {"wb", "tail", "pylon"}:
        raise ValueError("The CAD assembly is incomplete")
    result = parts["wb"]
    if configuration != "wb":
        add = parts["pylon"] if configuration == "wbnp" else parts["tail"]
        if configuration == "wbnpt":
            add = add + parts["pylon"]
        result = result + add + add.mirror([0, 1, 0])
    expected = 2 if configuration in ("wbnp", "wbnpt") else 0
    if len(result.decompose()) != 1 or result.genus() != expected:
        raise ValueError("Check the nacelle openings and part connections")
    # Work at the precision of the eventual STL exchange format.
    mesh = result.to_mesh64()
    p = np.asarray(mesh.vert_properties)[:, :3].astype("<f4").astype(float)
    vertices, ix = np.unique(
        p[np.asarray(mesh.tri_verts)].reshape(-1, 3), axis=0, return_inverse=True
    )
    indices, _ = oriented(vertices, ix.reshape(-1, 3))
    return vertices, indices


def quality(t):
    """Triangle shape quality 4 sqrt(3) A / sum(edge^2) and unit normals."""
    import numpy as np

    e1, e2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
    normal = np.cross(e1, e2)
    area = np.linalg.norm(normal, axis=1)
    q = area * 3**0.5 / np.maximum(np.sum(e1 * e1 + e2 * e2 - e1 * e2, axis=1), 1e-26)
    return q, normal / np.maximum(area[:, None], 1e-26)


def improve(x, f, iters=12):
    """Local diagonal swaps and edge contractions near CAD seams.

    Reject changes that reverse normals, violate the edge link condition or
    move a retained surface by more than 6 mm along a tested face normal.
    This is a local geometric criterion, not a Hausdorff distance bound.
    """
    import numpy as np

    for iteration in range(iters):
        q, n = quality(x[f])
        bad = np.flatnonzero(q < 0.26)
        if not len(bad):
            break
        neighbors = [set() for _ in range(len(x))]
        for i, (a, b, c) in enumerate(f.tolist()):
            neighbors[a].add(i)
            neighbors[b].add(i)
            neighbors[c].add(i)
        locked = set()
        dropped = np.zeros(len(f), bool)
        flips = 0
        collapses = 0
        for i in bad[q[bad].argsort()]:
            if i in locked:
                continue
            tri = f[i]
            # flip a long internal diagonal if the four vertices nearly share a plane.
            length = np.linalg.norm(x[tri] - x[np.roll(tri, -1)], axis=1)
            a, b, c = tri[(np.argmax(length) + np.arange(3)) % 3]
            j = next(j for j in neighbors[a] & neighbors[b] if j != i)
            d = next(r for r in f[j] if r not in (a, b))
            if j not in locked and not neighbors[c] & neighbors[d] and n[i] @ n[j] > 0.97:
                new = np.array([[a, d, c], [c, d, b]])
                nq, nn = quality(x[new])
                if min(nq) > 1.03 * min(q[i], q[j]) and np.min(nn @ n[[i, j]].T) > 0.954:
                    f[i], f[j] = new
                    locked.update(neighbors[a] | neighbors[b] | neighbors[c] | neighbors[d])
                    flips += 1
                    continue
            if iteration < 2:
                continue
            a, b, _ = tri[(np.argmin(length) + np.arange(3)) % 3]
            if min(length) > 0.09:
                continue
            shared = neighbors[a] & neighbors[b]
            if len(shared) != 2:
                continue
            affected = neighbors[a] | neighbors[b]
            if affected & locked:
                continue
            top = set(f[list(neighbors[a])].ravel()) & set(f[list(neighbors[b])].ravel())
            if len(top) != 4:
                continue
            ids = np.array(sorted(affected - shared))
            best = -1
            # Favor well-shaped triangles and small rotations at retained faces.
            for removed, kept in ((a, b), (b, a)):
                new = f[ids].copy()
                new[new == removed] = kept
                nq, nn = quality(x[new])
                old_norm = np.sum(n[ids] * nn, axis=1)
                if old_norm.min() < 0.83:
                    continue
                moved = ids[np.any(f[ids] == removed, axis=1)]
                err = abs(n[moved] @ (x[removed] - x[kept])).max(initial=0)
                if err > 0.006:
                    continue
                if min(nq) + 1e-12 < min(q[ids].min(), q[i]):
                    continue
                score = min(nq) + 0.06 * old_norm.mean() - 0.04 * err / 0.006
                if score > best:
                    best = score
                    change = new
            if best > 0:
                f[ids] = change
                locked.update(affected)
                dropped[list(shared)] = True
                collapses += 1
        f = f[~dropped]
        if flips + collapses == 0 and iteration >= 2:
            break
    ids, j = np.unique(f.ravel(), return_inverse=True)
    return x[ids], j.reshape(-1, 3)


def symmetric(vertices, faces):
    """Reflect the starboard side exactly after the local operations."""
    import numpy as np

    y = vertices[faces, 1]
    if np.any((y.min(1) < 0) & (y.max(1) > 0)) or np.any((y == 0).all(1)):
        raise ValueError("The mesh does not respect the symmetry plane")
    right = faces[y.max(1) > 0]
    side = vertices[right]
    pair = np.vstack((side, side[:, ::-1] * [1, -1, 1]))
    coords, ix = np.unique(pair.reshape(-1, 3), axis=0, return_inverse=True)
    return coords, ix.reshape(-1, 3)


def build(archive, *, configuration="wbnpt", mesh="fine"):
    import numpy as np

    if configuration not in ("wb", "wbt", "wbnp", "wbnpt") or mesh not in PARAMETERS:
        raise ValueError("Check CRM configuration and mesh")
    with TemporaryDirectory() as folder:
        path = Path(folder) / "crm.stp"
        path.write_bytes(source(archive))
        raw = generate(triangulate, path, *PARAMETERS[mesh])
    x, f = assemble(raw.pop("xyz"), raw.pop("faces"), configuration)
    _, initial = oriented(x, f)
    x, f = improve(x, f)
    x, f = symmetric(x, f)
    f, v = oriented(x, f)
    ratio = abs(v - initial) / initial
    q, _ = quality(x[f])
    if ratio > 0.001 or np.min(q) <= 0:
        raise ValueError("Check shape and element quality after CAD union")
    stl = binary_stl(x[f])
    report = dict(
        raw,
        source=STEP,
        sourceSHA256=DIGEST,
        stlSHA256=sha256(stl).hexdigest(),
        unit="m",
        referenceAreaM2=REFERENCE_AREA,
        referenceXYZ=list(ORIGIN),
        configuration=configuration,
        mesh=mesh,
        targetM=PARAMETERS[mesh][0],
        curvature=PARAMETERS[mesh][1],
        facets=len(f),
        points=len(x),
        relativeVolumeChange=ratio,
        volumeM3=v,
        minQuality=float(np.min(q)),
        extentM=np.ptp(x, axis=0).tolist(),
    )
    return stl, report


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "source", type=Path, help="Official DPW6 STEP zip or extracted nominal STEP member"
    )
    p.add_argument("output", type=Path, help="New full-span STL in metres")
    p.add_argument("--mesh", choices=list(PARAMETERS), default="fine")
    p.add_argument("--configuration", choices=("wb", "wbt", "wbnp", "wbnpt"), default="wbnpt")
    p.add_argument("--report", type=Path, help="Write a mesh summary as JSON")
    args = p.parse_args(argv)
    if (
        args.output.suffix.lower() != ".stl"
        or args.output.exists()
        or (
            args.report and (args.report.exists() or args.report.resolve() == args.output.resolve())
        )
    ):
        p.error("Choose a new STL and a separate, new report filename")
    try:
        raw, info = build(args.source, configuration=args.configuration, mesh=args.mesh)
        args.output.write_bytes(raw)
        report = json.dumps(info, allow_nan=False, indent=2)
        if args.report:
            args.report.write_text(report + "\n", encoding="utf-8")
        print(report)
    except ImportError as error:
        p.error(f"Install the optional su2 dependencies. {error}")
    except (ValueError, KeyError, OSError, BadZipFile) as error:
        p.error(str(error))


if __name__ == "__main__":
    main()
