"""Add ONERA's publicly released vertical tail to the nominal NASA CRM.

The published inputs are the NASA DPW6 WBNPT Step archive and the separate
ONERA LRM-CAD-Files.zip. We use only its ten fin surfaces. References and
derived geometry notes are in examples/volume/vertical/README.md.
"""

import argparse
import json
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import BadZipFile, ZipFile

from . import crm, su2

GEOMETRY_URL = "https://commonresearchmodel.larc.nasa.gov/geometry/vertical-tail-geometry/"
FILE = "VTP_Shape_LRM.igs"
DIGEST = "40b8f94eb55a13f09da6bf8a115e6e2dc5275460cb9676ba03f9ddd6dc1cd9b4"


def source(path):
    path = Path(path)
    if path.suffix.lower() == ".zip":
        with ZipFile(path) as z:
            member = z.getinfo(FILE)
            if member.file_size != 4709664:
                raise ValueError("Unexpected ONERA IGES member size")
            raw = z.read(member)
    else:
        if path.stat().st_size != 4709664:
            raise ValueError("Expected the ONERA vertical tail")
        raw = path.read_bytes()
    if sha256(raw).hexdigest() != DIGEST:
        raise ValueError("Use the unmodified ONERA VTP_Shape_LRM.igs from NASA")
    return raw


def triangulate(gmsh, filename):
    import numpy as np

    m = gmsh.model
    opt = gmsh.option.setNumber
    opt("General.Verbosity", 1)
    # OCCT can retain the previous STEP target across gmsh.finalize().
    # Set the unit on each IGES import before applying the healing tolerance.
    gmsh.option.setString("Geometry.OCCTargetUnit", "MM")
    occ = m.occ
    occ.importShapes(str(filename))
    occ.synchronize()
    surfaces = m.getEntities(2)
    # IGES also contains aft fuselage and tailplanes for context. Never
    # import a second fuselage, or replace the existing tailplane geometry.
    if list(surfaces) != [(2, i) for i in range(1, 24)]:
        raise ValueError("Unexpected ONERA patches")
    occ.remove(surfaces[10:], recursive=True)
    occ.synchronize()
    # The IGES and CAD kernel work in mm.
    occ.healShapes(
        tolerance=0.01,
        fixDegenerated=True,
        fixSmallEdges=True,
        fixSmallFaces=True,
        sewFaces=True,
        makeSolids=False,
    )
    occ.synchronize()
    if (
        len(m.getEntities(2)) != 10
        or len(m.getBoundary(m.getEntities(2), combined=True, oriented=False)) != 2
    ):
        raise ValueError("Expected the two free root curves of the vertical tail")
    opt("General.NumThreads", 1)
    opt("General.Verbosity", 2)
    opt("Mesh.MeshSizeExtendFromBoundary", 0)
    opt("Mesh.MeshSizeFromPoints", 0)
    opt("Mesh.MeshSizeFromCurvature", 16)
    opt("Mesh.MeshSizeMax", 380)
    opt("Mesh.MeshSizeMin", 60)
    opt("Mesh.Algorithm", 6)
    m.mesh.generate(2)
    tags, positions, _ = m.mesh.getNodes()
    index = np.zeros(int(max(tags)) + 1, dtype=int)
    index[tags] = np.arange(len(tags))
    types, _, cells = m.mesh.getElements(2)
    if list(types) != [2]:
        raise ValueError("Expected linear tail triangles")
    return {"xyz": positions.reshape(-1, 3) * 0.001, "faces": index[cells[0].reshape(-1, 3)]}


def _solid(x, faces):
    import manifold3d as mm
    import numpy as np

    faces, _ = su2.oriented(x, faces)
    result = mm.Manifold(
        mm.Mesh64(
            vert_properties=np.ascontiguousarray(x, dtype=np.float64),
            tri_verts=np.ascontiguousarray(faces, dtype=np.uint64),
        )
    )
    if result.status() != mm.Error.NoError or result.is_empty():
        raise ValueError("Invalid volume")
    return result


def join(base, points, triangles):
    import numpy as np

    ((x, f, rim),) = crm.shells(points, triangles)
    end = np.unique(rim)
    if not len(end) or np.ptp(x[end, 2]) > 1e-5 or abs(x[end[0], 2] - 7.858433) > 1e-5:
        raise ValueError("Check the position of the vertical tail root")
    # Extend downwards by 0.20 m. After union the cap must be entirely internal.
    extra = x[end].copy()
    extra[:, 2] -= 0.2
    root = len(x) + np.searchsorted(end, rim)
    i, j = rim.T
    k, l = root.T
    x = np.vstack((x, extra))
    f = np.vstack((f, np.column_stack((j, i, k)), np.column_stack((j, k, l))))
    end = np.unique(root)
    i, j = root.T
    cap = np.full(len(i), len(x))
    xc = x[end].mean(0)
    x = np.vstack([x, xc])
    f = np.vstack([f, np.column_stack([j, i, cap])])
    fin = _solid(x, f)
    tri = np.asarray(su2.Surface.load(base).triangles).reshape(-1, 10)[:, :9].reshape(-1, 3)
    pts, ix = np.unique(tri, axis=0, return_inverse=True)
    air = _solid(pts, ix.reshape(-1, 3))
    added = fin - air
    both = fin + air
    if (
        added.is_empty()
        or len(added.decompose()) != 1
        or both.genus() != 2
        or len(both.decompose()) != 1
        or np.any(abs(added.to_mesh64().vert_properties[:, 2] - xc[2]) < 1e-5)
    ):
        raise ValueError("Check the root closure, connected body and both nacelle openings")
    s = both.to_mesh64()
    p = s.vert_properties[:, :3].astype("<f4").astype(float)
    x, ix = np.unique(p[s.tri_verts].reshape(-1, 3), axis=0, return_inverse=True)
    f, initial = su2.oriented(x, ix.reshape(-1, 3))
    x, f = crm.improve(x, f)
    f, v = su2.oriented(x, f)
    quality = crm.quality(x[f])[0].min()
    change = abs(v - initial) / initial
    if change > 0.001 or quality <= 0:
        raise ValueError("Poor tail junction")
    return su2.binary_stl(x[f]), {
        "facets": len(f),
        "points": len(x),
        "relativeVolumeChange": change,
        "volumeM3": v,
        "addedVolumeM3": added.volume(),
        "minQuality": float(quality),
        "extentM": np.ptp(x, axis=0).tolist(),
    }


def build(wing_body, archive):
    with TemporaryDirectory() as folder:
        filename = Path(folder) / FILE
        filename.write_bytes(source(archive))
        raw = su2.generate(triangulate, filename)
    base, base_report = crm.build(wing_body, mesh="fine", configuration="wbnpt")
    data, shape = join(base, raw.pop("xyz"), raw.pop("faces"))
    return data, dict(
        raw,
        **shape,
        source=FILE,
        sourceSHA256=DIGEST,
        geometry=GEOMETRY_URL,
        designer="ONERA",
        base=base_report,
        stlSHA256=sha256(data).hexdigest(),
        configuration="wbnptv",
        unit="m",
        referenceAreaM2=crm.REFERENCE_AREA,
        referenceXYZ=list(crm.ORIGIN),
        rootExtensionM=0.20,
    )


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", type=Path, help="Official NASA DPW6 STEP archive")
    p.add_argument("fin", type=Path, help="ONERA LRM-CAD-Files.zip or its IGES member")
    p.add_argument("output", type=Path, help="New binary STL in metres")
    p.add_argument("--report", type=Path)
    a = p.parse_args(argv)
    if (
        a.output.suffix.lower() != ".stl"
        or a.output.exists()
        or (a.report and (a.report.exists() or a.report.resolve() == a.output.resolve()))
    ):
        p.error("Choose new paths for the STL and report")
    try:
        raw, report = build(a.step, a.fin)
        a.output.write_bytes(raw)
        out = json.dumps(report, allow_nan=False, indent=2)
        if a.report:
            a.report.write_text(out + "\n", encoding="utf-8")
        print(out)
    except (ImportError, OSError, KeyError, ValueError, BadZipFile) as exc:
        p.error(str(exc))


if __name__ == "__main__":
    main()
