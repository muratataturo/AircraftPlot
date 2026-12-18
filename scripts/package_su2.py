"""Bundle reproducible SU2 input decks and raw field data without CAD or executables.

python -m scripts.package_su2 archive.zip lifting-body-dir crm-dir crm85-dir crm35m-dir crm85m-dir
"""

import argparse
import csv
import json
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from .pack_flow import su2
from .volume_web import add

ROOT = Path(__file__).resolve().parents[1]
READ_ME = """# Five SU2 Euler cases · Creative Mode

`lifting-body` uses the synthetic reference. `crm`, `crm85`, `crm35m` and `crm85m` use the same
full-span mesh, derived from the NASA CRM DPW6 wing, body, nacelles, pylons
and horizontal tail. See `CRM.md` for the geometry credit and changes.
This is independent research. No NASA or SU2 endorsement is implied.
No CAD, solver executable or external software is included.

Check file integrity with `shasum -a 256 -c SHA256SUMS.txt`.
Each case contains the original `fluid.su2` and `wing.cfg`, output fields
`flow.vtu` and `surface.csv`, history, integrated force coefficients, and
the three matching FEM inputs. Run SU2_CFD 8.6.0 in a separate working
directory to preserve the reference results. Paths below start at the
extracted archive. First install the matching Python project with its
`su2` extra, then install SU2_CFD separately. Use `aircraftplot.creative`
for AircraftPlot.

```sh
mkdir rerun
cp crm85/fluid.su2 crm85/wing.cfg rerun/
(cd rerun && SU2_CFD wing.cfg)
python -m iaea.creative.volume.su2 collect rerun
python -m iaea.creative.volume.su2 fit rerun --size .014 --netgen
python -m iaea.creative.volume --read rerun/loads.json --stl rerun/loads.stl \\
  --tetra rerun/loads.tet --vtk replay --save replay.json
```

Use `--size .009` without `--netgen` for the lifting body. When collecting
its pressure, include `--mass-kg 1700`. To replay only the finite-strain
solve, point the last command at the three matching files in `crm85/` or
`crm/` or `lifting-body/`. Use `--set pressurePa=8688.61875` with the
M 0.85 field to compare at M 0.35 dynamic pressure. All quantities are
illustrative. The two cases ending in `m` use Roe with MUSCL, Green-Gauss
and Barth-Jespersen. The other cases use first-order Roe. All models
assume inviscid slip walls, a fixed support, filled
homogeneous material and one-way pressure transfer. See `VOLUME.md`.

5つの計算例のSU2用流体格子、入力条件、計算結果と四面体FEMの入力です。
NASA研究機の原典と変更点は CRM.md に記載しています。実機の性能・強度の
実証には使えません。認証、飛行、製造、安全判断には使用しないでください。
"""


def table(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return [[v.strip() for v in row] for row in csv.reader(stream, skipinitialspace=True)]


def verify_loads(case):
    """Reconstruct load samples independently of the prepared FEM mesh."""
    record = json.loads((case / "loads.json").read_bytes())
    with TemporaryDirectory() as tmp:
        folder = Path(tmp)
        for name in ("fluid.su2", "wing.cfg", "history.csv", "surface.csv"):
            (folder / name).write_bytes((case / name).read_bytes())
        result = su2.collect(folder, mass_kg=record["geometry"]["massKg"])
        check = json.loads((folder / "loads.json").read_bytes())
        if (
            record["pressure"] != check["pressure"]
            or record["geometry"] != check["geometry"]
            or (folder / "loads.stl").read_bytes() != (case / "loads.stl").read_bytes()
            or result != json.loads((case / "integrals.json").read_bytes())
        ):
            raise ValueError(f"Raw surface outputs differ from fitted loading at {case.name}")


def bundle(output, lifting, crm, crm85, crm35m, crm85m):
    source = ROOT / "examples/volume"
    files = {
        "README.md": READ_ME.encode(),
        "LICENSE": (ROOT / "LICENSE").read_bytes(),
        "VOLUME.md": (ROOT / "VOLUME.md").read_bytes(),
        "CRM.md": (source / "crm/README.md").read_bytes(),
    }
    for label, case, stem in (
        ("lifting-body", lifting, "flow"),
        ("crm", crm, "flow"),
        ("crm85", crm85, "flow85"),
        ("crm35m", crm35m, "flow35m"),
        ("crm85m", crm85m, "flow85m"),
    ):
        verify_loads(case)
        folder = source / ("su2" if label == "lifting-body" else "crm")
        grid = json.loads((folder / "mesh.json").read_bytes())
        info = json.loads((folder / (stem + ".fields.json")).read_bytes())
        for name in (
            "fluid.su2",
            "wing.cfg",
            "mesh.json",
            "solid.json",
            "history.csv",
            "surface.csv",
            "integrals.json",
            "flow.vtu",
            "loads.stl",
            "loads.tet",
            "loads.json",
        ):
            file = case / name
            raw = file.read_bytes()
            target = name
            if label != "lifting-body":
                if name == "loads.json":
                    target = label + ".json"
                if name in ("history.csv", "wing.cfg", "integrals.json"):
                    target = label + "-" + name
            if name in ("flow.vtu", "fluid.su2"):
                digest = info["source"] if name == "flow.vtu" else grid["meshSha256"]
                if sha256(raw).hexdigest() != digest:
                    raise ValueError(f"{label}/{name} checksum mismatch")
            elif name == "history.csv":
                if table(file) != table(folder / target):
                    raise ValueError(f"{label} history mismatch")
            elif name != "surface.csv" and raw != (folder / target).read_bytes():
                raise ValueError(f"{label}/{name} differs from published case")
            files[label + "/" + name] = raw
    files["SHA256SUMS.txt"] = "".join(
        f"{sha256(v).hexdigest()}  {k}\n" for k, v in files.items()
    ).encode()
    with ZipFile(output, "w") as z:
        for name, data in files.items():
            add(z, name, data)
    print(output, output.stat().st_size)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("output", "lifting", "crm", "crm85", "crm35m", "crm85m"):
        p.add_argument(name, type=Path)
    bundle(**vars(p.parse_args()))


if __name__ == "__main__":
    main()
