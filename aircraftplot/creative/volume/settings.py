"""Input contract shared with the browser. Units are explicit in the public names."""

from math import isfinite

SCHEMA = "aero-volume/1"
SPEED = 0.075
INTERVAL = 16
# Default, minimum, maximum, web maximum.
FIELDS = {
    "resolution": (32, 16, 160, 64),
    "margin": (0.375, 0.25, 1.5, 0.75),
    "angle": (5, -20, 20, 20),
    "sideslip": (0, -15, 15, 15),
    "reynolds": (100, 10, 250, 250),
    "lengths": (2.5, 0.25, 12, 8),
    "pressurePa": (500, 0.01, 100000, 100000),
    "gLoad": (2, -10, 10, 10),
    "biasPct": (0, -90, 90, 90),
    "mountPct": (42, 5, 95, 95),
    "clampPct": (12, 2, 45, 45),
    "inertiaKg": (0, 0, 1e7, 1e7),
    "solidDensity": (2700, 0.01, 30000, 30000),
    "payloadKg": (0, 0, 1e7, 1e7),
    "payloadXPct": (42, 0, 100, 100),
    "payloadYPct": (0, -100, 100, 100),
    "payloadZPct": (50, 0, 100, 100),
    "payloadRadiusPct": (12, 1, 100, 100),
    "youngGpa": (70, 0.001, 1000, 1000),
    "poisson": (0.3, 0, 0.48, 0.48),
    "skinThicknessMm": (0, 0, 50, 50),
    "skinYoungGpa": (70, 0.001, 1000, 1000),
    "skinPoisson": (0.3, 0, 0.48, 0.48),
    "skinDensity": (2700, 1, 30000, 30000),
    "yieldMpa": (280, 0.001, 5000, 5000),
    "hardeningGpa": (1, 0, 1000, 1000),
    "heatKw": (5, 0.001, 1000, 1000),
    "ambientC": (20, -100, 150, 150),
    "film": (25, 0.1, 5000, 5000),
    "conductivity": (150, 0.01, 2000, 2000),
    "alphaMicro": (23, -50, 200, 200),
    "steps": (3, 1, 32, 32),
    "tolerance": (1e-6, 1e-9, 1e-3, 1e-3),
}
CHOICES = {
    "mode": ("solid", "flow", "coupled", "heat"),
    "source": ("all", "body", "wing", "motor"),
    "heatApply": ("stress", "temperature"),
    "thermalLoad": ("off", "uniform", "station"),
    "law": ("neo", "linear", "j2", "finiteJ2"),
    "cycle": ("hold", "unload"),
    "load": ("upper", "wing"),
    "support": ("clamp", "inertia"),
    "payloadLayout": ("single", "pair"),
    "pressureGrid": ("hex8", "tet4"),
    "wallLoad": ("total", "pressure", "shear"),
    "blades": ("omit", "fixed"),
}
DEFAULTS = {k: v[0] for k, v in (FIELDS | CHOICES).items()}
INTEGER = ("steps", "resolution")
FLOW_COLUMNS = [
    "stepFlow",
    "flowTime",
    "flowResidual",
    "cd",
    "cl",
    "cy",
    "cpDrag",
    "cpLift",
    "cpSide",
    "cmX",
    "cmY",
    "cmZ",
    "cpMx",
    "cpMy",
    "cpMz",
    "maxSpeedRatio",
    "maxMach",
    "minDensity",
    "maxDensity",
    "meanDensity",
    "maxDensityChange",
    "cpMin",
    "cpMax",
]
BAND_COLUMNS = [
    "yM",
    "solidCells",
    "dCD",
    "dCL",
    "dCY",
    "pressureDCD",
    "pressureDCL",
    "pressureDCY",
    "maxMisesMPa",
    "maxDispMm",
    "maxPlasticPct",
    "maxC",
    "inputW",
    "rejectedW",
]
HEAT_COLUMNS = [
    "heatedCells",
    "minC",
    "maxC",
    "meanC",
    "inputW",
    "rejectedW",
    "heatBalance",
    "conductionIterations",
    "heatResidual",
]
FEM_COLUMNS = [
    "step",
    "loadFactor",
    "iteration",
    "newton",
    "relative",
    "minJ",
    "maxJ",
    "lineScale",
    "maxDispMm",
    "maxMisesMPa",
    "strainEnergyJ",
    "rx",
    "ry",
    "rz",
    "balanceNm",
    "maxPlasticPct",
    "plasticVolumePct",
    "dissipatedJ",
    "gradient",
    "skinMisesMPa",
    "skinEnergyJ",
    "minSkinStretch",
]
RELIEF_COLUMNS = [
    "inertialMassKg",
    "cgX",
    "cgY",
    "cgZ",
    "accelX",
    "accelY",
    "accelZ",
    "alphaX",
    "alphaY",
    "alphaZ",
    "balanceN",
    "frameShiftM",
    "frameTwistRad",
]


def settings(values=None, engineering=None):
    data = DEFAULTS.copy()
    if engineering is not None:
        for k in ("gLoad", "youngGpa", "yieldMpa", "hardeningGpa", "alphaMicro"):
            if k in engineering.get("settings", {}):
                data[k] = engineering["settings"][k]
    if values is not None:
        if not isinstance(values, dict) or not set(values) <= set(DEFAULTS):
            raise ValueError("Unknown full-airframe setting")
        data.update(values)
    for k, (_, lo, hi, _) in FIELDS.items():
        x = data[k]
        if type(x) not in (int, float) or not lo <= x <= hi or not isfinite(x):
            raise ValueError(f"{k} must be a number in {lo}..{hi}")
        if k in INTEGER:
            if int(x) != x:
                raise ValueError(f"{k} must be integral")
            data[k] = int(x)
    for k, options in CHOICES.items():
        if data[k] not in options:
            raise ValueError(f"Unknown {k} option")
    return data


# Mechanical choices passed through to the reference solid at every
# partitioned Euler/TET4 update. Pressure, material law and grid stay fixed.
ELASTIC_OPTIONS = (
    "mountPct",
    "clampPct",
    "poisson",
    "steps",
    "tolerance",
    "skinThicknessMm",
    "skinYoungGpa",
    "skinPoisson",
    "skinDensity",
    "support",
    "inertiaKg",
    "solidDensity",
    "payloadKg",
    "payloadLayout",
    "payloadXPct",
    "payloadYPct",
    "payloadZPct",
    "payloadRadiusPct",
)
THERMAL_OPTIONS = (
    "thermalLoad",
    "heatKw",
    "ambientC",
    "film",
    "conductivity",
    "alphaMicro",
)


def elastic_options(changes):
    if changes is None:
        return {}
    if not isinstance(changes, dict) or not set(changes).issubset(ELASTIC_OPTIONS):
        raise ValueError("Unknown coupled solid input")
    values = settings(changes)
    if (
        values["support"] == "inertia"
        and values["inertiaKg"] > 0
        and values["inertiaKg"] <= values["payloadKg"]
    ):
        raise ValueError("Payload must be smaller than the specified gross mass")
    return {key: values[key] for key in ELASTIC_OPTIONS if key in changes}


def validate_volume(value):
    if (
        not isinstance(value, dict)
        or set(value) != {"schema", "settings"}
        or value["schema"] != SCHEMA
        or not isinstance(value["settings"], dict)
    ):
        raise ValueError("Expected aero-volume/1 inputs")
    settings(value["settings"])
    return {"schema": SCHEMA, "settings": dict(value["settings"])}
