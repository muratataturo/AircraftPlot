"""Continue a completed steady case, preserving the preceding solver histories."""

import json
import struct
from hashlib import sha256
from pathlib import Path
from shutil import copyfile

from . import grid
from .solution import options, parse, status

PHYSICS = ("mach", "angle", "temperature", "reynolds", "full", "sideslip")
COLUMNS = b"x y z Density Momentum_x Momentum_y Momentum_z Energy Nu_Tilde".split()


def snapshot(path, nodes):
    """Check a compact, little-endian SU2 8.6 double precision SA restart."""
    with path.open("rb") as f:
        header = f.read(20)
        names = [f.read(33).split(b"\0", 1)[0] for _ in COLUMNS]
    if (
        header != struct.pack("<5i", 535532, 9, nodes, 8, 0)
        or names != COLUMNS
        or path.stat().st_size != 20 + len(COLUMNS) * (33 + nodes * 8)
    ):
        raise ValueError("Expected a complete SU2 8.6 SA restart on the same mesh")
    return sha256(path.read_bytes()).hexdigest()


def earlier(directory, cfg):
    """Return checked stage summaries plus all provenance paths for archiving."""
    index = directory / "stages.json"
    if not cfg["restart"] and not index.exists():
        return [], []
    if not cfg["restart"] or not index.is_file():
        raise ValueError("Missing or unexpected RANS restart provenance")
    chain = json.loads(index.read_bytes())
    if not isinstance(chain, list) or not 1 <= len(chain) <= 32:
        raise ValueError("Invalid restart chain")
    names = ["stages.json"]
    for n, stage in enumerate(chain, 1):
        folder = f"stages/{n:02d}/"
        params = parse(directory / (folder + "wing.cfg"))
        results = status(directory / (folder + "history.csv"))
        if (
            not isinstance(stage, dict)
            or params["restart"] != (n > 1)
            or params != stage.get("configuration")
            or any(params.get(key) != cfg.get(key) for key in PHYSICS)
            or cfg["level"] != stage.get("level")
            or results != stage.get("result")
            or not 64 == len(str(stage.get("restartSHA256")))
        ):
            raise ValueError("Inconsistent RANS restart provenance")
        for filename in ("history.csv", "wing.cfg"):
            name = folder + filename
            if sha256((directory / name).read_bytes()).hexdigest() != stage.get(filename):
                raise ValueError("A previous run was modified")
            names.append(name)
    return chain, names


def resume(source, destination, *, iterations, cfl=None, linear_steps=None):
    """Prepare a *new* directory. Never modify the source or restart in place."""
    source, destination = Path(source), Path(destination)
    cfg = options(source)
    previous, names = earlier(source, cfg)
    current = status(source / "history.csv")
    if (
        len(previous) >= 32
        or not (source / "flow.vtu").is_file()
        or (current["iterations"] != cfg["iterations"] and current["logRho"] > -9)
    ):
        raise ValueError("Resume from a finished run with its final volume output")
    level = cfg.pop("level")
    with (source / "fluid.su2").open("rb") as f:
        line = next(line for line in f if line.startswith(b"NPOIN="))
    digest = snapshot(source / "restart.dat", int(line.split()[1]))
    next_cfg = grid.configuration(
        **{
            **cfg,
            "restart": True,
            "iterations": iterations,
            "cfl": cfl if cfl is not None else cfg["cfl"],
            "linear_steps": linear_steps if linear_steps is not None else cfg["linear_steps"],
        }
    )
    destination.mkdir(exist_ok=False, parents=True)
    for filename in names[1:]:
        target = destination / filename
        target.parent.mkdir(exist_ok=True, parents=True)
        copyfile(source / filename, target)
    stage = {"level": level, "configuration": cfg, "result": current, "restartSHA256": digest}
    folder = destination / f"stages/{len(previous) + 1:02d}"
    folder.mkdir(parents=True)
    for filename in ("history.csv", "wing.cfg"):
        copyfile(source / filename, folder / filename)
        stage[filename] = sha256((folder / filename).read_bytes()).hexdigest()
    copyfile(source / "fluid.su2", destination / "fluid.su2")
    copyfile(source / "restart.dat", destination / "solution.dat")
    if (source / "grid.json").exists():
        copyfile(source / "grid.json", destination / "grid.json")
    (destination / "stages.json").write_text(
        json.dumps([*previous, stage], indent=2) + "\n", encoding="ascii"
    )
    (destination / "wing.cfg").write_text(next_cfg, encoding="ascii", newline="\n")
    return {"level": level, "previousStages": len(previous) + 1, "restartSHA256": digest}
