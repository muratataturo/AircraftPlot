"""Optional Matplotlib renderer. Imports stay lazy for headless mesh users."""

import numpy as np

from .mesh import COLORS

VIEWS = {"iso": (26, -129), "top": (90, -90), "side": (0, -90), "front": (0, 180)}


def draw(model, view="iso", bounds=None, *, points=False):
    from matplotlib import pyplot as plt
    from matplotlib.colors import to_rgb
    from mpl_toolkits.mplot3d.art3d import Poly3DCollection

    if view not in VIEWS:
        raise ValueError(f"Select a view from {', '.join(VIEWS)}")
    fig = plt.figure(figsize=(10, 7))
    ax = fig.add_subplot(projection="3d", proj_type="ortho")
    lo, hi = model.points().min(axis=0), model.points().max(axis=0)
    if bounds is not None:
        lo, hi = np.asarray(bounds).T
    extents = np.maximum(hi - lo, 1e-3)
    ax.set_box_aspect(extents, zoom=0.97 if view == "iso" else 1.00)
    ax.set(xlim=(lo[0], hi[0]), ylim=(lo[1], hi[1]), zlim=(lo[2], hi[2]))
    ax.view_init(*VIEWS[view])
    ax.set_axis_off()
    if points:
        for s in model.surfaces:
            ax.scatter(*s.vertices.T, s=0.6, color=COLORS[s.material])
    else:
        faces = []
        colors = []
        for s in model.surfaces:
            vertices = s.vertices[s.faces]
            normals = np.cross(vertices[:, 1] - vertices[:, 0], vertices[:, 2] - vertices[:, 0])
            normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-12)
            weight = np.clip(0.74 + 0.33 * (normals @ [-0.37, -0.48, 0.79]), 0.4, 1.03)
            faces.append(vertices)
            colors.append(np.minimum(weight[:, None] * to_rgb(COLORS[s.material]), 1))
        ax.add_collection3d(
            Poly3DCollection(
                np.concatenate(faces),
                facecolors=np.concatenate(colors),
                edgecolors=np.concatenate(colors),
                linewidths=0.15,
            )
        )
    return fig
