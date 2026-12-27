"""Recheck every full-span SU2 point and archive a matched-lift calculation."""

import argparse
import gzip
import importlib
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory

from .lift_web import CELLS, SRC, VOLUME, collect, lift, read, verify
from .package_prisms import LIB, archive


def prepare(run, grid, target, add):
    """Import only solver points matched to their own grid and incidence."""
    coupling = importlib.import_module(VOLUME + ".rans.coupling")
    result = read(run / "lift.json")
    key = result["level"].removeprefix("full-")
    if key not in CELLS or result["state"] != "met":
        raise ValueError("Expected a solved lift target on a supported full-span grid")
    if (target / key).exists():
        raise FileExistsError(target / key)
    target.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=target) as temp:
        out = Path(temp)
        for name in ("lift.json", "points.csv"):
            copyfile(run / name, out / name)
            add(name, out / name)
        for i, point in enumerate(result["points"]):
            tag = f"run-{i:02d}"
            case = run / tag
            a, _, cells = coupling.inspect_wall(grid, case, normal_stress=True)
            fields = lift.summarize(a, cells)
            if (
                any(point[k] != v for k, v in fields.items())
                or read(run / f"audit-{i:02d}.json") != a
                or (i and (case / "grid.json").read_bytes() != (out / "grid.json").read_bytes())
            ):
                raise ValueError("SU2 run differs from reported sample")
            if i == 0:
                copyfile(case / "grid.json", out / "grid.json")
            copyfile(run / f"audit-{i:02d}.json", out / f"{tag}-audit.json")
            copyfile(case / "wing.cfg", out / f"{tag}-wing.cfg")
            (out / f"{tag}-history.csv.gz").write_bytes(
                gzip.compress((case / "history.csv").read_bytes(), mtime=0)
            )
            add(f"audit-{i:02d}.json", out / f"{tag}-audit.json")
            add(f"{tag}/grid.json", case / "grid.json")
            for name in LIB.FILES:
                expected = (
                    result["meshSHA256"] if name == "fluid.su2" else a["sourceSHA256"].get(name)
                )
                add(f"{tag}/{name}", case / name, expected)
        verify(out, key)
        out.rename(target / key)
    _, comparison = collect(target)
    (target / "comparison.csv").write_bytes(comparison)
    return result["selected"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("grid", type=Path)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--target", type=Path, default=SRC)
    args = parser.parse_args()
    with archive(args.archive) as add:
        i = prepare(args.run, args.grid, args.target, add)
    print(f"Matched solution in run-{i:02d}")
