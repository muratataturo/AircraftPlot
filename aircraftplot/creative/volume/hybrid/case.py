"""Stage SU2 with a generated configuration. Always run from a fresh directory."""

import json
import shutil
import subprocess
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from .. import euler, su2
from ..aeroelastic import Mesh, digest, volume_ratios
from ..rans.restart import snapshot
from ..rans.solution import status
from .job import digest as fingerprint
from .mesh import build

FILES = (
    "wing.cfg",
    "fluid.su2",
    "history.csv",
    "restart.dat",
    "surface.csv",
    "surface.vtu",
    "flow.vtu",
    "forces_breakdown.dat",
)
DEFAULT_STAGES = ((1600, 20, 5), (2400, 40, 6), (2400, 60, 6))


def moved(base, xyz):
    raw = bytearray(base.data)
    raw[64:96] = sha256(su2.binary_stl(xyz[base.faces])).digest()
    raw[96 : 96 + xyz.nbytes] = xyz.astype("<f8").tobytes()
    return euler.Grid.read(bytes(raw))


def reference(job):
    """Remove binary STL roundoff once, before solving any flow problem."""
    g = job.grid
    wall = np.unique(g.faces)
    x = g.xyz.copy()
    x[wall] = x[wall].astype("f")
    volume_ratios(g.xyz, x, g.cells)
    return moved(g, x)


@dataclass
class Case:
    job: object
    grid: euler.Grid
    mesh: object

    @classmethod
    def create(cls, job, grid=None):
        c = job.conditions
        base = reference(job)
        if grid is None:
            grid = base
        else:
            Mesh(base.xyz, base.cells, base.faces, base.far).compare(grid)
            if (
                base.area != grid.area
                or base.length != grid.length
                or not np.array_equal(base.origin, grid.origin)
            ):
                raise ValueError("The aerodynamic reference changed")
        return cls(job, grid, build(grid, first_m=c.firstM, layers=c.layers, growth=c.growth))

    @property
    def report(self):
        return {
            **self.job.metadata,
            **self.mesh.report,
            "currentGridSHA256": fingerprint(self.grid.data),
            "currentWallSHA256": fingerprint(self.grid.stl),
            "refAreaM2": self.grid.area,
            "momentCenterM": self.grid.origin.tolist(),
            "refLengthM": self.job.conditions.chord,
            "scales": self.job.conditions.scales,
        }

    def cfg(self, plan, restart):
        steps, cfl, linear = plan
        return self.job.conditions.cfg(
            self.grid, iterations=steps, restart=restart, cfl=cfl, linear_steps=linear
        )

    def prepare(self, dest, plan, *, source=None):
        cfg = self.cfg(plan, source is not None)
        dest.mkdir(parents=True, exist_ok=False)
        if source is None:
            self.mesh.write(dest / "fluid.su2")
        else:
            shutil.copyfile(source / "fluid.su2", dest / "fluid.su2")
            shutil.copyfile(source / "restart.dat", dest / "solution.dat")
        (dest / "wing.cfg").write_text(cfg, encoding="ascii", newline="\n")
        (dest / "current.eg3").write_bytes(self.grid.data)
        report = {**self.report, "meshSHA256": digest(dest / "fluid.su2")}
        su2.dump(dest / "grid.json", report)
        return report

    def verify_mesh(self, folder):
        """A saved report alone is not evidence that the grid belongs to this job."""
        if (folder / "current.eg3").read_bytes() != self.grid.data:
            raise ValueError("This flow was calculated on a different wall or grid")
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "fluid.su2"
            self.mesh.write(path)
            sha = digest(path)
        if not sha == digest(folder / "fluid.su2"):
            raise ValueError("Solver mesh does not match the regenerated layer geometry")
        report = json.loads((folder / "grid.json").read_bytes())
        if report != {**self.report, "meshSHA256": sha}:
            raise ValueError("The grid report does not match this job")
        return sha


def check_stage(case, path, plan, earlier, grid_sha):
    """Check every restart link and refuse incomplete histories."""
    if (path / "wing.cfg").read_bytes() != case.cfg(plan, bool(earlier)).encode("ascii"):
        raise ValueError("Changed solver configuration")
    if earlier and digest(path / "solution.dat") != earlier[-1]["sha256"]["restart.dat"]:
        raise ValueError("The restart differs from the preceding stage")
    result = status(path / "history.csv", full=True)
    if result["iterations"] > plan[0] or (
        result["iterations"] != plan[0] and result["logRho"] > -9
    ):
        raise ValueError("Incomplete solver stage. Use a completed stage for replay.")
    snapshot(path / "restart.dat", len(case.mesh.xyz))
    hashes = {k: digest(path / k) for k in FILES}
    if hashes["fluid.su2"] != grid_sha:
        raise ValueError("The fluid mesh changed")
    return {"plan": list(plan), "result": result, "sha256": hashes}


def settled(state):
    return state["settled"] and state["logRho"] <= -9


def run(case, dest, *, solver="SU2_CFD", threads=1, stages=DEFAULT_STAGES, allow_previous=None):
    """Advance in bounded batches. Keep logs even on error; never execute an input file."""
    if type(threads) is not int or not 1 <= threads <= 64 or not 1 <= len(stages) <= 12:
        raise ValueError("Check SU2 thread count or number of stages")
    exe = shutil.which(str(solver))
    if exe is None:
        raise ValueError("Install SU2_CFD 8.6 or pass its absolute path with --solver")
    exe = Path(exe).resolve(strict=True)
    dest = Path(dest)
    dest.mkdir(parents=True, exist_ok=False)
    prev = None
    chain = []
    if allow_previous is not None:
        prev, chain = replay(case, allow_previous, require_settled=False)
        if settled(chain[-1]["result"]):
            raise ValueError("Use --reuse to read an already converged case")
        for i, stage in enumerate(chain, 1):
            folder = dest / f"stage-{i:02d}"
            folder.mkdir()
            # Preserve real source files, not a symlink or an executable from an archive.
            for name in (
                *FILES,
                "grid.json",
                "current.eg3",
                "complete.json",
                *(("solution.dat",) if i > 1 else ()),
            ):
                shutil.copyfile(Path(allow_previous) / folder.name / name, folder / name)
        prev = dest / f"stage-{len(chain):02d}"
    if len(chain) + len(stages) > 12:
        raise ValueError("At most twelve stages in a chain")
    for plan in stages:
        path = dest / f"stage-{len(chain) + 1:02d}"
        report = case.prepare(path, plan, source=prev)
        print(
            f"{path} — {report['cells']:,} cells, {plan[0]} iterations, CFL {plan[1]}", flush=True
        )
        with (path / "run.log").open("wb") as log:
            result = subprocess.run(
                [str(exe), "-t", str(threads), "wing.cfg"],
                cwd=path,
                stdout=log,
                stderr=subprocess.STDOUT,
                stdin=subprocess.DEVNULL,
                check=False,
            )
        if result.returncode:
            raise ValueError(f"SU2 exited with code {result.returncode}. See {path / 'run.log'}")
        item = check_stage(case, path, plan, chain, report["meshSHA256"])
        su2.dump(path / "complete.json", item)
        chain.append(item)
        current = item["result"]
        print(
            f"  logRho {current['logRho']:.5g}, logNu {current['logNu']:.5g}, "
            f"CL {current['full']['CL']:.7g}, CD {current['full']['CD']:.7g}",
            flush=True,
        )
        if settled(current):
            return path, chain
        prev = path
    raise ValueError(f"RANS not settled. The finished stages are in {dest}")


def completed(dest, *, partial=False):
    """An interrupted tail never supplies a restart. Earlier stages are still audited."""
    stages = sorted(Path(dest).glob("stage-*"))
    if partial and stages and not (stages[-1] / "complete.json").is_file():
        stages.pop()
    for i, stage in enumerate(stages, 1):
        if stage.name != f"stage-{i:02d}" or not (stage / "complete.json").is_file():
            raise ValueError("Non-contiguous SU2 stages")
    return stages


def replay(case, dest, *, require_settled=True):
    chain = []
    stages = completed(dest, partial=not require_settled)
    if not 1 <= len(stages) <= 12:
        raise ValueError("Expected completed SU2 stages")
    grid_sha = case.verify_mesh(stages[-1])
    for path in stages:
        saved = json.loads((path / "complete.json").read_bytes())
        plan = saved["plan"]
        if (
            not isinstance(plan, list)
            or len(plan) != 3
            or any(type(x) not in (int, float) for x in plan)
        ):
            raise ValueError("Check the stage definition")
        actual = check_stage(case, path, plan, chain, grid_sha)
        if saved != actual:
            raise ValueError("A completed SU2 output changed")
        chain.append(actual)
    if require_settled and not settled(chain[-1]["result"]):
        raise ValueError("Density, turbulence or force history has not converged")
    return stages[-1], chain
