"""Archive six checked Euler cases and one independent RANS run for local replay.

The public UGRID, CAD, executables and restart files are separate inputs.
The viscous output contains the half-domain SU2 simulation, not a second
simulation in the reflected domain. Archived paths are all relative.
"""

import argparse
import json
from hashlib import sha256
from importlib import import_module
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from .pack_flow import PACKAGE, ROOT
from .package_su2 import table, verify_loads
from .volume_web import EXTRA_FIELDS, add

SOURCE = ROOT / "examples/volume"
README = """# Transonic flow and whole-airframe deformation

This is independent work with public NASA CRM and ONERA fin geometry.
See the per-study notes for authors, source links, assumptions and limitations.
No CAD source, NASA UGRID input, SU2 executables or authoring-machine paths
are required to inspect the stored results. The fluid solution is external.
Opening a study runs a new structural calculation. This is a conceptual model.

Verify the archive from its extracted directory with `shasum -a 256 -c SHA256SUMS.txt`.
Use a clean copy for a new solver run. See `VOLUME.md` for the optional Python extras.

- `fin35` and `fin85` are WBNPTV, with the ONERA vertical tail.
- `fin85n` and `fin85p` use its −3° and +3° sideslip settings.
- `ref85n` and `ref85p` use the corresponding WBNPT cases without the fin.
- `rans` is the separate, wing–body-only DPW5 L1 viscous calculation.
  Its raw SU2 output is nondimensional. The downloadable website VTK uses SI.
  To repeat the transfer, download the grid from the source in `rans/audit.json`
  and run `prepare` to regenerate `fluid.su2`. Keep the supplied run settings.
  The `solution` directory holds the inputs for the structural calculation.

```sh
python -m iaea.creative.volume --read fin85p/loads.json --stl fin85p/loads.stl \\
  --tetra fin85p/loads.tet --vtk fin --save fin.json
cd rans/solution
python -m iaea.creative.volume --read loads.json --stl loads.stl --tetra loads.tet \\
  --set wallLoad=total --vtk viscous --save full.json
```

Replace `iaea` with `aircraftplot` for AircraftPlot.
For the two WBNPT zero-sideslip cases, use crm35m and crm85m of the
separate SU2 Euler archive referenced in the vertical study guide.
"""


def build(output, cases, grid, run, solution):
    """Do all provenance checks in temporary directories, keeping originals intact."""
    coupling = import_module(PACKAGE + ".creative.volume.rans.coupling")
    with TemporaryDirectory() as tmp:
        replay = Path(tmp) / "transfer"
        audit = coupling.collect(grid, run, solution, replay)
        expected = json.loads((SOURCE / "rans/audit.json").read_bytes())
        if (
            expected != audit
            or (replay / "loads.json").read_bytes() != (SOURCE / "rans/rans.json").read_bytes()
        ):
            raise ValueError("RANS loads differ from the published result")
    manifest = []
    with ZipFile(output, "x") as z:

        def include(name, data):
            if isinstance(data, Path):
                data = data.read_bytes()
            add(z, name, data)
            manifest.append(f"{sha256(data).hexdigest()}  {name}\n")

        include("README.md", README.encode())
        for name in ("LICENSE", "VOLUME.md"):
            include(name, ROOT / name)
        for folder in ("vertical", "lateral", "rans"):
            include(folder + ".md", SOURCE / folder / "README.md")
        for name in ("sideslip.csv", "slopes.csv", "reflected.csv", "geometry.json", "skin.csv"):
            include(name, SOURCE / "vertical" / name)
        for group in ("vertical", "lateral"):
            for key, stem in EXTRA_FIELDS[group].items():
                case = cases / key
                verify_loads(case)
                root = SOURCE / group
                mesh = SOURCE / ("crm" if group == "lateral" else group)
                field = json.loads((root / (stem + ".fields.json")).read_bytes())
                geometry = json.loads((mesh / "mesh.json").read_bytes())
                for name in (
                    "fluid.su2",
                    "flow.vtu",
                    "surface.csv",
                    "mesh.json",
                    "solid.json",
                    "integrals.json",
                    "wing.cfg",
                    "history.csv",
                    "loads.tet",
                    "loads.stl",
                    "loads.json",
                ):
                    f = case / name
                    if name == "history.csv":
                        same = table(f) == table(root / (key + "-history.csv"))
                    elif name == "surface.csv":
                        # verify_loads independently regenerated the full pressure vector from it.
                        same = True
                    elif name in ("fluid.su2", "flow.vtu"):
                        digest = geometry["meshSha256"] if name == "fluid.su2" else field["source"]
                        same = sha256(f.read_bytes()).hexdigest() == digest
                    else:
                        target = (
                            root / (key + "-" + name)
                            if name in ("wing.cfg", "integrals.json")
                            else (root / (key + ".json") if name == "loads.json" else mesh / name)
                        )
                        same = target.read_bytes() == f.read_bytes()
                    if not same:
                        raise ValueError(f"Wrong file in {key}/{name}")
                    include(key + "/" + name, f)
        include("rans/audit.json", SOURCE / "rans/audit.json")
        include("rans/grid.json", SOURCE / "rans/grid.json")
        for name in ("comparison.csv", "levels.csv", "solid.json"):
            include("rans/" + name, SOURCE / "rans" / name)
        for prefix in ("level-", "euler-"):
            for path in sorted((SOURCE / "rans").glob(prefix + "*")):
                include("rans/" + path.name, path)
        for name, checksum in audit["sourceSHA256"].items():
            f = run / name
            if sha256(f.read_bytes()).hexdigest() != checksum:
                raise ValueError("Mismatched archived SU2 input " + name)
            if name.startswith("stages/"):
                _, step, base = name.split("/")
                target = SOURCE / "rans" / ("stage-" + step + "-" + base)
            else:
                target = SOURCE / "rans" / name
            if name.endswith("history.csv") and table(f) != table(target):
                raise ValueError("Mismatched published history")
            if name.endswith("wing.cfg") and f.read_bytes() != target.read_bytes():
                raise ValueError("Mismatched published SU2 settings")
            include("rans/" + name, f)
        field = json.loads((SOURCE / "rans/flow.fields.json").read_bytes())
        if sha256((run / "flow.vtu").read_bytes()).hexdigest() != field["source"]:
            raise ValueError("Mismatched RANS flow field")
        include("rans/flow.vtu", run / "flow.vtu")
        for name in ("loads.stl", "loads.tet", "loads.json"):
            include("rans/solution/" + name, solution / name)
        add(z, "SHA256SUMS.txt", "".join(manifest).encode())


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("output", "cases", "grid", "run", "solution"):
        p.add_argument(name, type=Path)
    build(**vars(p.parse_args()))


if __name__ == "__main__":
    main()
