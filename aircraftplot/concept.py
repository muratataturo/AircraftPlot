"""Adapt Creative Mode designs to the native AircraftPlot surface model."""

from .creative import design, validate
from .creative.loft import surfaces
from .mesh import Model


def concept(case="box", **edits):
    """Build from a catalog ID or the 'design' section of an aero-design/1 file."""
    values = design(case, **edits) if isinstance(case, str) else validate({**case, **edits})
    model = Model()
    for group, material, side, vertices, triangles in surfaces(values):
        model.add(group, material, vertices, triangles)
    return model
