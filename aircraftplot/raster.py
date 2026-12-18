"""Orthographic PNG snapshots with a depth buffer for intersecting surfaces.

A small CPU renderer keeps PNG output deterministic without OpenGL. Matplotlib's
3-D interactive view uses painter's ordering, which can hide small windows and
trim behind long panels. Here the closest triangle wins at every sample.
"""

from math import cos, radians, sin

import numpy as np

from .mesh import COLORS
from .plot import VIEWS


def render(model, view="iso", width=1400):
    from PIL import Image

    height = round(width * 0.72)
    aa = 2
    elev, az = map(radians, VIEWS[view])
    eye = np.array([cos(elev) * cos(az), cos(elev) * sin(az), sin(elev)])
    right = np.array([-sin(az), cos(az), 0])
    basis = np.array([right, np.cross(right, eye), eye]).T
    projection = model.points() @ basis
    low, high = projection.min(axis=0), projection.max(axis=0)
    scale = (
        aa * 0.90 * min(width / max(high[0] - low[0], 1e-9), height / max(high[1] - low[1], 1e-9))
    )
    origin = (high + low) * 0.5
    pixels = np.zeros((height * aa, width * aa, 4), dtype=np.uint8)
    depth = np.full(pixels.shape[:2], -np.inf, dtype=np.float32)
    light = np.array([-0.42, -0.36, 0.83])
    half = light + eye
    half /= max(np.linalg.norm(half), 1e-9)
    for surface in model.surfaces:
        coords = (surface.vertices @ basis - origin) * scale + [width * aa / 2, height * aa / 2, 0]
        a, b, c = surface.vertices[surface.faces].transpose(1, 0, 2)
        faces = np.cross(b - a, c - a)
        normals = np.zeros_like(surface.vertices)
        for i in range(3):
            np.add.at(normals, surface.faces[:, i], faces)
        normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-14)
        normals[(normals @ eye) < 0] *= -1
        albedo = np.frombuffer(bytes.fromhex(COLORS[surface.material][1:]), dtype=np.uint8)
        lightness = 0.60 + 0.38 * np.maximum(0, normals @ light) + 0.085 * normals[:, 2]
        gloss = np.maximum(0, normals @ half) ** 32
        colors = np.clip(lightness[:, None] * albedo + gloss[:, None] * 33, 0, 255)
        triangles = coords[surface.faces]
        mins = np.floor(triangles[:, :, :2].min(axis=1)).astype(int)
        maxs = np.ceil(triangles[:, :, :2].max(axis=1)).astype(int)
        for triangle, indices, (left, top), (right_edge, bottom) in zip(
            triangles, surface.faces, mins, maxs, strict=True
        ):
            a, b, c = triangle
            dx, dy, dz = b - a
            ex, ey, ez = c - a
            det = dx * ey - dy * ex
            if abs(det) < 1e-9:
                continue
            ys = np.arange(top, bottom)[:, None] + 0.5 - a[1]
            xs = np.arange(left, right_edge) + 0.5 - a[0]
            u = (xs * ey - ys * ex) / det
            v = (ys * dx - xs * dy) / det
            z = a[2] + u * dz + v * ez
            depths = depth[top:bottom, left:right_edge]
            mask = (u >= -1e-10) & (v >= -1e-10) & (u + v <= 1.0000000001) & (z > depths)
            if mask.any():
                depths[mask] = z[mask]
                rgb = pixels[top:bottom, left:right_edge]
                ca, cb, cc = colors[indices]
                rgb[mask, :3] = ca + u[mask, None] * (cb - ca) + v[mask, None] * (cc - ca)
                rgb[mask, 3] = 255
    return Image.fromarray(pixels).resize((width, height), Image.Resampling.LANCZOS)
