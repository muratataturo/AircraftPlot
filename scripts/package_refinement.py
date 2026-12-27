"""Bundle the fine and original FEM fields, sections, loads and verification data."""

from argparse import ArgumentParser
from pathlib import Path

from . import airframe_web as base
from .package_prisms import archive
from .package_quadratic import BLOCKS
from .refinement_web import CASES, OUT, check_case, table
from .verify_refinement import verify

NOTICE = """# Structural refinement • eight matched full-span cases

Each subfolder covers one surface, CFD load, set of supports and material.
Open airframe.vtm for the refined fields. Open original-tet4.vtk or
original-tet10.vtu separately for the corresponding original grid.
Use Warp By Vector on displacement_m. On tet4.vtk and tet10.vtu, color by
the magnitude of change_from_original_m. This is the refined displacement
minus the original field interpolated at the same material point, in m.

tet10.vtu and tet10-q14.vtu use four and fourteen volume points. The
mean_cauchy_MPa tensor is an average on the reference cell. The peak
von Mises value samples integration points. Linear tetrahedra have constant
stress. Section triangles in sections.vtu stay in the reference configuration.
See methods.md for conventions, limitations and reproduction instructions.

comparison.csv pairs all eight cases, two orders and two meshes.
sections.csv and original-sections.csv cover the same 218 material cuts,
each with a four-node and two ten-node solutions. A single refinement
cannot establish convergence. Large shear and bending discrepancies can
remain. These full-span homogeneous solids do not represent a flight
structure. Flow and geometry are frozen.

Extract the ZIP and run in the matching source distribution with scientific
dependencies installed.

    python -m scripts.verify_refinement PATH_TO_EXTRACTED_ARCHIVE
"""


def package(directory, out, root=OUT):
    fine = []
    original = []
    with archive(out, notice=NOTICE) as add:
        add("methods.md", OUT / "README.md")
        for name in CASES:
            print(f"Verifying {name}", flush=True)
            folder = directory / name
            verify(folder, name, root)
            d = check_case(root, name)
            fine.append(d)
            original.append(base.check_case(base.OUT, name))
            if (folder / "airframe.vtm").read_bytes() != BLOCKS.encode():
                raise ValueError("Changed multiblock references")
            for f in (
                "original-tet4.vtk",
                "original-tet10.vtu",
                "tet4.vtk",
                "tet10.vtu",
                "tet10-q14.vtu",
                "sections.vtu",
                "airframe.vtm",
            ):
                add(name + "/" + f, folder / f)
            add(name + "/case.json", root / (name + ".json"))
            add(
                name + "/original.json",
                base.OUT / (name + ".json"),
                d["transfer"]["parentSHA256"],
            )
        add("comparison.csv", table(fine))
        add("sections.csv", base.table(fine))
        add("original-sections.csv", base.table(original))
        add("quadratic.wasm", base.SOLVER, fine[0]["solver"])


def main():
    p = ArgumentParser(description=__doc__)
    p.add_argument("fields", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--data", type=Path, default=OUT)
    args = p.parse_args()
    package(args.fields, args.out, args.data)


if __name__ == "__main__":
    main()
