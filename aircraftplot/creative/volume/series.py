"""Stream accepted solid equilibria to a ParaView file series."""

import csv
import json
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

from . import simulate


def solve_series(body, params, directory, **options):
    """Write a new directory after complete convergence. Time is the load-step index."""
    directory = Path(directory)
    if directory.exists():
        raise ValueError("Choose a new output directory for the accepted load steps")
    directory.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=directory.parent, prefix=".solid-") as tmp:
        folder = Path(tmp) / "data"
        folder.mkdir()
        rows = []

        def save(frame):
            stats = frame.stats
            i = len(rows) + 1
            if i != stats["step"] or not stats["relative"] <= frame.inputs["tolerance"]:
                raise ValueError("Expected a continuous series of converged steps")
            name = f"solid-{i:03d}.vtk"
            vtk = frame.vtk("solid")
            (folder / name).write_bytes(vtk)
            rows.append(
                {"file": name, "sha256": sha256(vtk).hexdigest(), **frame.history["solid"][0]}
            )

        result = simulate(body, params, on_equilibrium=save, **options)
        cfg = result.inputs
        cycle = cfg["law"] in ("finiteJ2", "j2") and cfg["cycle"] == "unload"
        if not rows or len(rows) != cfg["steps"] * (2 if cycle else 1):
            raise ValueError("A structural solution with all load steps is required")
        files = [{"name": row["file"], "time": int(row["step"])} for row in rows]
        manifest = {"file-series-version": "1.0", "files": files}
        (folder / "solid.vtk.series").write_text(
            json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
        )
        (folder / "conditions.json").write_text(
            json.dumps(
                {
                    "index": "Quasi-static load step. No physical time or transient response.",
                    "settings": cfg,
                    "nodes": int(result.stats["nodes"]),
                    "cells": int(result.stats["solidCells"]),
                    "grid": "TET4"
                    if result.stats.get("skinFaces") and cfg["pressureGrid"] == "tet4"
                    else "HEX8",
                },
                allow_nan=False,
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )
        with (folder / "steps.csv").open("w", encoding="utf-8-sig", newline="") as f:
            writer = csv.DictWriter(f, list(rows[0]), lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
        if directory.exists():
            raise ValueError("Refusing to replace an existing output directory")
        folder.rename(directory)
    return result
