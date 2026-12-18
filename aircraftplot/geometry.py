"""Compose the original three aircraft configurations from parameterized surfaces."""

from .fuselage import fuselage
from .mesh import Model
from .parameters import Parameters, coordinates, defaults, load
from .propulsion import engines, rotors
from .wings import wings


def assemble(p: Parameters, shape: dict[str, float]) -> Model:
    model = Model()
    fuselage(model, p, shape["length"])
    if p.kind == "drone":
        rotors(model, p, shape)
    else:
        wings(model, p, shape)
        engines(model, p, shape)
    return model


def build(source="a320", **changes) -> Model:
    """Build from a preset name, CSV path or Parameters. Angles are in degrees."""
    p = source if isinstance(source, Parameters) else load(source)
    p.validate()
    settings = defaults(p)
    if unknown := changes.keys() - settings.keys():
        raise ValueError(f"Unknown parameter(s): {', '.join(sorted(unknown))}")
    settings.update(changes)
    for key, value in settings.items():
        if key in ("sweep", "dihedral"):
            lo, hi = -84, 84
        else:
            lo, hi = (0 if key == "stagger" else 0.0001), 1e6
        if not lo <= value <= hi:
            raise ValueError(f"Invalid {key} (range {lo} to {hi})")
    if p.kind != "drone" and settings["span"] <= 2 * p.wf:
        raise ValueError("Span must exceed the fuselage width")
    return assemble(p, coordinates(p, settings))
