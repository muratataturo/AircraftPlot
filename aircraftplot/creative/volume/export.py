"""Export dense fields in legacy binary VTK and human-readable traces as CSV."""

import csv
import io
import sys
from array import array

from .settings import FEM_COLUMNS, FLOW_COLUMNS, HEAT_COLUMNS, RELIEF_COLUMNS


def histories(result):
    text = io.StringIO(newline="")
    extra = RELIEF_COLUMNS if result.inputs.get("support") == "inertia" else []
    w = csv.DictWriter(
        text, fieldnames=["solver", *FLOW_COLUMNS, *HEAT_COLUMNS, *FEM_COLUMNS, *extra]
    )
    w.writeheader()
    for key, steps in result.history.items():
        for row in steps:
            w.writerow({"solver": key, **row})
    return text.getvalue()


def span_csv(result):
    text = io.StringIO(newline="")
    writer = csv.DictWriter(text, fieldnames=list(result.sections[0]))
    writer.writeheader()
    writer.writerows(result.sections)
    return text.getvalue()


def skin(result):
    """Outward oriented quad faces in the undeformed CFD grid, shared corner IDs."""
    a, f = result.stats, result.fields
    nx, ny = int(a["nx"]), int(a["ny"])
    stride = (-1, 1, -nx, nx, -nx * ny, nx * ny)
    offsets = (0, 1, 1 + nx, nx, nx * ny, nx * ny + 1, nx * ny + nx + 1, nx * ny + nx)
    faces = ((0, 4, 7, 3), (1, 2, 6, 5), (0, 1, 5, 4), (3, 7, 6, 2), (0, 3, 2, 1), (4, 5, 6, 7))
    node_ids = {}
    points = array("d")
    cells = array("i")
    index = []
    for e, q in enumerate(f["Occupied"]):
        for side, step in enumerate(stride):
            if f["Mask"][q + step]:
                continue
            cells.append(4)
            for j in faces[side]:
                key = q + offsets[j]
                if key not in node_ids:
                    node_ids[key] = len(node_ids)
                    xyz = key % nx, (key // nx) % ny, key // (nx * ny)
                    points.extend(
                        a[k] + v * a["h"] for k, v in zip(("x0", "y0", "z0"), xyz, strict=True)
                    )
                cells.append(node_ids[key])
            index.append(e * 6 + side)
    return points, cells, index


def vtk(result, kind):
    """Return bytes. Cell order is VTK_HEXAHEDRON; the fluid grid is x-fastest."""
    info, f = result.stats, result.fields
    thermal_name = (
        "temperature_C" if "NodeTemp" in f and "HeatSource" not in f else "steady_temperature_C"
    )
    if kind == "heat" and "NodeTemp" in f:
        # Preserve the fitted grid and its nodal temperatures.
        kind = "solid"
    if {
        "solid": "Tets" if "Tets" in f else "Hex",
        "flow": "Flow",
        "heat": "Temperature",
        "skin": "SurfaceCp" if "SurfaceCp" in f else "PressureLoad",
    }.get(kind) not in f:
        raise ValueError(f"No {kind} field available")
    out = io.BytesIO()

    def line(value):
        out.write(value.encode("ascii") + b"\n")

    def data(items, t="d"):
        a = array(t, items)
        if sys.byteorder == "little":
            a.byteswap()
        out.write(a.tobytes() + b"\n")

    def scalar(name, items, t="d"):
        dtype = {"d": "double", "B": "unsigned_char", "f": "float"}[t]
        line(f"SCALARS {name} {dtype} 1\nLOOKUP_TABLE default")
        data(items, t)

    line("# vtk DataFile Version 3.0\nCreative Mode - full airframe - concept only\nBINARY")
    if kind == "skin" and "SurfaceCp" in f:
        cp = f["SurfaceCp"]
        n = len(cp)
        e = n // 3
        line(f"DATASET UNSTRUCTURED_GRID\nPOINTS {n} double")
        data(x for i, x in enumerate(f["Triangles"]) if i % 10 < 9)
        line(f"CELLS {e} {4 * e}")
        data((j for i in range(0, n, 3) for j in (3, i, i + 1, i + 2)), "i")
        line(f"CELL_TYPES {e}")
        data(array("i", [5]) * e, "i")
        line(f"POINT_DATA {n}")
        scalar("interpolated_Cp" if "Tractions" in f else "external_Cp", cp)
        scalar("gauge_pressure_Pa", (result.inputs["pressurePa"] * x for x in cp))
        if "CFDMotion" in f:
            line("VECTORS CFD_wall_displacement_m double")
            data(f["CFDMotion"])
        if "Tractions" in f:
            # Repeated triangle vertices receive scalars but only the first
            # occurrence receives a force. Summing the VTK loads is conservative.
            src, rows = f["Triangles"], f["Tractions"]
            slots = {}
            owner = []
            for i in range(n):
                k = i // 3 * 10 + i % 3 * 3
                owner.append(slots.setdefault(tuple(src[k : k + 3]), len(slots) * 9))
            scalar("interpolated_Cf_magnitude", (rows[k + 7] for k in owner))
            scalar("interpolated_y_plus", (rows[k + 8] for k in owner))
            q = result.inputs["pressurePa"]
            for label, offset in (("pressure", 1), ("skin_friction", 4)):
                line(f"VECTORS reference_{label}_N double")
                data(
                    q * rows[k + j + offset] if i == rows[k] else 0
                    for i, k in enumerate(owner)
                    for j in range(3)
                )
            normal = f.get("NormalViscous")
            if normal is not None:
                line("VECTORS reference_normal_viscous_N double")
                data(
                    q * normal[k // 3 + j] if i == rows[k] else 0
                    for i, k in enumerate(owner)
                    for j in range(3)
                )
            line("VECTORS applied_N double")
            shear = result.inputs["wallLoad"] != "pressure"
            total = normal is not None and result.inputs["wallLoad"] == "total"
            data(
                q
                * (
                    rows[k + 1 + j]
                    + (rows[k + 4 + j] if shear else 0)
                    + (normal[k // 3 + j] if total else 0)
                )
                if i == rows[k]
                else 0
                for i, k in enumerate(owner)
                for j in range(3)
            )
        if "NodeTemp" in f:
            scalar(thermal_name, (f["NodeTemp"][i] for i in f["Boundary"]))
        if "SkinMises" in f:
            line("VECTORS bonded_displacement_m double")
            data(f["Disp"][3 * i + j] for i in f["Boundary"] for j in range(3))
        if "SkinMises" in f or "FaceHeat" in f:
            line(f"CELL_DATA {e}")
        if "FaceHeat" in f:
            scalar("rejected_W", f["FaceHeat"])
        if "SkinMises" in f:
            scalar("membrane_von_Mises_MPa", f["SkinMises"])
            scalar("membrane_area_m2", f["SkinArea"])
            scalar("membrane_thickness_stretch", f["SkinStretch"])
            line("TENSORS membrane_cauchy_MPa double")
            data(f["SkinStress"][6 * i + j] for i in range(e) for j in [0, 3, 5, 3, 1, 4, 5, 4, 2])
    elif kind == "skin":
        points, cells, ids = skin(result)
        n, e = len(points) // 3, len(ids)
        line(f"DATASET UNSTRUCTURED_GRID\nPOINTS {n} double")
        data(points)
        line(f"CELLS {e} {5 * e}")
        data(cells, "i")
        line(f"CELL_TYPES {e}")
        data(array("i", [9]) * e, "i")
        line(f"CELL_DATA {e}")
        scalar("mean_Cp", (f["PressureLoad"][j] for j in ids))
        scalar("final_Cp", (f["FaceCp"][j] for j in ids))
        scalar("loft_region", (f["Mask"][f["Occupied"][j // 6]] for j in ids), "B")
        if result.inputs["mode"] == "coupled":
            scale = result.inputs["pressurePa"] * info["h"] ** 2
            line("VECTORS reference_pressure_load_N double")
            data(
                ((-1 if j % 2 else 1) * f["PressureLoad"][j] * scale if j % 6 // 2 == k else 0)
                for j in ids
                for k in range(3)
            )
    elif kind == "solid":
        e = int(info["solidCells"])
        n = int(info["nodes"])
        line(f"DATASET UNSTRUCTURED_GRID\nPOINTS {n} double")
        data(f["Points"])
        size = 4 if "Tets" in f else 8
        elements = f["Tets" if size == 4 else "Hex"]
        line(f"CELLS {e} {(size + 1) * e}")
        nodes = array("i")
        for i in range(e):
            nodes.append(size)
            nodes.extend(elements[size * i : size * i + size])
        data(nodes, "i")
        line(f"CELL_TYPES {e}")
        data(array("i", [10 if size == 4 else 12]) * e, "i")
        line(f"POINT_DATA {n}")
        for name, key in [
            ("displacement_m", "Disp"),
            ("applied_N", "Load"),
            ("reaction_N", "Reaction"),
        ]:
            line(f"VECTORS {name} double")
            if key == "Load" and info["loadFactor"] != 1:
                data(info["loadFactor"] * x for x in f[key])
                line("VECTORS reference_load_N double")
            data(f[key])
        if "Inertia" in f:
            line("VECTORS inertial_N double")
            data(f["Inertia"])
            scalar("nodal_mass_kg", f["NodalMass"])
            scalar("payload_mass_kg", f["Payload"])
        if "NodeTemp" in f:
            scalar("nodal_temperature_C", f["NodeTemp"])
        scalar("clamped", f["Held"], "B")
        line(f"CELL_DATA {e}")
        scalar("peak_von_Mises_MPa", f["Mises"])
        if result.inputs["law"] in ("neo", "finiteJ2"):
            scalar("min_det_F", f["J"])
        if "Plastic" in f:
            scalar("peak_equivalent_plastic_strain_pct", f["Plastic"])
        if "Temperature" in f:
            scalar(thermal_name, f["Temperature"])
        if "NodeTemp" in f:
            line("VECTORS heat_flux_W_m2 double")
            data(f["HeatFlux"])
        if "HeatSource" in f:
            scalar("source_W", f["HeatSource"])
            scalar("rejected_W", f["Cooling"])
        if "Tets" in f:
            scalar("volume_m3", f["Volumes"])
        else:
            scalar("loft_region", (f["Mask"][i] for i in f["Occupied"]), "B")
        line("TENSORS cauchy_MPa double")
        data(f["Stress"][6 * i + j] for i in range(e) for j in [0, 3, 5, 3, 1, 4, 5, 4, 2])
    else:
        n = int(info["gridCells"])
        h = info["h"]
        line("DATASET STRUCTURED_POINTS")
        line("DIMENSIONS " + " ".join(str(int(info[k])) for k in ("nx", "ny", "nz")))
        line("ORIGIN " + " ".join(str(info[k] + h / 2) for k in ("x0", "y0", "z0")))
        line(f"SPACING {h} {h} {h}\nPOINT_DATA {n}")
        scalar("solid_mask", f["Mask"], "B")
        if kind == "heat":
            for label, key in (
                ("temperature_C", "Temperature"),
                ("source_W", "HeatSource"),
                ("rejected_W", "Cooling"),
            ):
                field = array("d", [0]) * n
                for i, q in enumerate(f["Occupied"]):
                    field[q] = f[key][i]
                scalar(label, field)
            return out.getvalue()
        a = f["Flow"]
        scalar("pressure_coefficient", a[3::4], "f")
        line("VECTORS velocity_over_U float")
        v = array("f", [0]) * (n * 3)
        for k in range(3):
            v[k::3] = a[k::4]
        data(v, "f")
    return out.getvalue()
