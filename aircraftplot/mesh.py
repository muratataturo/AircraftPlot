"""Small indexed surfaces in a right-handed coordinate system. X aft, Z up."""

from __future__ import annotations

import csv
from dataclasses import dataclass
from pathlib import Path

import numpy as np

# Semantic materials shared by all renderers.
COLORS = {
    "shell": "#edf3fc",
    "metal": "#a7b8ce",
    "wing": "#c4d0df",
    "dark": "#24344d",
    "rubber": "#101a2b",
    "glass": "#14273f",
    "accent": "#164de2",
    "stripe": "#67b9ff",
    "signal": "#ff7845",
    "rim": "#dce7f3",
}


@dataclass(frozen=True)
class Surface:
    group: str
    material: str
    vertices: np.ndarray
    faces: np.ndarray


class Model:
    def __init__(self):
        self.surfaces: list[Surface] = []

    def add(self, group, material, vertices, faces, flip=False):
        vertices = np.asarray(vertices, dtype=np.float64).reshape(-1, 3)
        faces = np.asarray(faces, dtype=np.int32).reshape(-1, 3)
        if not np.isfinite(vertices).all():
            raise ValueError(f"Non-finite coordinates in {group}")
        if flip:
            faces = faces[:, ::-1]
        self.surfaces.append(Surface(group, material, vertices, faces))

    def loft(self, group, material, rows, *, closed=True, flip=False):
        """Join adjacent rings or open polylines with consistent triangle winding."""
        points = np.asarray(rows)
        count, width, _ = points.shape
        start = np.arange((count - 1) * width).reshape(-1, width)
        following = np.roll(start, -1, axis=1)
        if not closed:
            start, following = start[:, :-1], following[:, :-1]
        a, b = start.ravel(), following.ravel()
        faces = np.column_stack((a, b, a + width, b, b + width, a + width))
        self.add(group, material, points, faces, flip)

    @property
    def groups(self):
        return tuple(dict.fromkeys(s.group for s in self.surfaces))

    def points(self, group=None):
        matches = [s.vertices for s in self.surfaces if group is None or s.group == group]
        if not matches:
            raise ValueError(f"Unknown component: {group}")
        return np.concatenate(matches)

    def select(self, *groups):
        if not groups or not set(groups).issubset(self.groups):
            raise ValueError(f"Choose one or more of: {', '.join(self.groups)}")
        out = Model()
        out.surfaces = [s for s in self.surfaces if s.group in groups]
        return out

    def save(self, path: str | Path, *, view="iso"):
        """Write grouped OBJ triangles, a point CSV, or a Matplotlib image."""
        path = Path(path)
        if path.suffix.lower() == ".csv":
            with path.open("w", encoding="utf-8", newline="") as file:
                writer = csv.writer(file)
                writer.writerow(["component", "material", "x_m", "y_m", "z_m"])
                for s in self.surfaces:
                    writer.writerows((s.group, s.material, *point) for point in s.vertices)
        elif path.suffix.lower() == ".obj":
            with path.open("w", encoding="ascii") as file:
                file.write("# AircraftPlot | m | X aft, Y span, Z up\n")
                start = 1
                for s in self.surfaces:
                    file.write(f"g {s.group}_{s.material}\n")
                    np.savetxt(file, s.vertices, fmt="v %.7f %.7f %.7f")
                    np.savetxt(file, s.faces + start, fmt="f %d %d %d")
                    start += len(s.vertices)
        elif path.suffix.lower() == ".png":
            from .raster import render

            render(self, view).save(path)
        elif path.suffix.lower() in (".svg", ".pdf"):
            from matplotlib import pyplot as plt

            from .plot import draw

            fig = draw(self, view)
            fig.savefig(path, dpi=180, transparent=True, bbox_inches="tight", pad_inches=0.05)
            plt.close(fig)
        else:
            raise ValueError("Use a .csv, .obj, .png, .svg, or .pdf filename")
