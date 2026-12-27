"""Three-dimensional airframe solids, low-speed flow and frozen external loads.

The optional aeroelastic module drives the outer static coupling iterations.

Use solve(design("bwb"), {"mode":"coupled"}) to run both fields. This module
loads its optional WebAssembly runtime only when a solve is requested.
"""

from array import array
from dataclasses import dataclass
from hashlib import sha256
from math import ceil, cos, isfinite, radians, sin

from .. import analyze, validate
from .engine import Kernel, SolverError, facets, little
from .settings import (
    BAND_COLUMNS,
    CHOICES,
    FEM_COLUMNS,
    FLOW_COLUMNS,
    HEAT_COLUMNS,
    INTERVAL,
    RELIEF_COLUMNS,
    SCHEMA,
    SPEED,
    settings,
    validate_volume,
)
from .surface import Surface, wall_motion

__all__ = [
    "SCHEMA",
    "NodalLoad",
    "Result",
    "SolverError",
    "Surface",
    "TemperatureFrame",
    "settings",
    "simulate",
    "solve",
    "validate_volume",
]


@dataclass(frozen=True)
class TemperatureFrame:
    """Nodal temperatures in original .tet order for one static response."""

    tetra_sha256: str
    seconds: float
    reference_c: float
    values: array


@dataclass(frozen=True)
class NodalLoad:
    """Forces in newtons as x, y, z triples in the original .tet order."""

    tetra_sha256: str
    values: array


@dataclass
class Result:
    """Lightweight data for comparisons, plus dense arrays only when requested."""

    inputs: dict
    stats: dict
    history: dict
    fields: dict[str, array]
    sections: list[dict]

    def summary(self):
        return {"stats": self.stats, "history": self.history, "sections": self.sections}

    def vtk(self, kind):
        from .export import vtk

        return vtk(self, kind)


def record(info, columns):
    return {k: info[k] for k in columns}


def settled(rows):
    if len(rows) < 4 or rows[-1]["flowTime"] < 1:
        return False
    for p, q in zip(rows[-4:-1], rows[-3:], strict=True):
        if q["flowResidual"] > 1e-4:
            return False
        for k in ("cd", "cl", "cy"):
            if abs(p[k] - q[k]) > 1e-3 * max(1, abs(q[k])):
                return False
    return True


def flow_parameters(d, s, info, surface=None):
    a, b = radians(s["angle"]), radians(s["sideslip"])
    direction = (cos(a) * cos(b), sin(b), sin(a) * cos(b))
    count = INTERVAL * ceil(s["lengths"] * s["resolution"] / (SPEED * INTERVAL))
    mean = max(1, round(count / 8))
    if surface is not None:
        area = surface.area_m2 or info["frontArea"]
    else:
        area = d["area"] if analyze(d)["wing"] else info["frontArea"]
    return (*direction, SPEED, s["reynolds"], area, count, mean)


def solid_parameters(d, s, surface=None):
    coupled = s["mode"] == "coupled"
    kind = 4 if s["mode"] == "heat" else 2 if coupled else int(s["load"] == "wing")
    if surface is not None and coupled and surface.pressure is not None:
        kind = 5
    if (
        surface is not None
        and surface.tetra
        and not surface.pressure
        and s["mode"] == "solid"
        and s["pressureGrid"] == "tet4"
    ):
        kind = 6
    mass = surface.mass_kg if surface is not None else d["mass"]
    if s["support"] == "inertia" and s["inertiaKg"]:
        mass = s["inertiaKg"]
    magnitude = s["pressurePa"] if coupled else 9.80665 * mass * s["gLoad"]
    return (
        s["youngGpa"] * 1e9,
        s["poisson"],
        s["mountPct"] / 100,
        s["clampPct"] / 100,
        magnitude,
        s["biasPct"] / 100,
        kind,
        int(s["law"] in ("neo", "finiteJ2")),
        s["steps"],
        s["tolerance"],
    )


def capture(m, info, solid, fluid):
    n, e, v = map(int, (info["nodes"], info["solidCells"], info["gridCells"]))
    spec = {"Mask": ("B", v), "Occupied": ("i", int(info["referenceCells"]) or e)}
    if solid:
        spec.update(
            Points=("d", 3 * n),
            Hex=("i", 8 * e),
            Held=("B", n),
            Disp=("d", 3 * n),
            Stress=("d", 6 * e),
            Mises=("d", e),
            J=("d", e),
            Load=("d", 3 * n),
            Reaction=("d", 3 * n),
        )
        if info["ptrNodalMass"]:
            spec.update(NodalMass=("d", n), Payload=("d", n), Inertia=("d", 3 * n))
        if info["ptrTetra"]:
            del spec["Hex"]
            if info["ptrNodeTemp"]:
                spec.update(NodeTemp=("d", n), HeatFlux=("d", 3 * e))
                if info["ptrFaceHeat"]:
                    spec.update(FaceHeat=("d", int(info["skinFaces"])))
            spec.update(
                Tets=("i", 4 * e), Boundary=("i", int(info["skinFaces"]) * 3), Volumes=("d", e)
            )
        if info["ptrSkinMises"]:
            nskin = int(info["skinFaces"])
            spec.update(
                SkinMises=("d", nskin),
                SkinStretch=("d", nskin),
                SkinArea=("d", nskin),
                SkinStress=("d", 6 * nskin),
            )
        if info["ptrPlastic"]:
            spec["Plastic"] = ("d", e)
    if info["ptrTemperature"]:
        spec.update(Temperature=("d", e))
        if info["ptrHeatSource"]:
            spec.update(HeatSource=("d", e), Cooling=("d", e))
    if fluid:
        spec.update(Flow=("f", 4 * v), FaceCp=("d", 6 * e), PressureLoad=("d", 6 * e))
    return {
        k: m.read(info["ptrTetra" if k == "Tets" else "ptr" + k], *values)
        for k, values in spec.items()
    }


def stress_diagnostics(values, volumes, elements, held):
    """Volume-weighted stress quantiles on the reference tetrahedral mesh."""
    ordered = sorted(range(len(values)), key=values.__getitem__)
    total = sum(volumes)
    result = {}
    running = 0.0
    for e in ordered:
        running += volumes[e]
        if running >= 0.99 * total and "misesP99MPa" not in result:
            result["misesP99MPa"] = values[e]
        if running >= 0.999 * total:
            result["misesP999MPa"] = values[e]
            break
    result["peakAtSupport"] = 1
    result["maxFreeMisesMPa"] = 0.0
    for e in reversed(ordered):
        if not any(held[elements[e * 4 + j]] for j in range(4)):
            result["maxFreeMisesMPa"] = values[e]
            result["peakAtSupport"] = int(values[e] < values[ordered[-1]])
            break
    return result


def simulate(
    d,
    values=None,
    *,
    engineering=None,
    budget=512,
    fields=True,
    progress=None,
    on_equilibrium=None,
    temperature_frame=None,
    nodal_load=None,
):
    """Run a study. Progress includes trial updates. on_equilibrium receives
    a separate solid Result for each accepted quasi-static load increment only.
    Its fields omit fluid/skin tractions and sections. Stream or discard large
    frames as needed. A later increment can still fail to converge.
    """
    surface = d if isinstance(d, Surface) else None
    if surface is None:
        validate(d)
    s = settings(values, engineering)
    if type(budget) is not int or not 16 <= budget <= 768:
        raise ValueError("Memory budget must be 16..768 MiB")
    m = Kernel(budget, binary="nodal" if nodal_load is not None else "kernel")
    heat = s["mode"] == "heat"
    solid = s["mode"] in ("solid", "coupled") or (heat and s["heatApply"] == "stress")
    external = surface.pressure if surface is not None and s["mode"] == "coupled" else None
    fluid = s["mode"] in ("flow", "coupled") and external is None
    if external:
        s["angle"] = external["angle"]
        s["sideslip"] = external["sideslip"]
    if surface is not None and (
        s["blades"] != "omit" or s["source"] not in ("all", "body") or s["load"] != "upper"
    ):
        raise ValueError(
            "Local STL is a single region. Use blades=omit, source=all and load=upper."
        )
    if (
        surface is not None
        and s["mode"] == "solid"
        and not surface.mass_kg
        and not (s["support"] == "inertia" and s["inertiaKg"])
    ):
        raise ValueError("Give the STL mass in kg to apply a distributed g-load")
    body = surface.triangles if surface is not None else facets(d, s["blades"] == "fixed")
    m.mesh(body, s["resolution"], s["margin"] if fluid else 0)
    m.call("reference", s["mountPct"] / 100)
    info = m.info()
    trace = {"flow": [], "heat": [], "solid": []}
    if progress:
        progress("mesh", info.copy())
    bare_solid = bool(
        surface is not None
        and surface.tetra
        and not surface.pressure
        and s["mode"] == "solid"
        and s["pressureGrid"] == "tet4"
    )
    if nodal_load is not None and (
        not bare_solid
        or not isinstance(nodal_load, NodalLoad)
        or nodal_load.tetra_sha256 != sha256(surface.tetra).hexdigest()
        or not isinstance(nodal_load.values, array)
        or nodal_load.values.typecode != "d"
        or len(nodal_load.values) != 3 * int.from_bytes(surface.tetra[40:44], "little")
        or not all(isfinite(v) and abs(v) <= 1e12 for v in nodal_load.values)
    ):
        raise ValueError("Supply a finite nodal load from the same TET4 grid")
    if (
        surface is not None
        and surface.tetra
        and not surface.pressure
        and (
            not bare_solid
            or (temperature_frame is None and nodal_load is None)
            or s["gLoad"] != 0
            or s["skinThicknessMm"]
        )
    ):
        raise ValueError(
            "For a bare TET4 solid use a temperature frame or nodal loads and zero g-load"
        )
    fitted = bare_solid or bool(external and s["pressureGrid"] == "tet4")
    if s["mode"] == "coupled" and s["pressureGrid"] == "tet4" and not (fitted and surface.tetra):
        raise ValueError("Supply a matching .tet file and pressure field to use TET4")
    combined = s["thermalLoad"] != "off"
    if temperature_frame is not None and (
        combined
        or not fitted
        or not isinstance(temperature_frame, TemperatureFrame)
        or temperature_frame.tetra_sha256 != sha256(surface.tetra).hexdigest()
        or not isfinite(temperature_frame.seconds)
        or temperature_frame.seconds < 0
        or len(temperature_frame.values) != int.from_bytes(surface.tetra[40:44], "little")
    ):
        raise ValueError("Use one temperature frame from the same TET4 grid without steady heating")
    if combined and not fitted:
        raise ValueError("Combined heating requires paired TET4 and external aerodynamic loads")
    if s["skinThicknessMm"] and not fitted:
        raise ValueError("A bonded skin requires an external load and fitted TET4 model")
    if solid and not fitted and info["components"] > 1:
        raise SolverError(-4, info)
    area = 0
    if heat:
        m.call(
            "conduction",
            s["heatKw"] * 1000,
            s["ambientC"],
            s["conductivity"],
            s["film"],
            CHOICES["source"].index(s["source"]),
            s["alphaMicro"] * 1e-6,
        )
        info = m.info()
        trace["heat"].append(record(info, HEAT_COLUMNS))
        if progress:
            progress("heat", info.copy())
    if fluid:
        params = flow_parameters(d, s, info, surface)
        area = params[5]
        m.call("flow_init", *params)
        more = True
        while more:
            more = m.call("flow_next", INTERVAL)
            info = m.info()
            trace["flow"].append(record(info, FLOW_COLUMNS))
            if progress:
                progress("flow", info.copy())
    motion = None
    if external:
        a, b = radians(s["angle"]), radians(s["sideslip"])
        area = surface.area_m2
        cp = external["cp"]
        m.call(
            "skin_pressure", m.doubles(cp), len(cp), area, cos(a) * cos(b), sin(b), sin(a) * cos(b)
        )
        if "motionM" in external:
            motion = wall_motion(surface.triangles, external["motionM"])
            # Viscous loads are already integrated on the moved wall.
            if "vectors" not in external:
                m.call("skin_motion", m.doubles(motion), len(motion))
        if "vectors" in external:
            z = external["vectors"]
            if "normalViscous" in external and s["wallLoad"] == "total":
                z = z.copy()
                for i, v in enumerate(external["normalViscous"]):
                    z[9 * (i // 3) + 4 + i % 3] += v
            m.call("skin_traction", m.doubles(z), len(z) // 9, int(s["wallLoad"] != "pressure"))
    if fitted:
        m.tetra_mesh(surface.tetra)
    if solid:
        if s["support"] == "inertia":
            m.call(
                "relief_set",
                s["inertiaKg"] or (surface.mass_kg if surface else d["mass"]),
                s["solidDensity"],
                s["payloadKg"],
                s["payloadXPct"] / 100,
                s["payloadYPct"] / 100,
                s["payloadZPct"] / 100,
                s["payloadRadiusPct"] / 100,
                int(s["payloadLayout"] == "pair"),
            )
        m.call("fem_init", *solid_parameters(d, s, surface))
        if nodal_load is not None:
            m.call("tet_forces", m.doubles(nodal_load.values), len(nodal_load.values) // 3)
        if temperature_frame is not None:
            m.call(
                "tet_snapshot",
                m.doubles(temperature_frame.values),
                len(temperature_frame.values),
                temperature_frame.reference_c,
                s["alphaMicro"] * 1e-6,
                s["conductivity"],
            )
        if combined:
            heat = True
            m.call(
                "tet_heat",
                s["heatKw"] * 1000,
                s["ambientC"],
                s["conductivity"],
                s["film"],
                s["alphaMicro"] * 1e-6,
                0 if s["thermalLoad"] == "uniform" else 1 + int(s["payloadLayout"] == "pair"),
                s["payloadXPct"] / 100,
                s["payloadYPct"] / 100,
                s["payloadZPct"] / 100,
                s["payloadRadiusPct"] / 100,
            )
            info = m.info()
            trace["heat"].append(record(info, HEAT_COLUMNS))
            if progress:
                progress("heat", info.copy())
        if s["skinThicknessMm"]:
            m.call(
                "membrane_init",
                0.001 * s["skinThicknessMm"],
                1e9 * s["skinYoungGpa"],
                s["skinPoisson"],
                s["skinDensity"],
            )
        if s["law"] in ("j2", "finiteJ2"):
            m.call(
                "plastic_init",
                s["yieldMpa"] * 1e6,
                s["hardeningGpa"] * 1e9,
                int(s["cycle"] == "unload"),
            )
        solid_keys = FEM_COLUMNS + RELIEF_COLUMNS if s["support"] == "inertia" else FEM_COLUMNS
        more = True
        while more:
            more = m.call("fem_next")
            info = m.info()
            trace["solid"].append(record(info, solid_keys))
            if progress:
                progress("solid", info.copy())
            if on_equilibrium is not None and info["relative"] <= s["tolerance"]:
                step_fields = capture(m, info, True, False)
                if fitted:
                    step_fields["Volumes"] = array(
                        "d", (w * info["h"] ** 3 for w in step_fields["Volumes"])
                    )
                state = {k: v for k, v in info.items() if not k.startswith("ptr")}
                state.update(solidState="converged", flowState="off", heatState="off")
                accepted = record(info, solid_keys)
                on_equilibrium(
                    Result(
                        s.copy(),
                        state,
                        {"solid": [accepted], "flow": [], "heat": []},
                        step_fields,
                        [],
                    )
                )
    m.call("sections", int(solid), int(fluid or bool(external)), int(heat))
    info = m.info()
    width = len(BAND_COLUMNS)
    band_data = m.read(info["ptrBands"], "d", width * int(info["ny"]))
    active = (
        [True, True]
        + [fluid or bool(external)] * 6
        + [solid] * 2
        + [solid and s["law"] in ("j2", "finiteJ2")]
        + [heat] * 3
    )
    bands = [
        {name: band_data[i + j] for j, name in enumerate(BAND_COLUMNS) if active[j]}
        for i in range(0, len(band_data), width)
        if band_data[i + 1] or (external and any(band_data[i + 2 : i + 5]))
    ]
    data = capture(m, info, solid, fluid) if fields else {}
    if fields and fitted:
        data["Volumes"] = array("d", (v * info["h"] ** 3 for v in data["Volumes"]))
    if fields and external:
        data["SurfaceCp"] = array("d", external["cp"])
        data["Triangles"] = surface.triangles
        if motion is not None:
            data["CFDMotion"] = motion
        if "vectors" in external:
            data["Tractions"] = array("d", external["vectors"])
            if "normalViscous" in external:
                data["NormalViscous"] = array("d", external["normalViscous"])
    stats = {k: v for k, v in info.items() if not k.startswith("ptr")}
    if fitted:
        count = int(info["solidCells"])
        args = (
            (data["Mises"], data["Volumes"], data["Tets"], data["Held"])
            if fields
            else (
                m.read(info["ptrMises"], "d", count),
                m.read(info["ptrVolumes"], "d", count),
                m.read(info["ptrTetra"], "i", 4 * count),
                m.read(info["ptrHeld"], "B", int(info["nodes"])),
            )
        )
        stats.update(stress_diagnostics(*args))
        if info["ptrSkinMises"]:
            face_count = int(info["skinFaces"])
            vm = data["SkinMises"] if fields else m.read(info["ptrSkinMises"], "d", face_count)
            face_area = data["SkinArea"] if fields else m.read(info["ptrSkinArea"], "d", face_count)
            cumulative = 0
            for i in sorted(range(face_count), key=vm.__getitem__):
                cumulative += face_area[i]
                if cumulative >= 0.99 * info["skinAreaM2"]:
                    stats["skinP99MPa"] = vm[i]
                    break
    stats["chordCells"] = (
        d["area"] / (d["span"] * info["h"] * (2 if d["layout"] in ("box", "bi") else 1))
        if surface is None and analyze(d)["wing"]
        else 0
    )
    stats.update(
        areaM2=area,
        heatState="converged" if heat else "off",
        flowState=("settled" if settled(trace["flow"]) else "snapshot") if fluid else "off",
        solidState="converged" if solid else "off",
    )
    if nodal_load is not None:
        stats.update(nodalLoadSHA256=sha256(little(nodal_load.values[:])).hexdigest())
    if temperature_frame is not None:
        stats.update(
            heatState="prescribed",
            thermalSeconds=temperature_frame.seconds,
            referenceC=temperature_frame.reference_c,
        )
    if external:
        stats.update(
            flowState="external",
            solverMach=external["mach"],
            solverIterations=external["iterations"],
            solverLogRho=external["logRho"],
            solverCells=external["cells"],
            solverDynamicPa=external["dynamicPa"],
        )
        if external["solver"] == "Euler 3D":
            stats.update(
                solverLocal=1,
                solverGap=external["pressureGap"],
                solverRelative=external["relative"],
            )
        if "vectors" in external:
            stats.update(solverRe=external["reynolds"], solverLogNu=external["logNu"])
    return Result(s, stats, trace, data, bands)


solve = simulate
