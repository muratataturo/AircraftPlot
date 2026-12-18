"""Modular conceptual engineering studies for one Creative Mode design.

The public entry points validate SI inputs before invoking the same kernels
as the web app. Use `run(design, study, ["thermal"])` to run a single chain.
"""

from .. import analyze, validate
from .analysis import engineering_analysis
from .mission import engineering_defaults
from .settings import BASE, CHOICES, FIELDS, INTEGER, MODULES

SCHEMA = "aero-study/1"
LEG_BOUNDS = {"minutes": (0.01, 14400), "powerKw": (0, 1000000), "ambientC": (-120, 150)}


def _number(value, low, high, key):
    if type(value) not in (int, float) or not low <= value <= high:
        raise ValueError(f"{key} must be a number in {low}..{high}")
    if key in INTEGER and not float(value).is_integer():
        raise ValueError(f"{key} must be an integer")


def study(settings=None, segments=None):
    """Create compact, validated overrides; no saved results are trusted."""
    settings = {} if settings is None else settings
    segments = [] if segments is None else segments
    if not isinstance(settings, dict):
        raise TypeError("settings must be an object")
    for key, x in settings.items():
        if key in FIELDS:
            _number(x, FIELDS[key][4], FIELDS[key][5], key)
        elif key not in CHOICES or not isinstance(x, str) or x not in CHOICES[key][3]:
            raise ValueError(f"Unknown engineering option {key}={x}")
    if not isinstance(segments, list) or len(segments) > 12:
        raise ValueError("Provide up to twelve duty segments")
    for seg in segments:
        if not isinstance(seg, dict) or set(seg) != set(LEG_BOUNDS):
            raise ValueError("Each segment requires minutes, powerKw and ambientC")
        for k, (lo, hi) in LEG_BOUNDS.items():
            _number(seg[k], lo, hi, k)
    return {"schema": SCHEMA, "settings": dict(settings), "segments": [dict(x) for x in segments]}


def validate_study(data):
    if data is None:
        return study()
    if (
        not isinstance(data, dict)
        or data.get("schema") != SCHEMA
        or set(data) != {"schema", "settings", "segments"}
        or not isinstance(data["settings"], dict)
        or not isinstance(data["segments"], list)
    ):
        raise ValueError("Expected a complete aero-study/1 object")
    return study(data["settings"], data["segments"])


def defaults(d):
    """Resolve explicit starting assumptions for the supplied geometry."""
    return engineering_defaults(validate(d), analyze(d), BASE)


def run(d, inputs=None, modules=None, *, fixed_kg=None):
    """Run a selected dependency chain, or the entire modular analysis."""
    selected = MODULES if modules is None else modules
    if isinstance(selected, str):
        selected = [selected]
    if (
        not isinstance(selected, (tuple, list))
        or not selected
        or any(k not in MODULES for k in selected)
    ):
        raise ValueError("Choose from " + ", ".join(MODULES))
    cfg = validate_study(inputs)
    o = analyze(validate(d))
    c = engineering_defaults(d, o, BASE) | cfg["settings"]
    if fixed_kg is not None:
        _number(fixed_kg, 0.02, 1600000, "fixed_kg")
        if "battery" not in selected:
            raise ValueError("Gross mass iteration needs the battery module")
        c.update(coupling="on", fixedKg=fixed_kg)
    result = engineering_analysis(d, o, c, cfg["segments"], selected)
    return {"settings": c, **result}
