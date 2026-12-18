"""Reproducible patch, conservation, convergence and archive tests in both hosts."""

import csv
import importlib
import itertools
import json
import math
import struct
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]
PACKAGE = "iaea" if (ROOT / "iaea").exists() else "aircraftplot"
creative = importlib.import_module(PACKAGE + ".creative")
v = importlib.import_module(creative.__name__ + ".volume")
engine = importlib.import_module(v.__name__ + ".engine")
cli = importlib.import_module(v.__name__ + ".__main__")
bulk = importlib.import_module(v.__name__ + ".screen")
examples = json.loads((ROOT / "examples/volume/conditions.json").read_text())
approx = pytest.approx


def test_geometry_uses_whole_closed_design_and_all_templates():
    tags = set()
    for key, record in creative.catalog().items():
        if record["origin"] != "new":
            continue
        d = creative.design(key)
        faces = engine.facets(d)
        tags.update(faces[9::10])
        m = engine.Kernel()
        a = m.mesh(faces, 24, 0)
        assert a["components"] == 1 and a["largest"] == a["solidCells"] > 50, key
        assert a["h"] * 24 == approx(a["extent"])
        assert a["meshVolume"] == approx(a["solidCells"] * a["h"] ** 3)
        assert a["skinFaces"] > 0 and a["frontArea"] > 0
        assert 0 < a["blockage"] < 1
    assert {1, 2, 3, 4, 5, 6, 7, 8} <= tags
    assert 11 not in tags and 11 in engine.facets(creative.design("evlift"), True)[9::10]


def test_refuse_disconnected_geometry_and_memory_overflow():
    m = engine.Kernel()
    data = engine.facets(creative.design("box"))
    copy = data[:]
    for i in range(0, len(copy), 10):
        for j in (0, 3, 6):
            copy[i + j] += 65
    a = m.mesh(data + copy, 32, 0)
    assert a["components"] == 2
    with pytest.raises(v.SolverError, match="separate"):
        m.call("fem_init", 70e9, 0.3, 0.4, 0.12, 50, 0, 0, 1, 3, 1e-6)
    with pytest.raises(v.SolverError, match="memory budget"):
        v.solve(
            creative.design("bwb"), {"mode": "flow", "resolution": 48, "margin": 0.5}, budget=16
        )
    with pytest.raises(v.SolverError, match="zero load"):
        v.solve(creative.design("box"), {"gLoad": 0})
    with pytest.raises(v.SolverError, match="no pressure"):
        m = engine.Kernel()
        m.call("block", 4, 2, 2, 0.5)
        m.call("fem_init", 70e9, 0.3, 0.4, 0.12, 50, 0, 2, 1, 3, 1e-6)


def point(m, name, count, values, *params):
    ptr = m.raw("reserve", count * 8)
    m.memory.write(m.store, struct.pack(f"<{len(values)}d", *values), ptr)
    m.call(name, ptr, *params)
    return m.read(ptr, "d", count)


def test_rigid_rotation_and_inversion_in_finite_strain_law():
    m = engine.Kernel()
    cs, sn = math.cos(1.7), math.sin(1.7)
    a = point(m, "material", 26, [cs - 1, -sn, 0, sn, cs - 1, 0, 0, 0, 0], 0.32, 1)
    assert a[15] == approx(1)
    assert max(map(abs, a[9:15] + a[16:])) < 2e-15
    with pytest.raises(v.SolverError, match="inverted"):
        point(m, "material", 26, [-2] + [0] * 8, 0.32, 1)


@pytest.mark.parametrize("large", [0, 1])
@pytest.mark.parametrize("load", [-4e6, 1e7])
def test_three_dimensional_tension_and_compression_patch(large, load):
    # Two metres long, one square metre in cross section, no lateral contraction.
    m = engine.Kernel()
    m.call("block", 4, 2, 2, 0.5)
    m.call("fem_init", 1e8, 0, 0.4, 0.12, load, 0, 3, large, 3, 1e-9)
    while m.call("fem_next"):
        pass
    a = m.info()
    p = load / 1e8
    strain = p + (math.hypot(1, p) - 1 if large else 0)
    assert a["maxDispMm"] == approx(abs(2000 * strain), rel=1e-8)
    assert a["maxMisesMPa"] == approx(abs(load / 1e6))
    assert a["rx"] == approx(-load)
    assert a["minJ"] == approx(1 + large * strain)
    n = int(a["nodes"])
    x = m.read(a["ptrPoints"], "d", 3 * n)
    u = m.read(a["ptrDisp"], "d", 3 * n)
    for i in range(0, n * 3, 3):
        assert list(u[i : i + 3]) == approx([strain * x[i], 0, 0], abs=2e-10)


def test_plastic_point_shear_isotropic_hardening_and_elastic_unloading():
    # E-normalized stresses. For simple shear, q=sqrt(3)*abs(tau).
    m = engine.Kernel()
    nu = 0.25
    mu = 1 / (2 * (1 + nu))
    strength = 0.002
    slope = 0.05
    shear = 0.017
    dp = (math.sqrt(3) * mu * shear - strength) / (3 * mu + slope)

    def run(gamma, state):
        return point(
            m, "plastic_point", 30, [0, gamma] + [0] * 7 + list(state), nu, strength, slope
        )

    peak = run(shear, [0] * 7)
    assert peak[22] == approx(dp)
    assert peak[19] == approx(dp * math.sqrt(3) / 2)
    assert peak[26] * math.sqrt(3) == approx(strength + slope * dp)
    residual = run(dp * math.sqrt(3), peak[16:23])
    assert list(residual[16:23]) == approx(peak[16:23])
    assert max(map(abs, residual[23:29])) < 1e-15
    assert residual[29] == approx(0.5 * slope * dp**2)
    reverse = run(-shear, residual[16:23])
    assert reverse[22] > dp
    assert -reverse[26] * math.sqrt(3) == approx(strength + slope * reverse[22])
    hydro = point(
        m, "plastic_point", 30, [0.01, 0, 0, 0, 0.01, 0, 0, 0, 0.01] + [0] * 7, nu, strength, slope
    )
    assert hydro[22] == 0


def test_j2_commits_only_equilibrated_steps_and_exports_residual_state():
    r = v.solve(creative.design("box"), examples["plastic"])
    a = r.stats
    accepted = [t for t in r.history["solid"] if t["relative"] <= r.inputs["tolerance"]]
    assert [t["loadFactor"] for t in accepted] == [0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25, 0]
    p = [t["dissipatedJ"] for t in accepted]
    assert p == sorted(p) and p[-1] > 0
    assert a["maxPlasticPct"] == max(r.fields["Plastic"]) > 0
    assert 0 < a["plasticVolumePct"] < 100
    assert a["atLoadMm"] == approx(accepted[3]["maxDispMm"])
    assert a["atLoadMm"] > a["maxDispMm"] > 0
    assert a["peakGradient"] > a["gradient"] > 0
    assert math.hypot(a["rx"], a["ry"], a["rz"]) < 1e-5
    raw = r.vtk("solid")
    assert b"peak_equivalent_plastic_strain_pct" in raw and b"min_det_F" not in raw
    n = int(a["nodes"]) * 3
    assert not any(struct.unpack_from(f">{n}d", raw.split(b"VECTORS applied_N double\n")[1]))
    assert b"VECTORS reference_load_N" in raw
    assert a["atLoadMm"] == approx(287.74956, rel=2e-6)
    assert a["maxDispMm"] == approx(53.19567, rel=2e-6)


def test_linear_energy_work_balance_and_elastic_limit_with_cycle():
    d = creative.design("evlift")
    r = v.solve(d, {"law": "linear", "resolution": 20, "biasPct": 30})
    f = r.fields
    work = sum(p * u for p, u in zip(f["Load"], f["Disp"], strict=True))
    assert r.stats["strainEnergyJ"] == approx(0.5 * work, rel=1e-8)
    assert sum(f["Load"][2::3]) == approx(d["mass"] * 9.80665 * 2)
    for i, held in enumerate(f["Held"]):
        vector = f["Disp"] if held else f["Reaction"]
        assert not any(vector[i * 3 : i * 3 + 3])
    j = v.solve(d, {**r.inputs, "law": "j2", "cycle": "unload"})
    assert j.stats["atLoadMm"] == approx(r.stats["maxDispMm"], rel=1e-9)
    assert j.stats["maxPlasticPct"] == j.stats["dissipatedJ"] == 0
    assert j.stats["maxDispMm"] < 1e-9
    neo = v.solve(d, {**r.inputs, "law": "neo", "gLoad": 0.01})
    assert neo.stats["maxDispMm"] == approx(r.stats["maxDispMm"] * 0.005, rel=2e-5)


def wave(n, nu, profile, steps, wall=False):
    m = engine.Kernel()
    ptr = m.raw("reserve", n * 8)
    m.memory.write(m.store, struct.pack(f"<{n}d", *(0.04 * x for x in profile)), ptr)
    m.call("channel" if wall else "wave", n, nu, ptr)
    m.call("flow_next", steps)
    a = m.info()
    assert a["meanDensity"] == approx(1, abs=1e-6)
    f = m.read(a["ptrFlow"], "f", 4 * a["gridCells"])
    return [f[4 * (1 + 6 * (j + 1 + n + 2))] for j in range(n)]


def test_d3q19_periodic_uniform_flow_and_viscous_decay_refinement():
    assert wave(12, 0.08, [1.0] * 12, 100) == approx([1] * 12, abs=2e-5)
    errors = []
    for n in (12, 24, 48):
        x = [math.sin(2 * math.pi * j / n) for j in range(n)]
        t = n**2 // 4
        actual = wave(n, 0.08, x, t)
        exact = [u * math.exp(-0.08 * t * (2 * math.pi / n) ** 2) for u in x]
        errors.append(math.dist(actual, exact) / math.hypot(*exact))
    assert errors[2] < 0.0021
    assert all(3.7 < x / y < 4.3 for x, y in itertools.pairwise(errors))


def test_halfway_no_slip_walls_damp_the_channel_mode():
    errors = []
    for n in (12, 24, 48):
        profile = [math.sin(math.pi * (j + 0.5) / n) for j in range(n)]
        actual = wave(n, 0.08, profile, n * n, wall=True)
        exact = [x * math.exp(-0.08 * math.pi**2) for x in profile]
        errors.append(math.dist(actual, exact) / math.hypot(*exact))
    assert errors[2] < 0.0006
    assert all(3.3 < x / y < 4.3 for x, y in itertools.pairwise(errors))


def test_cfd_force_signs_reflection_and_time_warning():
    common = {"mode": "flow", "resolution": 16, "lengths": 0.5}
    d = creative.design("bwb")
    pos = v.solve(d, {**common, "angle": 10})
    neg = v.solve(d, {**common, "angle": -10})
    assert pos.stats["meanLift"] > 0 > neg.stats["meanLift"]
    for r in (pos, neg):
        a = r.stats
        assert a["meanDrag"] > 0 and abs(a["meanSide"]) < 1e-5
        assert a["flowState"] == "snapshot" and a["solidState"] == "off"
        assert a["flowTime"] >= 0.5 and a["samples"] * 8 == a["stepFlow"]
        with pytest.raises(ValueError):
            r.vtk("solid")
    left, right = (v.solve(d, {**common, "sideslip": k}, fields=False) for k in (-7, 7))
    assert left.stats["meanSide"] == approx(-right.stats["meanSide"], abs=2e-5)
    assert abs(left.stats["meanSide"]) > 0.001
    assert left.stats["meanLift"] == approx(right.stats["meanLift"], abs=2e-5)
    assert not left.fields
    with pytest.raises(ValueError):
        left.vtk("flow")


def test_pressure_face_traction_and_structural_reactions_are_conservative():
    events = []
    cfg = {
        "mode": "coupled",
        "angle": 6,
        "sideslip": 4,
        "resolution": 16,
        "lengths": 0.5,
        "tolerance": 1e-8,
    }
    r = v.solve(creative.design("bwb"), cfg, progress=lambda k, a: events.append(k))
    assert events[0] == "mesh" and events[-1] == "solid" and "flow" in events
    f, a = r.fields, r.stats
    cp = f["PressureLoad"]
    pressure = r.inputs["pressurePa"]
    nodal = [sum(f["Load"][i::3]) for i in range(3)]
    faces = [
        (sum(cp[2 * i :: 6]) - sum(cp[2 * i + 1 :: 6])) * pressure * a["h"] ** 2 for i in range(3)
    ]
    assert nodal == approx(faces, rel=1e-10, abs=1e-8)
    assert nodal == approx([a["fx"], a["fy"], a["fz"]])
    assert math.dist(nodal, [-a["rx"], -a["ry"], -a["rz"]]) < math.hypot(*nodal) * 1e-7
    alpha, beta = map(math.radians, [cfg["angle"], cfg["sideslip"]])
    x, y, z = [u / (pressure * a["areaM2"]) for u in nodal]
    assert z * math.cos(alpha) - x * math.sin(alpha) == approx(a["meanCpLift"])
    assert (x * math.cos(alpha) + z * math.sin(alpha)) * math.cos(beta) + y * math.sin(
        beta
    ) == approx(a["meanCpDrag"])
    assert abs(a["meanDrag"] - a["meanCpDrag"]) > 0.01
    for i, name in enumerate("XYZ"):
        j, k = (i + 1) % 3, (i + 2) % 3
        t = sum(
            (f["Points"][p + j] - a["ref" + "XYZ"[j]]) * f["Load"][p + k]
            - (f["Points"][p + k] - a["ref" + "XYZ"[k]]) * f["Load"][p + j]
            for p in range(0, len(f["Load"]), 3)
        )
        assert t == approx(a["moment" + name], rel=1e-10)
        assert t == approx(
            a["meanCpM" + name.lower()] * a["extent"] * pressure * a["areaM2"], rel=1e-10
        )
    assert a["balanceNm"] < math.hypot(*nodal) * a["extent"] * 1e-7
    assert a["relative"] <= cfg["tolerance"]
    assert a["minJ"] > 0 and a["minJ"] == min(f["J"])
    assert a["maxMisesMPa"] == max(f["Mises"])
    for quantity, key in [
        ("dCL", "meanLift"),
        ("dCD", "meanDrag"),
        ("dCY", "meanSide"),
        ("pressureDCL", "meanCpLift"),
        ("pressureDCD", "meanCpDrag"),
        ("pressureDCY", "meanCpSide"),
        ("solidCells", "solidCells"),
    ]:
        assert sum(row[quantity] for row in r.sections) == approx(a[key], abs=1e-11)
    for name in ("maxDispMm", "maxMisesMPa"):
        assert max(row[name] for row in r.sections) == approx(a[name])
    surface = r.vtk("skin")
    assert b"mean_Cp" in surface and b"final_Cp" in surface
    split = surface.split(b"VECTORS reference_pressure_load_N double\n")[1]
    num = int(a["skinFaces"]) * 3
    loads = struct.unpack_from(f">{num}d", split)
    assert [sum(loads[i::3]) for i in range(3)] == approx(nodal, abs=1e-8)
    assert b"DATASET UNSTRUCTURED_GRID" in r.vtk("solid")
    assert b"VECTORS velocity_over_U float" in r.vtk("flow")


@pytest.mark.parametrize(
    "bad",
    [
        {"mode": "fsi"},
        {"law": "fake"},
        {"cycle": 2},
        {"steps": 1.5},
        {"resolution": None},
        {"mountPct": True},
        {"poisson": 0.5},
        {"hardeningGpa": -1},
        {"yieldMpa": 0},
        {"angle": math.nan},
        {"reynolds": math.inf},
        {"untrusted": False},
    ],
)
def test_inputs_reject_invalid_values(bad):
    with pytest.raises(ValueError):
        v.settings(bad)


def test_cli_recomputes_saved_json_and_rejects_unknown_input(tmp_path):
    target = tmp_path / "example.json"
    table = tmp_path / "comparison.csv"
    trace = tmp_path / "trace.csv"
    cli.main(
        [
            "box",
            "--grid",
            "16",
            "--compare",
            "20",
            "--table",
            str(table),
            "--csv",
            str(trace),
            "--vtk",
            str(tmp_path / "example"),
            "--save",
            str(target),
            "--set",
            "law=j2",
        ]
    )
    rows = list(csv.DictReader(table.read_text(encoding="utf-8-sig").splitlines()))
    assert [row["resolution"] for row in rows] == ["16", "20"]
    assert all(row["status"] == "ok" for row in rows)
    assert (tmp_path / "example-solid.vtk").is_file()
    assert "maxPlasticPct" in trace.read_text(encoding="utf-8-sig")
    a = json.loads(target.read_text())
    assert a["volume"]["schema"] == v.SCHEMA
    a["volumeResult"] = "ignored"
    a["engineering"] = {
        "schema": "aero-study/1",
        "settings": {"gLoad": 3, "youngGpa": 6},
        "segments": [],
    }
    del a["volume"]["settings"]["youngGpa"]
    target.write_text(json.dumps(a))
    cli.main(["--read", str(target), "--save", str(target)])
    result = json.loads(target.read_text())
    assert result["volume"]["settings"]["youngGpa"] == 6
    assert result["volume"]["settings"]["gLoad"] == 2
    assert result["volumeResult"]["stats"]["solidState"] == "converged"
    a["volume"]["settings"]["unused"] = 0
    target.write_text(json.dumps(a))
    with pytest.raises(SystemExit):
        cli.main(["--read", str(target)])


def test_catalog_and_box_screen_are_distinct_studies(tmp_path):
    out = tmp_path / "screen.csv"
    bulk.main([str(out), "--source", "table6", "--limit", "2", "--grid", "16"])
    a, b = csv.DictReader(out.read_text(encoding="utf-8-sig").splitlines())
    assert a["id"] == b["id"] == "box" and a["index"] == "0" and b["index"] == "1"
    assert any(a[k] != b[k] for k in a if k.startswith("design_"))
    assert a["coupledState"] == a["verticalState"] == "converged"
    assert a["coupled_maxDispMm"] != a["vertical_maxDispMm"]


@pytest.mark.parametrize("n", [1, 2])
def test_uniform_block_temperature_includes_half_cell_and_film_resistances(n):
    m = engine.Kernel()
    h = 0.3
    m.call("block", n, n, n, h)
    m.call("conduction", 1200, -10, 26, 35, 0, 0.000023)
    a = m.info()
    # All cells are equivalent by symmetry for each of these two grids.
    exact = -10 + 1200 * (1 / 35 + h / (2 * 26)) / (6 * (h * n) ** 2)
    assert a["minC"] == approx(exact) and a["maxC"] == approx(exact)
    assert a["heatResidual"] < 1e-12 and a["rejectedW"] == approx(1200)
    with pytest.raises(v.SolverError, match="source"):
        m.call("conduction", 1200, -10, 26, 35, 3, 0.000023)


def test_conduction_without_supports_and_local_heat_conservation():
    d = creative.design("evlift")
    cfg = {**examples["heat"], "heatApply": "temperature"}
    r = v.solve(d, cfg)
    a, f = r.stats, r.fields
    assert a["solidState"] == a["flowState"] == "off"
    assert a["heatState"] == "converged"
    assert a["maxC"] == approx(43.792501, rel=2e-6)
    assert sum(row["inputW"] for row in r.sections) == approx(6000)
    assert sum(row["rejectedW"] for row in r.sections) == approx(6000)
    assert max(row["maxC"] for row in r.sections) == approx(a["maxC"])
    assert sum(f["HeatSource"]) == approx(6000)
    assert sum(f["Cooling"]) == approx(6000)
    lookup = {q: i for i, q in enumerate(f["Occupied"])}
    x, y, h = a["nx"], a["ny"], a["h"]
    temp = f["Temperature"]
    for i, q in enumerate(f["Occupied"]):
        assert (f["HeatSource"][i] > 0) == (f["Mask"][q] == 6)
        neighbours = [
            lookup[q + offset] for offset in (-1, 1, -x, x, -x * y, x * y) if q + offset in lookup
        ]
        conducted = cfg["conductivity"] * h * sum(temp[i] - temp[j] for j in neighbours)
        removed = (
            (6 - len(neighbours))
            * h
            * h
            * (temp[i] - cfg["ambientC"])
            / (1 / cfg["film"] + h / (2 * cfg["conductivity"]))
        )
        assert removed == approx(f["Cooling"][i], abs=1e-9)
        assert removed + conducted == approx(f["HeatSource"][i], abs=1e-6)
    assert b"SCALARS temperature_C double 1" in r.vtk("heat")
    with pytest.raises(ValueError):
        r.vtk("solid")
    with pytest.raises(v.SolverError, match="heat source"):
        v.solve(creative.design("solar"), cfg)


def test_thermal_strain_drives_stress_without_external_force():
    d = creative.design("evlift")
    hot = v.solve(d, examples["heat"])
    a = hot.stats
    assert a["maxDispMm"] == approx(0.648596, rel=2e-6)
    assert a["maxMisesMPa"] == approx(5.207559, rel=2e-6)
    assert a["relative"] < 1e-8 and a["minJ"] > 0
    assert sum(map(abs, hot.fields["Load"])) == 0
    assert math.hypot(a["rx"], a["ry"], a["rz"]) < 1e-4
    assert b"steady_temperature_C" in hot.vtk("solid")
    warm = v.solve(d, {**hot.inputs, "law": "linear", "heatKw": 3})
    other = v.solve(d, {**warm.inputs, "heatKw": 6, "ambientC": -10})
    assert other.stats["maxDispMm"] == approx(warm.stats["maxDispMm"] * 2, rel=1e-8)
    assert other.stats["maxMisesMPa"] == approx(warm.stats["maxMisesMPa"] * 2, rel=1e-8)
    assert other.stats["maxC"] == approx(a["maxC"] - 35)
    plastic = v.solve(d, {**hot.inputs, "law": "j2", "cycle": "unload", "yieldMpa": 3})
    assert plastic.stats["maxPlasticPct"] > 0 and plastic.stats["loadFactor"] == 0
    assert 0 < plastic.stats["maxDispMm"] < a["maxDispMm"]


def tetrahedron_stl(faces=None):
    points = ["0 0 0", "0 0 1e3", "0 1000 0", "1000 0 0"]
    if faces is None:
        faces = [(0, 1, 2), (0, 2, 3), (3, 1, 0), (1, 3, 2)]
    lines = ["solid sample"]
    for a, b, c in faces:
        lines.extend(
            [
                "facet normal 0 0 0",
                "outer loop",
                *["vertex " + points[i] for i in (a, b, c)],
                "endloop",
                "endfacet",
            ]
        )
    lines.append("endsolid sample")
    return "\n".join(lines).encode("ascii")


def test_ascii_surface_exact_edges_units_and_metadata():
    model = v.Surface.load(tetrahedron_stl(), unit="mm")
    assert len(model.triangles) == 4 * 10
    assert max(model.triangles) == 1
    assert model.metadata()["massKg"] == 0
    result = v.solve(model, {"resolution": 16, "mode": "flow", "lengths": 0.25})
    assert result.stats["areaM2"] == result.stats["frontArea"] > 0
    assert result.stats["extent"] == approx(1)
    with pytest.raises(ValueError, match="mass"):
        v.solve(model, {"mode": "solid"})
    for values in ({"blades": "fixed"}, {"load": "wing"}, {"mode": "heat", "source": "motor"}):
        with pytest.raises(ValueError, match="single region"):
            v.solve(model, values)


def test_stl_corrupt_and_invalid_attachments():
    raw = tetrahedron_stl()
    with pytest.raises(ValueError, match="non-manifold"):
        v.Surface.load(tetrahedron_stl([(0, 1, 2), (0, 2, 3), (3, 1, 0), (0, 2, 1)]))
    with pytest.raises(ValueError, match="Degenerate"):
        v.Surface.load(raw.replace(b"vertex 0 0 1e3", b"vertex 0 0 0", 1))
    for text in (
        b"",
        b"\x00" * 200,
        raw[:-18],
        raw + b"\nmore",
        raw.replace(b"1e3", b"NaN"),
        raw.replace(b"1000", b"1e6"),
    ):
        with pytest.raises(ValueError):
            v.Surface.load(text)
    for kw in (
        {"area_m2": -1},
        {"mass_kg": True},
        {"mass_kg": math.nan},
        {"unit": "km"},
        {"expected": "0" * 64},
    ):
        with pytest.raises(ValueError):
            v.Surface.load(raw, **kw)


def test_stl_binary_heat_and_real_cli_recipe(tmp_path):
    folder = ROOT / "examples/volume"
    stl = folder / "lifting-body.stl"
    recipe = folder / "lifting-body.json"
    raw = stl.read_bytes()
    geo = json.loads(recipe.read_text())["geometry"]
    body = v.Surface.load(raw, unit="mm", expected=geo["sha256"])
    assert len(body.triangles) == 29520
    result = v.solve(body, {"mode": "heat", "resolution": 16, "heatApply": "temperature"})
    assert result.stats["heatedCells"] == result.stats["solidCells"]
    assert result.stats["heatBalance"] < 1e-8
    target = tmp_path / "trial.json"
    local = tmp_path / "private-name.stl"
    local.write_bytes(raw)
    args = ["--stl", str(local), "--grid", "16", "--set", "lengths=0.5", "--save", str(target)]
    cli.main([*args, "--read", str(recipe)])
    data = json.loads(target.read_text())
    assert "private-name" not in target.read_text()
    assert data["geometry"] == geo
    field = data["volumeResult"]["stats"]
    assert field["areaM2"] == geo["areaM2"]
    assert field["extent"] == approx(12)
    assert field["solidState"] == "converged" and field["flowState"] == "snapshot"
    data["volumeResult"] = None
    target.write_text(json.dumps(data))
    cli.main([*args, "--read", str(target)])
    assert json.loads(target.read_text())["volumeResult"]["stats"] == field
    local.write_bytes(b"X" + raw[1:])
    with pytest.raises(SystemExit):
        cli.main([*args, "--read", str(target)])
    with pytest.raises(SystemExit):
        cli.main(["--read", str(target)])
    target.write_text("[]")
    with pytest.raises(SystemExit):
        cli.main(["--read", str(target)])


def fitted_box():
    """Six positively oriented tetrahedra in a 1 x .25 x .25 m bar."""
    from hashlib import sha256

    xyz = [
        (0, 0, 0),
        (1, 0, 0),
        (1, 0.25, 0),
        (0, 0.25, 0),
        (0, 0, 0.25),
        (1, 0, 0.25),
        (1, 0.25, 0.25),
        (0, 0.25, 0.25),
    ]
    tets = [(0, 1, 2, 6), (0, 2, 3, 6), (0, 3, 7, 6), (0, 7, 4, 6), (0, 4, 5, 6), (0, 5, 1, 6)]
    skin = {}
    for t in tets:
        for side in ((1, 2, 3), (0, 3, 2), (0, 1, 3), (0, 2, 1)):
            tri = tuple(t[i] for i in side)
            key = tuple(sorted(tri))
            if key in skin:
                del skin[key]
            else:
                skin[key] = tri
    raw = bytearray(struct.pack("<80sI", b"patch", len(skin)))
    cp = []
    for tri in skin.values():
        raw.extend(struct.pack("<12fH", 0, 0, 0, *(x for i in tri for x in xyz[i]), 0))
        cp.extend([-1 if all(xyz[i][0] == 1 for i in tri) else 0] * 3)
    digest = sha256(raw).digest()
    tetra = struct.pack("<8s32s4I", b"AEROTET1", digest, len(xyz), len(tets), len(skin), 1)
    tetra += b"".join(struct.pack("<3d", *p) for p in xyz)
    tetra += b"".join(struct.pack("<4i", *t) for t in tets)
    tetra += b"".join(struct.pack("<3i", *f) for f in skin.values())
    profile = {
        "schema": "aero-pressure/1",
        "solver": "SU2 Euler",
        "mach": 0.35,
        "angle": 0,
        "sideslip": 0,
        "logRho": -9,
        "iterations": 60,
        "cells": 100,
        "dynamicPa": 10000,
        "cp": cp,
    }
    return bytes(raw), {
        "pressure": profile,
        "expected": digest.hex(),
        "area_m2": 1 / 16,
        "tetra": tetra,
    }


@pytest.mark.parametrize("law", ["linear", "neo", "j2"])
def test_fitted_tet4_exact_axial_pressure_patch(law):
    data, options = fitted_box()
    body = v.Surface.load(data, **options)
    settings = {
        "pressureGrid": "tet4",
        "mode": "coupled",
        "youngGpa": 0.001,
        "poisson": 0,
        "mountPct": 5,
        "clampPct": 34,
        "law": law,
        "pressurePa": 10000,
        "tolerance": 1e-9,
        "steps": 2,
    }
    r = v.solve(body, settings)
    a = r.stats
    assert a["solidCells"] == 6 and a["nodes"] == 8 and a["fixedNodes"] == 4
    assert sum(r.fields["Volumes"]) == approx(1 / 16)
    assert a["fx"] == approx(625)
    assert a["rx"] == approx(-625, rel=1e-8)
    assert a["meanCpDrag"] == approx(1)
    assert a["meanCpLift"] == approx(0)
    strain = 0.01 + math.sqrt(1 + 0.01**2) - 1 if law == "neo" else 0.01
    assert a["maxDispMm"] == approx(strain * 1000, rel=1e-8)
    assert a["maxMisesMPa"] == approx(0.01, rel=1e-8)
    assert a["transferN"] < 1e-10 and a["transferNm"] < 1e-10
    assert a["balanceNm"] < 1e-6
    assert a["flowState"] == "external" and r.history["flow"] == []
    assert b"CELLS 6 30" in r.vtk("solid") and b"volume_m3" in r.vtk("solid")
    assert b"external_Cp" in r.vtk("skin") and b"CELLS 12 48" in r.vtk("skin")
    assert sum(x["pressureDCD"] for x in r.sections) == approx(1)
    if law == "j2":
        unloaded = v.solve(
            body,
            {**settings, "cycle": "unload", "yieldMpa": 0.008, "hardeningGpa": 0.0001, "steps": 8},
        )
        assert unloaded.stats["loadFactor"] == 0
        assert unloaded.stats["maxPlasticPct"] > 0
        assert unloaded.stats["maxDispMm"] > 0


def test_fitted_tet4_rejects_mismatch_and_bad_node_indices():
    data, options = fitted_box()
    raw = options["tetra"]
    for bad in (b"no", raw[:-1], raw[:8] + b"X" * 32 + raw[40:]):
        with pytest.raises(ValueError, match="TET"):
            v.Surface.load(data, **{**options, "tetra": bad})
    with pytest.raises(ValueError, match="digest"):
        v.Surface.load(data, **options, expected_tetra="0" * 64)
    for cp in ([0], [math.nan] * 36, ["1"] * 36):
        with pytest.raises(ValueError, match="coefficient"):
            v.Surface.load(data, **{**options, "pressure": {**options["pressure"], "cp": cp}})
    for offset in (56 + 24 * 8, 56 + 24 * 8 + 6 * 16):
        bad = bytearray(raw)
        struct.pack_into("<i", bad, offset, 10)
        body = v.Surface.load(data, **{**options, "tetra": bytes(bad)})
        with pytest.raises(v.SolverError):
            v.solve(body, {"mode": "coupled", "pressureGrid": "tet4"})


def test_offline_su2_surface_integral_and_both_force_paths(tmp_path):
    folder = ROOT / "examples/volume/su2"
    checks = json.loads((folder / "integrals.json").read_text())
    target = tmp_path / "solution.json"
    args = [
        "--read",
        str(folder / "loads.json"),
        "--stl",
        str(folder / "loads.stl"),
        "--save",
        str(target),
    ]
    with pytest.raises(SystemExit):
        cli.main(args)
    for grid in (
        ["--set", "pressureGrid=hex8"],
        ["--tetra", str(folder / "loads.tet"), "--set", "law=linear"],
    ):
        cli.main([*args, *grid])
        result = json.loads(target.read_text())["volumeResult"]
        stats = result["stats"]
        assert stats["meanCpLift"] == approx(checks["CL"], abs=1e-7)
        assert stats["meanCpDrag"] == approx(checks["CD"], abs=1e-7)
        assert stats["transferN"] < 1e-6 and stats["transferNm"] < 1e-6
        assert stats["relative"] < 1e-6
        assert sum(s["dCL"] for s in result["sections"]) == approx(checks["CL"], abs=1e-7)


def test_crm_rejects_unknown_source_and_preexisting_files(tmp_path):
    from zipfile import ZipFile

    crm = importlib.import_module(v.__name__ + ".crm")
    source = tmp_path / "nominal.stp"
    source.write_bytes(b"unverified")
    with pytest.raises(ValueError, match="unmodified"):
        crm.source(source)
    archive = tmp_path / "study.zip"
    with ZipFile(archive, "w") as z:
        z.writestr(crm.STEP, source.read_bytes())
    with pytest.raises(ValueError, match="member size"):
        crm.source(archive)
    dest = tmp_path / "existing.stl"
    dest.write_bytes(b"preserve")
    with pytest.raises(SystemExit):
        crm.main([str(archive), str(dest)])
    assert dest.read_bytes() == b"preserve"


@pytest.mark.parametrize(
    "folder,prefix,recipe",
    [
        ("su2", "flow", "loads"),
        ("crm", "flow", "crm"),
        ("crm", "flow85", "crm85"),
        ("crm", "flow35m", "crm35m"),
        ("crm", "flow85m", "crm85m"),
    ],
)
def test_published_flow_and_pressure_are_paired(folder, prefix, recipe):
    import gzip
    from hashlib import sha256

    directory = ROOT / "examples/volume" / folder
    study = json.loads((directory / (recipe + ".json")).read_bytes())
    info = json.loads((directory / (prefix + ".fields.json")).read_bytes())
    pressure = study["pressure"]
    assert info["recipeSHA256"] == sha256((directory / (recipe + ".json")).read_bytes()).hexdigest()
    assert (pressure.get("method") == "roe-muscl") == (recipe in ("crm35m", "crm85m"))
    assert (
        info["surface"]
        == study["geometry"]["sha256"]
        == sha256((directory / "loads.stl").read_bytes()).hexdigest()
    )
    assert study["tetraSha256"] == sha256((directory / "loads.tet").read_bytes()).hexdigest()
    assert info["cells"] == pressure["cells"]
    assert info["mach"] == pressure["mach"]
    assert pressure["logRho"] <= -8 and all(math.isfinite(x) for x in pressure["cp"])
    assert pressure["dynamicPa"] == approx(0.7 * 101325 * info["mach"] ** 2)
    vtk = gzip.decompress((directory / (prefix + ".vtk.gz")).read_bytes())
    assert len(vtk) == info["bytes"] and sha256(vtk).hexdigest() == info["sha256"]
    offset = info["offsets"]
    assert vtk.startswith(b"# vtk DataFile Version 3.0")
    nodes = info["nodes"]
    for cell in (0, info["cells"] // 2, info["cells"] - 1):
        count, *ids = struct.unpack_from(">5I", vtk, offset["cells"] + cell * 20)
        assert count == 4 and max(ids) < nodes and len(set(ids)) == 4
        assert struct.unpack_from(">I", vtk, offset["types"] + 4 * cell) == (10,)

    def field(name):
        return struct.unpack_from(f">{nodes}f", vtk, offset[name])

    assert max(field("Mach")) == info["maxMach"]
    cp = field("Pressure_Coefficient")
    assert min(cp) == info["cpMin"] and max(cp) == info["cpMax"]
    for i, (p, c) in enumerate(zip(field("Pressure"), cp, strict=True)):
        assert abs(p - 101325 - c * pressure["dynamicPa"]) < 0.05, i
    if folder == "crm":
        mesh = json.loads((directory / "mesh.json").read_bytes())
        geometry = json.loads((directory / "geometry.json").read_bytes())
        solid = json.loads((directory / "solid.json").read_bytes())
        assert mesh["stlSha256"] == geometry["stlSHA256"]
        assert mesh["facets"] * 3 == len(pressure["cp"])
        assert mesh["cells"] == info["cells"]
        assert mesh["nodes"] == nodes
        assert mesh["bodyVolumeM3"] == approx(solid["volumeM3"], rel=1e-7)
        assert not (mesh["warnings"] or solid["warnings"])
        assert solid["tetraSha256"] == study["tetraSha256"]
        assert geometry["configuration"] == "wbnpt"
        reference = json.loads((directory / (recipe + "-integrals.json")).read_bytes())
        history = importlib.import_module(v.__name__ + ".su2").history_row(
            directory / (recipe + "-history.csv")
        )
        assert reference["iterations"] == int(history["Inner_Iter"]) + 1
        assert reference["integrationError"] < 1e-7
        assert reference["logRho"] == history["rms[Rho]"]
        for key in ("CL", "CD", "CFx", "CFy", "CFz", "CMx", "CMy", "CMz"):
            assert reference[key] == approx(history[key])


def test_rare_airship_source_and_unsupported_geometry_reviews():
    from scripts.volume_web import model_reviews

    hansa = creative.catalog()["w18609141"]
    assert hansa["layout"] == "blimp"
    assert hansa["diameter"] == approx(46 * 0.3048)
    assert hansa["volume"] > 0 and creative.design(hansa["id"])["layout"] == "blimp"
    reviews = model_reviews(creative)
    assert reviews["w34245527"] == "open-frame"
    assert reviews["w42385752"] == "excluded-dimension"
    assert "new-jet" not in reviews


def test_tunnel_evidence_reconstructs_all_means_and_rejects_unmatched_data(tmp_path):
    from scripts import benchmark_crm as benchmark

    folder = ROOT / "examples/volume/crm"

    def read(name):
        with (folder / name).open(encoding="utf-8-sig", newline="") as f:
            return list(csv.DictReader(f))

    summary = read("wind-tunnel.csv")
    samples = read("interpolation.csv")
    assert len(summary) == 12 and len(samples) == 26
    assert len({row["meshSHA256"] for row in summary}) == 3
    for r, (key, shape, mach, alpha, group) in zip(summary, benchmark.settings(), strict=True):
        assert (r["case"], r["configuration"], r["source"]) == (key, shape, group)
        assert float(r["nominalMach"]) == mach / 100 and float(r["alpha"]) == alpha
        assert float(r["logRho"]) <= -8 and float(r["integralError"]) < 1e-8
        subset = [p for p in samples if p["case"] == key]
        for field in ("CL", "CD"):
            measured = float(r["measured" + field])
            delta = float(r[field]) - measured
            assert float(r[field + "diff"]) == approx(delta)
            assert float(r[field + "errorPct"]) == approx(100 * delta / measured)
            if group == "DPW4":
                assert not subset and measured == benchmark.DPW[shape][1 if field == "CL" else 2]
                continue
            assert [int(p["run"]) for p in subset] == benchmark.RUNS[shape][mach]
            values = []
            for p in subset:
                lo, hi = float(p["low"]), float(p["high"])
                weight = (alpha - lo) / (hi - lo)
                assert 0 <= weight <= 1 and float(p["weight"]) == approx(weight)
                value = float(p[field + "0"]) * (1 - weight) + float(p[field + "1"]) * weight
                assert float(p[field]) == approx(value)
                values.append(value)
            assert measured == approx(math.fsum(values) / len(values))

    file = tmp_path / "t197R74.csv"
    header = "TEST,RUN,CONFIG,CONFT,CREYN,AWALL,MWALL,POINT,CLWALL,CDWALL\n"
    a = "197,74,2,99,5,2,0.85,7,0.40,0.02\n"
    b = "197,74,2,99,5,3,0.85,8,0.55,0.03\n"
    file.write_text(header + b + a)

    def check(angle=2.5):
        return benchmark.interpolate(file, 74, "wbnp", 85, angle)

    assert check()["CL"] == approx(0.475)
    with pytest.raises(ValueError, match="outside"):
        check(4)
    with pytest.raises(ValueError, match="Unexpected"):
        benchmark.interpolate(file, 74, "wbt", 85, 2.5)
    for wrong in (
        b.replace(",8,", ",7,"),
        b.replace(",3,", ",2,"),
        b.replace(",5,", ",6,"),
        b.replace("0.55", "nan"),
        b.replace("197,", "196,"),
        b.replace("0.85", "0.87"),
    ):
        file.write_text(header + a + wrong)
        with pytest.raises(ValueError):
            check()


def test_crm_sensitivity_pairs_have_identical_solids_for_flow_only_changes():
    folder = ROOT / "examples/volume/crm"
    with (folder / "sensitivity.csv").open(encoding="utf-8-sig", newline="") as stream:
        table = list(csv.DictReader(stream))
    assert len(table) == 14
    refinements = [
        r
        for r in table
        if r["method"] == "MUSCL"
        and r["Mach"] == "0.85"
        and r["case"] in {"transonic", "dense flow", "denser flow"}
    ]
    assert [int(r["flowCells"]) for r in refinements] == [233925, 353372, 571965]
    assert len({r["tetraSHA256"] for r in refinements}) == 1
    assert len({r["meshSHA256"] for r in refinements}) == 3
    assert all(not r["flowWarning"] and not r["solidWarning"] for r in refinements)
    for method in ("Roe 1", "MUSCL"):
        subset = {r["case"]: r for r in table if r["method"] == method}
        equal = subset["equal dynamic pressure"]
        assert equal["meshSHA256"] == subset["transonic"]["meshSHA256"]
        assert equal["qFEM_Pa"] == subset["reference"]["qFEM_Pa"]
        assert equal["CL"] == subset["transonic"]["CL"]
