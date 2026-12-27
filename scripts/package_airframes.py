"""Build a named, reproducible bundle of the eleven structural comparisons."""

import argparse
from pathlib import Path

from .airframe_web import CASES, OUT, SOLVER, check_case, table
from .package_prisms import archive
from .package_quadratic import BLOCKS
from .verify_airframes import verify

NOTICE = """# Airframe sections • 11 full-span cases

Open one `airframe.vtm` at a time in ParaView. The four blocks use the same
reference geometry. Deform a solid with Warp By Vector / displacement_m.
Use the filter on the solid alone. Section triangles stay in reference space.

- tet4.vtk holds the original four-node solution with the full frozen load.
- tet10.vtu uses four volume points. tet10-q14.vtu uses fourteen.
  Midpoints are physical Lagrange nodes. The Cauchy tensor in each cell
  is the reference-volume weighted average in MPa. Mises is a sample maximum.
- sections.vtu stores each triangle's TET10 force_N and moment_Nm in global
  axes for the selected side, about that plane's tet10.originM. Normal
  Cauchy stresses (normal4_MPa and normal_MPa) are sample averages weighted
  by reference area. Axis 0, 1, 2 means x, y, z. Section IDs start at zero
  and follow the matching case.json rows. Parent IDs are zero-based.
- sections.csv contains all three solutions per plane. A blank fraction
  indicates a z station in metres. Surface clipping and discrete nodal
  balance are distinct tests. Large raw stress errors remain in some cases.

These are homogeneous clamped solids under prescribed aerodynamic forces.
The two cases marked coupledT4 use the final load from an earlier TET4
iteration. There is no TET10 feedback to CFD. These results do not describe
internal aircraft structure or establish safe operating limits.

To verify, extract this archive and run the following in either source tree
with the scientific dependencies installed.

    python -m scripts.verify_airframes PATH_TO_EXTRACTED_ARCHIVE

Sources and conditions are indexed by examples/volume/prisms/sa-*/study.json
and audit.json. Read the accompanying airframes/README.md for attribution,
definitions and reproduction instructions. The geometry used in CRM cases
derives from the NASA Common Research Model and the DPW geometry sources.
"""


def package(directory, out, root=OUT):
    data = []
    with archive(out, notice=NOTICE) as add:
        add("methods.md", root / "README.md")
        for name in CASES:
            print(f"Verifying {name}", flush=True)
            folder = directory / name
            verify(folder, name, root)
            d = check_case(root, name)
            data.append(d)
            if (folder / "airframe.vtm").read_bytes() != BLOCKS.encode():
                raise ValueError("Changed multiblock references")
            for file in ("tet4.vtk", "tet10.vtu", "tet10-q14.vtu", "sections.vtu", "airframe.vtm"):
                add(name + "/" + file, folder / file)
            add(name + "/case.json", root / (name + ".json"))
        add("sections.csv", table(data))
        add("quadratic.wasm", SOLVER, data[0]["solver"])


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("fields", type=Path)
    p.add_argument("out", type=Path)
    args = p.parse_args()
    package(args.fields, args.out)


if __name__ == "__main__":
    main()
