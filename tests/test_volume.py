"""Reproducible patch, conservation, convergence and archive tests in both hosts."""

import csv
import importlib
import itertools
import json
import math
import struct
import subprocess
import sys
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


def test_module_cache_is_released_before_runtime_teardown():
    # Register the assertion before importing the engine. Exit handlers run
    # in reverse order, so this inspects the cache after the release hook.
    result = subprocess.run(
        [
            sys.executable,
            "-c",
            f"""
import atexit

@atexit.register
def verify():
    print("modules remaining", compiled_module.cache_info().currsize)

from {PACKAGE}.creative.volume.engine import compiled_module
for name in ("kernel", "modes", "nodal", "paired", "roe", "actuator"):
    assert compiled_module(name) is compiled_module(name)
assert compiled_module.cache_info().currsize == 6
""",
        ],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    assert "modules remaining 0" in result.stdout
    assert "Exception ignored" not in result.stderr
    with pytest.raises(ValueError, match="Unknown simulation"):
        engine.compiled_module("unknown")
    with pytest.raises(ValueError, match="Unknown solid"):
        engine.Kernel(binary="roe")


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
        ("vertical", "flow35", "fin35"),
        ("vertical", "flow85", "fin85"),
        ("elastic", "flow85", "flex85"),
        ("vertical", "flow85p", "fin85p"),
        ("vertical", "flow85n", "fin85n"),
        ("lateral", "flow85p", "ref85p"),
        ("lateral", "flow85n", "ref85n"),
        ("rans", "flow", "rans"),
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
    geometry_dir = directory.parent / "crm" if folder == "lateral" else directory
    is_rans = folder == "rans"
    assert (pressure.get("method") == "roe-muscl") == (
        recipe in ("crm35m", "crm85m") or folder in ("vertical", "lateral", "elastic")
    )
    assert pressure["sideslip"] == {
        "fin85p": 3,
        "ref85p": 3,
        "fin85n": -3,
        "ref85n": -3,
        "loads": 3,
    }.get(recipe, 0)
    assert (pressure["solver"] == "SU2 RANS") == is_rans
    assert (
        info["surface"]
        == study["geometry"]["sha256"]
        == sha256((geometry_dir / "loads.stl").read_bytes()).hexdigest()
    )
    assert study["tetraSha256"] == sha256((geometry_dir / "loads.tet").read_bytes()).hexdigest()
    assert info["cells"] == pressure["cells"]
    assert info["mach"] == pressure["mach"]
    assert pressure["logRho"] <= (-7 if is_rans else -8)
    assert all(math.isfinite(x) for x in pressure["cp"])
    static = 101325
    if is_rans:
        audit = json.loads((directory / "audit.json").read_bytes())
        static = audit["scales"]["staticPa"]
        assert info["halfDomain"] and info["cellType"] == "HEX8"
        assert audit["settled"] and pressure["logNu"] <= -7
        assert pressure["iterations"] == audit["iterations"]
        assert pressure["method"] == "jst-sa"
        assert info["cells"] == json.loads((directory / "grid.json").read_bytes())["cells"]
    assert pressure["dynamicPa"] == approx(0.7 * static * info["mach"] ** 2)
    vtk = gzip.decompress((directory / (prefix + ".vtk.gz")).read_bytes())
    assert len(vtk) == info["bytes"] and sha256(vtk).hexdigest() == info["sha256"]
    offset = info["offsets"]
    assert vtk.startswith(b"# vtk DataFile Version 3.0")
    nodes = info["nodes"]
    for cell in (0, info["cells"] // 2, info["cells"] - 1):
        n = 8 if is_rans else 4
        count, *ids = struct.unpack_from(f">{n + 1}I", vtk, offset["cells"] + cell * (n + 1) * 4)
        assert count == n and max(ids) < nodes and len(set(ids)) == n
        assert struct.unpack_from(">I", vtk, offset["types"] + 4 * cell) == (
            (12 if is_rans else 10),
        )

    def field(name):
        return struct.unpack_from(f">{nodes}f", vtk, offset[name])

    assert max(field("Mach")) == info["maxMach"]
    cp = field("Pressure_Coefficient")
    assert min(cp) == info["cpMin"] and max(cp) == info["cpMax"]
    for i, (p, c) in enumerate(zip(field("Pressure"), cp, strict=True)):
        assert abs(p - static - c * pressure["dynamicPa"]) < 0.05, i
    if folder in ("crm", "vertical", "lateral"):
        mesh = json.loads((geometry_dir / "mesh.json").read_bytes())
        geometry = json.loads((geometry_dir / "geometry.json").read_bytes())
        solid = json.loads((geometry_dir / "solid.json").read_bytes())
        assert mesh["stlSha256"] == geometry["stlSHA256"]
        assert mesh["facets"] * 3 == len(pressure["cp"])
        assert mesh["cells"] == info["cells"]
        assert mesh["nodes"] == nodes
        assert mesh["bodyVolumeM3"] == approx(solid["volumeM3"], rel=1e-7)
        assert not mesh["warnings"]
        if folder == "vertical":
            assert len(solid["warnings"]) == 1 and "2 ill-shaped" in solid["warnings"][0]
            assert solid["minSICN"] > 0.03
        else:
            assert not solid["warnings"]
        assert solid["tetraSha256"] == study["tetraSha256"]
        assert geometry["configuration"] == ("wbnptv" if folder == "vertical" else "wbnpt")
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


def wall_box():
    """One vertex force on the x=1 end of a bar and deliberately zero display Cp."""
    raw, opts = fitted_box()
    model = v.Surface.load(raw, **opts)
    rows = []
    first = set()
    for i in range(len(opts["pressure"]["cp"])):
        j = i // 3 * 10 + i % 3 * 3
        pos = tuple(model.triangles[j : j + 3])
        if pos not in first:
            first.add(pos)
            area = pos[0] / 64
            rows.extend([i, area, 0, 0, 0, 0, area / 100, 0.01, 1.75])
    profile = opts["pressure"]
    profile.update(
        schema="aero-traction/1",
        solver="SU2 RANS",
        method="jst-sa",
        logNu=-8.2,
        reynolds=5000000,
        cp=[0.0] * len(profile["cp"]),
        vectors=rows,
    )
    return raw, opts


@pytest.mark.parametrize("mesh", ["tet4", "hex8"])
def test_traction_is_never_reconstructed_from_display_cp(mesh):
    raw, opts = wall_box()
    model = v.Surface.load(raw, **opts)
    cfg = {
        "mode": "coupled",
        "law": "linear",
        "pressureGrid": mesh,
        "mountPct": 5,
        "clampPct": 34,
        "steps": 1,
        "pressurePa": 10000,
        "resolution": 16,
        "tolerance": 1e-8,
    }
    total, only = (v.solve(model, dict(cfg, wallLoad=mode)) for mode in ("total", "pressure"))
    for r in (total, only):
        a = r.stats
        assert a["meanDrag"] == approx(1)
        assert a["meanCpDrag"] == approx(1)
        assert a["fx"] == approx(625)
        assert a["meanCpLift"] == approx(0)
        assert a["solverRe"] == 5000000 and a["solverLogNu"] == approx(-8.2)
        assert sum(b["dCL"] for b in r.sections) == approx(a["meanLift"])
        assert sum(b["pressureDCL"] for b in r.sections) == approx(0)
        assert a["transferN"] < 1e-8 and a["transferNm"] < 1e-8
        assert a["balanceNm"] < 1e-5
        data = r.vtk("skin")
        for key in (
            "interpolated_y_plus",
            "interpolated_Cf_magnitude",
            "reference_skin_friction_N",
            "applied_N",
        ):
            assert key.encode() in data
        loads = data.split(b"VECTORS applied_N double\n")[1]
        force = struct.unpack(">108d", loads[: 108 * 8])
        assert sum(force[::3]) == approx(625)
        assert sum(force[2::3]) == approx(a["fz"])
    assert total.stats["fz"] == approx(6.25)
    assert total.stats["meanLift"] == approx(0.01)
    assert only.stats["fz"] == approx(0)
    assert total.stats["maxDispMm"] > only.stats["maxDispMm"]


def test_traction_validation_fails_closed():
    raw, opts = wall_box()
    z = opts["pressure"]["vectors"]
    for bad in [
        z[:-1],
        z[9:],
        z[:9] + z,
        [3, *z[1:]],
        [*z[:-1], -1],
        [*z[:-1], math.inf],
        [*z[:-1], True],
    ]:
        with pytest.raises(ValueError):
            v.Surface.load(raw, **{**opts, "pressure": dict(opts["pressure"], vectors=bad)})
    for field, value in (
        ("logNu", math.nan),
        ("method", "roe-muscl"),
        ("sideslip", 1),
        ("solver", "SU2 Euler"),
    ):
        with pytest.raises(ValueError):
            v.Surface.load(raw, **{**opts, "pressure": {**opts["pressure"], field: value}})
    with pytest.raises(ValueError):
        v.settings({"wallLoad": "invalid"})


def test_dpw5_case_and_scales(tmp_path):
    grid = importlib.import_module(v.__name__ + ".rans.grid")
    cfg = grid.configuration()
    for line in (
        "SOLVER= RANS",
        "REORIENT_ELEMENTS= NO",
        "KIND_TURB_MODEL= SA",
        "REF_AREA= 191.8447776",
        "REYNOLDS_NUMBER= 5000000",
        "MARKER_HEATFLUX= ( body, 0.0 )",
        "SIDESLIP_ANGLE= 0.0",
    ):
        assert line in cfg
    a = grid.scales()
    assert a["velocityMS"] == approx(300.46752)
    assert a["dynamicPa"] == approx(2034.30571)
    assert a["staticPa"] == approx(4022.35434)
    assert a["velocityMS"] * a["densityKgM3"] * grid.CHORD / a["viscosityPas"] == approx(5e6)
    with pytest.raises(ValueError):
        grid.configuration(mach=float("nan"))
    with pytest.raises(ValueError):
        grid.configuration(iterations=100.5)
    if importlib.util.find_spec("numpy"):
        f = tmp_path / "fake.ugrid"
        f.write_bytes(b"incomplete")
        with pytest.raises(ValueError):
            grid.prepare(f, tmp_path / "out")
        assert not (tmp_path / "out").exists()


def test_closest_triangle_projection_and_local_balance():
    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    transfer = importlib.import_module(v.__name__ + ".rans.projection")
    x = np.array([[0.2, 0.2, 0.1], [0.2, 0.4, -0.01], [1.5, 0.5, 0], [-1, -1, 0.01]])
    pts = np.array([[0.0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 2.0]])
    tri = np.array([[0, 1, 2], [0, 1, 3]])
    i, w, gap = transfer.project(x, pts[tri])
    np.testing.assert_allclose(w[:2], [[0.6, 0.2, 0.2], [0.4, 0.2, 0.4]])
    np.testing.assert_allclose(gap[:2], [0.1, 0.01])
    # The last point projects to the vertical edge at z=0.01, not the origin.
    assert i[3] == 1
    np.testing.assert_allclose(w[2:], [[0, 1, 0], [0.995, 0, 0.005]])
    forces = np.array([[1.1, -2, 0.5], [0.2, 1, 0.5], [0, 1, 0], [-0.3, 0.7, 1.0]])
    targets, ratio = transfer.nodal(x, forces, pts, tri, i, w)
    assert ratio > 0
    np.testing.assert_allclose(targets.sum(0), forces.sum(0), atol=1e-14)
    np.testing.assert_allclose(
        np.cross(pts, targets).sum(0), np.cross(x, forces).sum(0), atol=1e-14
    )
    with pytest.raises(ValueError):
        transfer.weights(x[:1], pts[[[0, 0, 1]]])


def test_wall_normals_and_reflection():
    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    solution = importlib.import_module(v.__name__ + ".rans.solution")
    mapping = importlib.import_module(v.__name__ + ".rans.coupling")
    x = np.array([[0.0, 0, 1], [2.0, 0, 1], [2, 1, 1], [0, 1, 1]])
    q = np.array([[0, 1, 2, 3]])
    normal = solution.dual(x, q)
    np.testing.assert_allclose(normal, np.tile([0, 0, 0.5], (4, 1)))
    t = np.tile([0.01, 0.04, 0], (4, 1))
    xyz, faces, p, tau, values = mapping.reflect(x, q, normal, t, np.ones((4, 3)))
    assert len(xyz) == len(values) == 6 and len(faces) == 4
    np.testing.assert_allclose(p.sum(0), [0, 0, 4], atol=1e-13)
    np.testing.assert_allclose(tau.sum(0), [0.08, 0, 0], atol=1e-13)
    np.testing.assert_allclose(np.cross(xyz, p).sum(0), [0, -4, 0], atol=1e-13)
    assert np.all(tau[xyz[:, 1] == 0, 1] == 0)


def test_fin_reference_grids_slopes_and_reflection():
    from scripts.benchmark_fin import CASES, slopes

    directory = ROOT / "examples/volume/vertical"

    def table(name):
        with (directory / name).open(encoding="utf-8-sig", newline="") as stream:
            return list(csv.DictReader(stream))

    rows = table("sideslip.csv")
    assert len(rows) == len(CASES) == 8
    for row in rows:
        for key in ("CFy", "CMx", "CMz", "mach", "sideslip", "referenceLengthM"):
            row[key] = float(row[key])
        assert (row["configuration"], row["mach"], row["sideslip"]) == CASES[row["case"]]
        assert row["referenceLengthM"] == approx(64.3623836)
        assert float(row["minJ"]) > 0.99 and float(row["relative"]) < 1e-7
        assert float(row["integrationError"]) < 5e-11
        assert float(row["misesP99MPa"]) <= float(row["misesP999MPa"]) <= float(row["maxMisesMPa"])
    expected = table("slopes.csv")
    for r, stored in zip(slopes(rows), expected, strict=True):
        assert stored["configuration"] == r["configuration"]
        for field in ("CMx", "CMz", "CFy"):
            assert r[field + "PerRad"] == approx(float(stored[field + "PerRad"]), abs=1e-12)
            assert r[field + "EvenResidual"] == approx(
                float(stored[field + "EvenResidual"]), abs=1e-12
            )
    original = next(x for x in rows if x["case"] == "fin85p")
    original["surfaceSHA256"] = "different geometry"
    with pytest.raises(ValueError, match="one mesh"):
        slopes(rows)
    checks = table("reflected.csv")
    assert len(checks) == 4
    for key in ("fin85p", "fin85n"):
        direct, mirror = sorted(
            [r for r in checks if r["case"] == key], key=lambda r: r["reflected"]
        )
        assert float(direct["sideslip"]) == -float(mirror["sideslip"])
        assert float(direct["meanLift"]) == approx(float(mirror["meanLift"]), abs=1e-11)
        assert float(direct["meanDrag"]) == approx(float(mirror["meanDrag"]), abs=1e-11)
        assert abs(float(direct["misesP99MPa"]) - float(mirror["misesP99MPa"])) < 0.01
        assert abs(float(direct["maxMisesMPa"]) - float(mirror["maxMisesMPa"])) > 13


def test_history_rejects_stable_coefficients_with_high_residuals(tmp_path):
    pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    solution = importlib.import_module(v.__name__ + ".rans.solution")
    p = tmp_path / "history.csv"

    def write(n=100, residual=-8, delta=0, offset=0):
        with p.open("w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["Inner_Iter", "rms[Rho]", "rms[nu]", *solution.COMPONENTS])
            for i in range(n):
                w.writerow([i + offset, residual, -9, 0, 0, 0, 0, -0.05, 0, 0.03 + delta * i, 0.52])

    write()
    assert solution.status(p)["settled"]
    for kwargs in ({"residual": -5}, {"n": 99}, {"delta": 2e-7}):
        write(**kwargs)
        assert not solution.status(p)["settled"]
    write(offset=1)
    with pytest.raises(ValueError, match="continuous"):
        solution.status(p)
    write(residual=float("nan"))
    with pytest.raises(ValueError):
        solution.status(p)
    p.write_text("")
    with pytest.raises(ValueError):
        solution.status(p)


def test_sa_resume_preserves_archived_config_and_history(tmp_path, monkeypatch):
    pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    from hashlib import sha256

    module = importlib.import_module(v.__name__ + ".rans.restart")
    source = tmp_path / "run"
    source.mkdir()
    mesh = b"NPOIN= 1\n"
    monkeypatch.setitem(module.grid.MESHES, "tiny", sha256(mesh).hexdigest())
    (source / "fluid.su2").write_bytes(mesh)
    (source / "wing.cfg").write_text(module.grid.configuration(iterations=100))
    (source / "flow.vtu").touch()
    with (source / "history.csv").open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(
            [
                "Inner_Iter",
                "rms[Rho]",
                "rms[nu]",
                "CFx",
                "CFy",
                "CFz",
                "CMx",
                "CMy",
                "CMz",
                "CD",
                "CL",
            ]
        )
        for i in range(100):
            w.writerow([i, -5, -6, 1, 2, 3, 4, 5, 6, 0.03, 0.52])
    dest = tmp_path / "more"
    (source / "restart.dat").write_bytes(b"truncated")
    with pytest.raises(ValueError, match="restart"):
        module.resume(source, dest, iterations=500)
    assert not dest.exists()
    restart = (
        struct.pack("<5i", 535532, 9, 1, 8, 0)
        + b"".join(x.ljust(33, b"\0") for x in module.COLUMNS)
        + bytes(72)
    )
    (source / "restart.dat").write_bytes(restart)
    module.resume(source, dest, iterations=500, cfl=75, linear_steps=6)
    assert (dest / "solution.dat").read_bytes() == restart
    cfg = module.options(dest)
    assert cfg["restart"] and cfg["cfl"] == 75 and cfg["iterations"] == 500
    chain, _ = module.earlier(dest, cfg)
    assert len(chain) == 1 and chain[0]["result"]["iterations"] == 100
    (dest / "stages/01/history.csv").write_bytes((source / "history.csv").read_bytes() + b"\n")
    with pytest.raises(ValueError, match="modified"):
        module.earlier(dest, cfg)
    with pytest.raises(FileExistsError):
        module.resume(source, source, iterations=500)


def test_rans_nodal_transfer_and_reference_point():
    from hashlib import sha256

    folder = ROOT / "examples/volume/rans"
    audit = json.loads((folder / "audit.json").read_bytes())
    cfg = audit["configuration"]
    assert cfg["angle"] == 2.791 and cfg["mach"] == 0.85 and cfg["reynolds"] == 5e6
    assert audit["settled"] and audit["logRho"] <= -7 and audit["logNu"] <= -7
    for key, limit in audit["limits100"].items():
        assert audit["range100"][key] <= limit
    assert audit["stlSHA256"] == sha256((folder / "loads.stl").read_bytes()).hexdigest()
    assert audit["tetraSHA256"] == sha256((folder / "loads.tet").read_bytes()).hexdigest()
    assert (
        audit["sourceSHA256"]["wing.cfg"] == sha256((folder / "wing.cfg").read_bytes()).hexdigest()
    )
    projection = audit["projection"]
    assert projection["wallToSolidGapM"]["max"] < 0.05
    assert projection["solidToWallGapM"]["max"] < 0.10
    data = json.loads((folder / "rans.json").read_bytes())
    q = data["pressure"]
    assert q["schema"] == "aero-traction/1" and data["volume"]["settings"]["wallLoad"] == "total"
    vectors = q["vectors"]
    assert len(vectors) == 9 * projection["solidVertices"]
    raw = (folder / "loads.stl").read_bytes()
    points = [
        struct.unpack_from("<3f", raw, 84 + (int(k) // 3) * 50 + 12 + 12 * (int(k) % 3))
        for k in vectors[::9]
    ]
    assert len(set(points)) == len(points)
    for name, start in (("pressure", 1), ("shear", 4)):
        f = list(zip(*(vectors[start + i :: 9] for i in range(3)), strict=True))
        target = projection[name]["full"]
        assert projection[name]["maxCoefficientError"] < 2e-12
        for i, axis in enumerate("xyz"):
            j, k = (i + 1) % 3, (i + 2) % 3
            ref = audit["momentCenterM"]
            force = math.fsum(a[i] for a in f) / audit["refAreaM2"]
            moment = math.fsum(
                (x[j] - ref[j]) * a[k] - (x[k] - ref[k]) * a[j]
                for x, a in zip(points, f, strict=True)
            )
            moment /= audit["refAreaM2"] * audit["refLengthM"]
            assert force == approx(target["CF" + axis], abs=2e-12)
            assert moment == approx(target["CM" + axis], abs=2e-12)
        assert abs(target["CFy"]) + abs(target["CMx"]) + abs(target["CMz"]) < 1e-11
    assert abs(audit["pressureHalf"]["CD"] + audit["shearHalf"]["CD"] - audit["half"]["CD"]) < 5e-5
    with (folder / "comparison.csv").open(encoding="utf-8-sig", newline="") as f:
        measured, euler, rans = csv.DictReader(f)
    assert float(measured["CD"]) == 0.02489
    assert float(measured["CMy"]) == -0.06313
    assert float(euler["CMy"]) == approx(-0.113597, abs=1e-6)
    assert float(rans["CD"]) == audit["half"]["CD"]


@pytest.mark.parametrize("large", [0, 1])
@pytest.mark.parametrize("nu", [0, 0.28, 0.48])
def test_membrane_consistent_tangent_and_plane_stress(large, nu):
    solver = engine.Kernel()

    def response(h):
        return point(solver, "membrane_point", 50, h, nu, large)

    h = [0.125, 0.04, 0.02, -0.015, -0.052, 0.06]
    state = response(h)
    if large:
        a = [1 + h[0], h[1], h[2]]
        b = [h[3], 1 + h[4], h[5]]
        area = math.sqrt(
            sum((a[i] * b[(i + 1) % 3] - a[(i + 1) % 3] * b[i]) ** 2 for i in range(3))
        )
        shear = 0.5 / (1 + nu)
        lam = nu / ((1 + nu) * (1 - 2 * nu))
        assert shear * (state[7] ** 2 - 1) + lam * math.log(area * state[7]) == approx(0, abs=3e-13)
    for col in range(6):
        p, hminus = h.copy(), h.copy()
        p[col] += 1e-6
        hminus[col] -= 1e-6
        right, left = response(p), response(hminus)
        assert (right[6] - left[6]) / 2e-6 == approx(state[8 + col], abs=3e-9)
        for row in range(6):
            exact = state[14 + row * 6 + col]
            assert exact == approx(state[14 + col * 6 + row], abs=1e-13)
            assert (right[8 + row] - left[8 + row]) / 2e-6 == approx(exact, abs=3e-9)


def test_finite_membrane_rigid_rotation_and_collapsed_face():
    solver = engine.Kernel()
    a, b = math.cos(1.2), math.sin(1.2)
    r = point(solver, "membrane_point", 50, [a - 1, 0, b, 0, 0, 0], 0.3, 1)
    assert r[6] == approx(0, abs=1e-14)
    assert r[7] == approx(1)
    assert max(map(abs, r[8:14])) < 1e-14
    with pytest.raises(engine.SolverError):
        point(solver, "membrane_point", 50, [-1, 0, 0, 0, 0, 0], 0.3, 1)


@pytest.mark.parametrize("law", ["linear", "neo", "j2"])
def test_bonded_skin_exact_end_load_and_separate_stresses(law):
    # Uniform axial force per core area and an edge traction on each of the
    # four long skin strips. Zero Poisson ratio gives the same axial strain.
    raw, opts = wall_box()
    p = opts["pressure"]
    entries = p["vectors"]
    data = struct.unpack_from("<36i", opts["tetra"], 56 + 24 * 8 + 16 * 6)
    h, ratio = 0.003, 10
    for i in range(0, len(entries), 9):
        node = data[entries[i]]
        active = node in (1, 2, 5, 6)
        count = sum(node in tri for tri in ((1, 2, 6), (5, 1, 6)))
        entries[i + 1] = count / 96 + (ratio * h / 4 if active else 0)
        entries[i + 6] = 0.0
    body = v.Surface.load(raw, **opts)
    cfg = {
        "mode": "coupled",
        "pressureGrid": "tet4",
        "law": law,
        "youngGpa": 0.001,
        "poisson": 0,
        "skinYoungGpa": 0.001 * ratio,
        "skinThicknessMm": 1000 * h,
        "skinPoisson": 0,
        "skinDensity": 1800,
        "pressurePa": 10000,
        "steps": 2,
        "tolerance": 1e-9,
        "mountPct": 5,
        "clampPct": 34,
    }
    r = v.solve(body, cfg)
    a = r.stats
    strain = 0.01 + math.sqrt(1 + 0.01**2) - 1 if law == "neo" else 0.01
    assert a["maxDispMm"] == approx(1000 * strain, rel=2e-8)
    assert a["maxMisesMPa"] == approx(0.01, rel=2e-8)
    assert a["skinMisesMPa"] == approx(0.01 * ratio, rel=2e-8)
    assert a["skinP99MPa"] == approx(0.01 * ratio, rel=2e-8)
    assert a["skinAreaM2"] == approx(1.125)
    assert a["areaM2"] == approx(1 / 16)
    json.dumps(r.summary(), allow_nan=False)
    assert a["skinMassKg"] == approx(1.125 * h * 1800)
    assert a["minSkinStretch"] == approx(1)
    assert a["rx"] == approx(-10000 * (1 / 16 + ratio * h))
    assert a["balanceNm"] < 1e-6
    assert len(r.fields["SkinStress"]) == 6 * 12
    assert b"membrane_von_Mises_MPa" in r.vtk("skin")
    assert a["skinEnergyJ"] / (a["strainEnergyJ"] - a["skinEnergyJ"]) == approx(
        16 * ratio * h, rel=1e-7
    )
    slim = v.simulate(body, cfg, fields=False)
    assert slim.stats["skinP99MPa"] == a["skinP99MPa"]
    with pytest.raises(ValueError, match="fitted TET4"):
        v.solve(body, {**cfg, "pressureGrid": "hex8"})


def test_skin_table_keeps_the_same_forces_and_core():
    from hashlib import sha256

    from scripts.benchmark_skin import PARAMS, THICKNESS

    d = ROOT / "examples/volume/vertical"
    with (d / "skin.csv").open(encoding="utf-8-sig", newline="") as f:
        cases = list(csv.DictReader(f))
    assert tuple(float(r["skinThicknessMm"]) for r in cases) == THICKNESS
    assert len({(r["fx"], r["fy"], r["fz"]) for r in cases}) == 1
    assert {r["pressureSHA256"] for r in cases} == {
        sha256((d / "fin85p.json").read_bytes()).hexdigest()
    }
    assert {r["tetraSHA256"] for r in cases} == {sha256((d / "loads.tet").read_bytes()).hexdigest()}
    for r in cases:
        for k, v0 in PARAMS.items():
            assert r[k] == str(v0)
        assert float(r["relative"]) <= 1e-6
        assert float(r["skinEnergyJ"]) + float(r["coreEnergyJ"]) == approx(
            float(r["strainEnergyJ"])
        )
        assert float(r["skinMassKg"]) == approx(
            float(r["skinThicknessMm"]) * 0.001 * float(r["skinAreaM2"]) * float(r["skinDensity"])
        )
        if float(r["skinThicknessMm"]) > 0:
            assert float(r["minSkinStretch"]) > 0
            assert float(r["skinP99MPa"]) <= float(r["skinMisesMPa"])
    for a, b in itertools.pairwise(cases):
        assert float(a["skinMassKg"]) < float(b["skinMassKg"])
        assert float(a["maxDispMm"]) > float(b["maxDispMm"])


def moved_box(scale=1.2, tilt=0.0):
    data, options = fitted_box()
    xyz = []
    for i in range(struct.unpack_from("<I", data, 80)[0]):
        for j in range(3):
            point = struct.unpack_from("<3f", data, 84 + 50 * i + 12 + 12 * j)
            if point not in xyz:
                xyz.append(point)
    motion = [v for _, y, z in xyz for v in (tilt * z, (scale - 1) * y, 0.0)]
    options["pressure"].update(schema="aero-displaced/1", method="roe-muscl", motionM=motion)
    return data, options


def test_displaced_wall_updates_area_and_normal():
    data, options = moved_box(1.2, 0.15)
    body = v.Surface.load(data, **options)
    result = v.solve(
        body,
        {
            "mode": "coupled",
            "pressureGrid": "tet4",
            "mountPct": 5,
            "clampPct": 34,
            "pressurePa": 10000,
            "law": "neo",
            "steps": 1,
        },
    )
    assert result.stats["fx"] == approx(625 * 1.2)
    assert result.stats["fz"] == approx(-625 * 1.2 * 0.15)
    assert result.stats["meanCpDrag"] == approx(1.2)
    assert result.stats["meanCpLift"] == approx(-0.18)
    assert result.stats["transferN"] < 1e-9 and result.stats["transferNm"] < 1e-9
    assert len(result.fields["CFDMotion"]) == 108
    assert b"VECTORS CFD_wall_displacement_m double" in result.vtk("skin")


def test_displaced_wall_rejects_missing_and_invalid_moves():
    data, options = moved_box()
    p = options["pressure"]
    for motion in ([0.0] * 3, [float("inf")] * 24, [False] * 24, [0.0] * 23):
        with pytest.raises(ValueError):
            v.Surface.load(data, **{**options, "pressure": dict(p, motionM=motion)})
    data, options = moved_box(-0.7)
    body = v.Surface.load(data, **options)
    with pytest.raises(v.SolverError):
        v.solve(
            body,
            {
                "mode": "coupled",
                "pressureGrid": "tet4",
                "mountPct": 5,
                "clampPct": 34,
                "pressurePa": 10000,
            },
        )


def test_harmonic_motion_and_inverted_tetrahedron():
    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    aero = importlib.import_module(v.__name__ + ".aeroelastic")
    x = np.array([[0.0, 0, 0], [1.0, 0, 0], [0.0, 1, 0], [0.0, 0, 1], [0.25, 0.25, 0.25]])
    c = np.array([[4, 1, 2, 3], [0, 4, 2, 3], [0, 1, 4, 3], [0, 1, 2, 4]])
    mesh = aero.Mesh(x, c, np.array([[0, 1, 2]]), np.array([3]))
    # Equal-volume elements. With the three vertices on z=0 displaced
    # by d and z=1 held, the linear solution is d(1-z).
    d = np.array([0.02, 0.07, -0.11])
    new, stats = mesh.extend(np.tile(d, (3, 1)))
    np.testing.assert_allclose(new - x, (1 - x[:, 2:]) * d, atol=1e-14)
    assert stats["minFluidJ"] == approx(1 - d[2])
    assert stats["maxFluidJ"] == approx(1 - d[2])
    assert stats["harmonicResidual"] < 1e-10
    with pytest.raises(ValueError):
        mesh.extend(np.tile([0.0, 0, 1.1], (3, 1)))
    with pytest.raises(ValueError):
        mesh.compare(aero.Mesh(new, c, np.array([[0, 2, 1]]), np.array([3])))
    with pytest.raises(ValueError):
        mesh.compare(aero.Mesh(new + 0.001, c, mesh.faces, mesh.far))


def test_aeroelastic_limits_check_both_solvers():
    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    aero = importlib.import_module(v.__name__ + ".aeroelastic")
    u = np.array([[0.01, 0.05, 0.07]])
    coeff = {"CL": 0.43, "CD": 0.05, "CMy": 0.03}
    prev = {"fluid": coeff}
    assert not aero.metrics(None, u, u, coeff)["settled"]
    assert aero.metrics(prev, u, u, coeff)["settled"]
    assert not aero.metrics(prev, u, u + 0.0001, coeff)["settled"]
    for key in coeff:
        assert not aero.metrics(prev, u, u, {**coeff, key: coeff[key] + 0.00002})["settled"]


def test_frozen_static_aeroelastic_sequence_and_wall_balance():
    from hashlib import sha256

    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    aero = importlib.import_module(v.__name__ + ".aeroelastic")
    base = ROOT / "examples/volume/vertical"
    case = ROOT / "examples/volume/elastic"
    reports = json.loads((case / "iterations.json").read_bytes())
    with (case / "coupling.csv").open(encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == len(reports) == 6
    assert reports[0]["recipeSHA256"] == sha256((base / "fin85.json").read_bytes()).hexdigest()
    for i, (record, row) in enumerate(zip(reports, rows, strict=True)):
        assert int(row["iteration"]) == record["iteration"] == i
        assert record["referenceSHA256"] == reports[0]["referenceSHA256"]
        assert bool(int(row["settled"])) == record["settled"] == (i == len(rows) - 1)
        assert record["thresholds"] == aero.LIMITS
        assert record["minFluidJ"] > 0.93 and record["maxFluidJ"] < 1.08
        assert record["solid"]["minJ"] > 0
        assert record["logRho"] < -9
        assert record["integrationError"] < 1e-10 and record["transferError"] < 1e-12
        assert float(row["CL"]) == approx(record["fluid"]["CL"])
        assert float(row["maxDispMm"]) == approx(record["solid"]["maxDispMm"])
        if i:
            prev = reports[i - 1]
            for filename, value in prev["nextSHA256"].items():
                assert record["runSHA256"][filename] == value
            assert prev["nextGrid"]["harmonicResidual"] < 1e-8
            for name, tol in aero.LIMITS.items():
                if name.startswith("delta"):
                    k = name[5:]
                    assert record[name] == approx(abs(record["fluid"][k] - prev["fluid"][k]))
                if record["settled"]:
                    assert record[name] <= tol
            assert record["interfaceMm"] < prev["interfaceMm"]
    assert "nextSHA256" not in reports[-1]
    raw = (case / "flex85.json").read_bytes()
    assert sha256(raw).hexdigest() == reports[-1]["recipeSHA256"]
    r = json.loads(raw)
    p = r["pressure"]
    assert p["schema"] == "aero-displaced/1"
    assert p["iterations"] == reports[-1]["innerIterations"]
    data = v.Surface.load(
        case / "loads.stl",
        tetra=case / "loads.tet",
        area_m2=r["geometry"]["areaM2"],
        pressure=p,
        expected=r["geometry"]["sha256"],
        expected_tetra=r["tetraSha256"],
    )
    result = v.solve(data, r["volume"]["settings"], budget=384)
    assert result.stats["maxDispMm"] == approx(322.76728, abs=1e-4)
    assert result.stats["maxMisesMPa"] == approx(reports[-1]["solid"]["maxMisesMPa"])
    assert result.stats["meanLift"] == approx(reports[-1]["fluid"]["CL"])
    assert result.stats["meanDrag"] == approx(reports[-1]["fluid"]["CD"])
    f = result.fields
    u = np.asarray(f["Disp"]).reshape(-1, 3)
    ids = np.asarray(f["Boundary"]).ravel()
    first = np.sort(np.unique(ids, return_index=True)[1])
    u = u[ids[first]]
    motion = np.array(p["motionM"]).reshape(-1, 3)
    assert motion.shape == u.shape == (27377, 3)
    diff = u - motion
    assert 1000 * np.max(np.linalg.norm(diff, axis=1)) == approx(
        reports[-1]["interfaceMm"], abs=1e-8
    )
    assert np.linalg.norm(diff) / np.linalg.norm(u) == approx(reports[-1]["relativeL2"], abs=1e-10)


def test_coupling_input_settings_and_local_file_requirements(tmp_path, monkeypatch):
    c = importlib.import_module(v.__name__ + ".coupling")
    examples = ROOT / "examples/volume"
    file = examples / "lifting-body.stl"
    opts = ["run", "--stl", str(file), "--surface-json", str(file.with_suffix(".json"))]
    parse = c.parser().parse_args
    body, source, values = c.inputs(parse(opts + ["--set", "youngGpa=25", "--angle", "4"]))
    assert body.unit == "mm"
    assert source["surface"]["areaM2"] == body.area_m2 == 27.237921
    assert values["pressurePa"] == 8688.61875  # Matches collect's Cp rounding at M=.35
    assert values["angle"] == 4 and values["sideslip"] == 3
    assert values["youngGpa"] == 25 and values["law"] == "neo"
    assert values["pressureGrid"] == "tet4"
    for extra in (
        ["--set", "law=linear"],
        ["--set", "mountPct=nan"],
        ["--set", "steps=4.1"],
        ["--set", "pressurePa=80"],
        ["--grid", "16"],
        ["--relaxation", "0"],
        ["--iterations", "0"],
        ["--area-m2", "0"],
    ):
        with pytest.raises(ValueError):
            c.inputs(parse(opts + extra))
    with pytest.raises(ValueError, match="reference area"):
        c.inputs(parse(["run", "--stl", str(file)]))
    good = examples / "custom/design.json"
    data = json.loads(good.read_bytes())
    data.update({"solver": "IGNORED", "path": "IGNORED", "volumeResult": {"bad": True}})
    trial = tmp_path / "design.json"
    trial.write_text(json.dumps(data))
    monkeypatch.setattr(c.su2, "grid_skin", lambda d, n: file.read_bytes())
    args = parse(["run", "--read", str(trial), "--static-pa", "25500", "--mach", "0.75"])
    body, source, values = c.inputs(args)
    assert args.solver is None
    assert values["pressurePa"] == approx(10040.625)
    assert values["youngGpa"] == 0.7 and values["angle"] == 5
    assert source["grid"] == 64 and source["id"] == "bwb"
    assert not source.keys() & {"solver", "path", "volumeResult"}


def test_new_coupling_only_starts_explicit_solver_in_fresh_directory(tmp_path, monkeypatch):
    pytest.importorskip("scipy")
    c = importlib.import_module(v.__name__ + ".coupling")
    file = ROOT / "examples/volume/lifting-body.stl"
    opts = [str(tmp_path / "run"), "--stl", str(file), "--area-m2", "20"]
    parse = c.parser().parse_args
    with pytest.raises(ValueError, match="executable"):
        c.study(parse(opts + ["--solver", str(tmp_path / "absent")]))

    def prepare(base, *_args, **options):
        assert options["muscl"] and options["keep_surface"]
        assert options["temperature_k"] == 288.15
        base.mkdir()
        (base / "wing.cfg").write_text("ITER= 500\n")
        return {"cells": 99, "minSICN": 0.1, "warnings": []}

    aero = importlib.import_module(v.__name__ + ".aeroelastic")
    monkeypatch.setattr(aero, "match_wall", lambda *_: None)
    monkeypatch.setattr(c.su2, "prepare", prepare)
    monkeypatch.setattr(c, "solve_flow", lambda *_: pytest.fail("unexpected solver launch"))
    assert c.study(parse(opts)) is None
    assert (tmp_path / "run/base/wing.cfg").read_text() == "ITER= 1100\n"
    with pytest.raises(ValueError, match="new output"):
        c.study(parse(opts))


def test_custom_bwb_static_coupling_from_design_to_final_field():
    from hashlib import sha256

    case = ROOT / "examples/volume/custom"
    recipe = (case / "bwb35.json").read_bytes()
    r = json.loads(recipe)
    base = json.loads((case / "design.json").read_bytes())
    s = json.loads((case / "study.json").read_bytes())
    sequence = json.loads((case / "iterations.json").read_bytes())
    assert len(sequence) == 3 and [a["settled"] for a in sequence] == [False, False, True]
    assert s["source"]["design"] == base["design"] == creative.design("bwb")
    assert sequence[-1]["recipeSHA256"] == sha256(recipe).hexdigest()
    assert r["volume"]["settings"] == s["settings"]
    assert r["pressure"]["cells"] == 123906
    assert all(i["logRho"] < -9 and i["transferError"] < 1e-10 for i in sequence)
    body = v.Surface.load(
        case / "loads.stl",
        area_m2=r["geometry"]["areaM2"],
        mass_kg=r["geometry"]["massKg"],
        expected=r["geometry"]["sha256"],
        pressure=r["pressure"],
        tetra=case / "loads.tet",
        expected_tetra=r["tetraSha256"],
    )
    result = v.solve(body, r["volume"]["settings"])
    assert result.stats["maxDispMm"] == approx(49.930712, abs=1e-4)
    assert result.stats["meanLift"] == approx(sequence[-1]["fluid"]["CL"])
    assert result.stats["meanDrag"] == approx(sequence[-1]["fluid"]["CD"])
    assert result.stats["maxMisesMPa"] == approx(sequence[-1]["solid"]["maxMisesMPa"])


def test_static_coupling_snaps_only_the_unsolved_fluid_wall(tmp_path):
    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    a = importlib.import_module(v.__name__ + ".aeroelastic")
    mesh = tmp_path / "fluid.su2"
    mesh.write_text("""NDIME= 3
NELEM= 1
10 0 1 2 3 0
NPOIN= 8
0 0 0 0
1.000000031 0 0 1
0 1 0 2
0 0 1 3
0 0 4 4
8.000000031 0 0 5
0 9 0 6
0 0 -10 7
NMARK= 2
MARKER_TAG= body
MARKER_ELEMS= 4
5 0 2 1
5 0 1 3
5 1 2 3
5 0 3 2
MARKER_TAG= farfield
MARKER_ELEMS= 4
5 4 5 6
5 4 7 5
5 5 7 6
5 4 6 7
""")
    src = a.digest(mesh)
    before = a.Mesh.load(mesh)
    info = {}
    a.match_wall(tmp_path, info)
    after = a.Mesh.load(mesh)
    assert after.xyz[1, 0] == 1
    assert info["wallRounding"]["sourceSHA256"] == src
    assert info["meshSha256"] == a.digest(mesh)
    assert np.array_equal(after.xyz[after.far], before.xyz[before.far])
    assert 0.9999 < info["wallRounding"]["minFluidJ"] < 1
    a.match_wall(tmp_path, info)
    assert info["meshSha256"] == a.digest(mesh)


def test_finite_strain_j2_independent_scipy_update_and_tangent():
    pytest.importorskip("scipy")
    test = importlib.import_module("scripts.benchmark_material")
    report = test.audit()
    assert report["points"] == 187
    assert report["maxima"]["relativeTangent"] < 3e-7
    assert report["maxima"]["plasticVolume"] < 2e-10


def test_finite_strain_j2_exact_logarithmic_extension_and_release():
    # A diagonal isochoric logarithmic strain E=(e,-e/2,-e/2) has
    # q_trial=3 mu e. Undo just its elastic part after the plastic step.
    nu = 0.3
    mu = 0.5 / (1 + nu)
    strength, slope = 0.004, 0.02
    axial = 0.18
    dp = (3 * mu * axial - strength) / (3 * mu + slope)
    m = engine.Kernel()

    def update(e, state):
        H = [math.expm1(e), 0, 0, 0, math.expm1(-e / 2), 0, 0, 0, math.expm1(-e / 2)]
        return point(m, "log_point", 121, [*H, *state], nu, strength, slope)

    loaded = update(axial, [0] * 7)
    assert loaded[22] == approx(dp, abs=2e-14)
    assert loaded[16:19] == pytest.approx(
        [math.expm1(-2 * dp), math.expm1(dp), math.expm1(dp)], abs=2e-14
    )
    assert loaded[23] - loaded[24] == approx(strength + slope * dp, abs=2e-14)
    unloaded = update(dp, loaded[16:23])
    assert unloaded[22] == approx(dp, abs=2e-14)
    assert max(map(abs, unloaded[23:29])) < 2e-14
    assert unloaded[29] == approx(0.5 * slope * dp**2, abs=2e-14)
    with pytest.raises(engine.SolverError, match="inverted"):
        point(m, "log_point", 121, [-1.5] + [0] * 15, nu, strength, slope)


@pytest.mark.parametrize("p", [-0.04, 0.1])
def test_finite_j2_hex_patch_before_yield(p):
    # For zero Poisson ratio the exact nominal pressure is E log(lambda)/lambda.
    m = engine.Kernel()
    m.call("block", 4, 2, 2, 0.5)
    m.call("fem_init", 1e8, 0, 0.4, 0.12, p * 1e8, 0, 3, 1, 3, 1e-9)
    m.call("plastic_init", 1e9, 1e6, 0)
    while m.call("fem_next"):
        pass
    s = m.info()
    stretch = s["minJ"]
    assert math.log(stretch) / stretch == approx(p, abs=3e-10)
    assert s["maxDispMm"] == approx(2e3 * abs(stretch - 1), abs=1e-6)
    assert s["rx"] == approx(-p * 1e8, rel=2e-8)
    assert s["maxPlasticPct"] == 0 and s["dissipatedJ"] == 0


def test_finite_j2_closed_airframe_unloads_and_exports_state():
    r = v.solve(creative.design("box"), examples["finite"])
    s = r.stats
    accepted = [t for t in r.history["solid"] if t["relative"] <= r.inputs["tolerance"]]
    assert [row["loadFactor"] for row in accepted] == [
        x / 8 for x in (*range(1, 9), *range(7, -1, -1))
    ]
    assert all(row["minJ"] > 0 for row in accepted)
    assert s["atLoadMm"] == approx(1246.49785, rel=3e-6)
    assert s["maxDispMm"] == approx(784.56172, rel=3e-6)
    assert s["peakGradient"] > 0.1
    assert s["maxPlasticPct"] == max(r.fields["Plastic"]) > 0
    dissipation = [t["dissipatedJ"] for t in accepted]
    assert dissipation == sorted(dissipation) and dissipation[-1] > 0
    data = r.vtk("solid")
    assert b"min_det_F" in data and b"peak_equivalent_plastic_strain_pct" in data


def test_finite_j2_fitted_tet4_unloading_and_hyperelastic_skin():
    data, options = fitted_box()
    body = v.Surface.load(data, **options)
    settings = {
        "mode": "coupled",
        "pressureGrid": "tet4",
        "youngGpa": 0.001,
        "poisson": 0,
        "mountPct": 5,
        "clampPct": 34,
        "law": "finiteJ2",
        "pressurePa": 10000,
        "tolerance": 1e-9,
        "steps": 2,
    }
    elastic = v.solve(body, settings)
    s = elastic.stats
    assert math.log(s["minJ"]) / s["minJ"] == approx(0.01, abs=1e-10)
    assert s["rx"] == approx(-625, abs=1e-6)
    for thickness in (0, 0.5):
        r = v.solve(
            body,
            {
                **settings,
                "steps": 8,
                "yieldMpa": 0.006,
                "hardeningGpa": 0.0001,
                "cycle": "unload",
                "skinThicknessMm": thickness,
                "skinYoungGpa": 0.001,
                "skinPoisson": 0,
            },
        )
        assert r.stats["solidState"] == "converged"
        assert 0 < r.stats["maxDispMm"] < r.stats["atLoadMm"]
        assert r.stats["maxPlasticPct"] > 0 and r.stats["dissipatedJ"] > 0
        assert r.stats["minJ"] > 0
        if thickness:
            assert r.stats["skinMisesMPa"] > 0


def test_quasistatic_series_stores_only_accepted_states_in_load_order(tmp_path):
    from hashlib import sha256

    pytest.importorskip("meshio")
    check = importlib.import_module("scripts.verify_cycle")
    data, options = fitted_box()
    inputs = {
        "pressureGrid": "tet4",
        "mode": "coupled",
        "youngGpa": 0.001,
        "poisson": 0,
        "mountPct": 5,
        "clampPct": 34,
        "law": "finiteJ2",
        "pressurePa": 10000,
        "tolerance": 1e-9,
        "steps": 8,
        "cycle": "unload",
        "yieldMpa": 0.008,
        "hardeningGpa": 0.0001,
    }
    body = v.Surface.load(data, **options)
    (tmp_path / "patch.stl").write_bytes(data)
    (tmp_path / "patch.tet").write_bytes(options["tetra"])
    (tmp_path / "model.json").write_text(
        json.dumps(
            {
                "geometry": body.metadata(),
                "schema": "aero-surface/1",
                "volume": {"schema": "aero-volume/1", "settings": inputs},
                "pressure": options["pressure"],
                "tetraSha256": sha256(options["tetra"]).hexdigest(),
            }
        )
    )
    folder = tmp_path / "path"
    args = [
        "--stl",
        str(tmp_path / "patch.stl"),
        "--tetra",
        str(tmp_path / "patch.tet"),
        "--read",
        str(tmp_path / "model.json"),
        "--sections",
        str(tmp_path / "cuts.csv"),
        "--series",
        str(folder),
        "--vtk",
        str(tmp_path / "end"),
        "--save",
        str(tmp_path / "record.json"),
    ]
    cli.main(args)
    cuts = list(csv.DictReader((tmp_path / "cuts.csv").open(encoding="utf-8-sig")))
    assert len(cuts) == 82 and cuts[0]["side"] == "left" and cuts[-1]["etaPct"] == "99"
    assert all(abs(float(r["areaM2"]) - 0.25) < 1e-13 for r in cuts)
    r = json.loads((tmp_path / "record.json").read_bytes())["volumeResult"]
    manifest = json.loads((folder / "solid.vtk.series").read_bytes())
    assert [f["time"] for f in manifest["files"]] == list(range(1, 17))
    checks = check.check_series(folder)
    assert [r["factor"] for r in checks] == [k / 8 for k in (*range(1, 9), *range(7, -1, -1))]
    assert len(r["history"]["solid"]) > 16
    assert 0 < checks[-1]["tipOrBodyPeakMm"] < checks[7]["tipOrBodyPeakMm"]
    assert 0 < checks[-1]["dissipatedJ"] == approx(r["stats"]["dissipatedJ"])
    last = (folder / "solid-016.vtk").read_bytes()
    assert last == (tmp_path / "end-solid.vtk").read_bytes()
    with pytest.raises(SystemExit):
        cli.main(args)
    assert last == (folder / "solid-016.vtk").read_bytes()
    (folder / "solid-002.vtk").write_bytes(last)
    with pytest.raises(ValueError, match="Modified"):
        check.check_series(folder)


def test_series_removes_partial_runs_and_constrains_output_types(tmp_path, monkeypatch):
    series = importlib.import_module(v.__name__ + ".series")
    out = tmp_path / "attempt"
    cli.main(["box", "--grid", "16", "--mode", "solid", "--set", "steps=2", "--series", str(out)])
    assert json.loads((out / "conditions.json").read_bytes())["grid"] == "HEX8"
    assert len(list(out.glob("solid-*.vtk"))) == 2
    for options in (
        ["--mode", "flow", "--series"],
        ["--mode", "solid", "--sections"],
        ["--mode", "heat", "--set", "heatApply=temperature", "--series"],
    ):
        with pytest.raises(SystemExit):
            cli.main(["box", *options, str(tmp_path / "other")])
    assert not (tmp_path / "other").exists()
    run = series.simulate

    def stop(*args, **kwargs):
        save = kwargs.pop("on_equilibrium")

        def reject(frame):
            save(frame)
            assert not (tmp_path / "partial").exists()
            raise ValueError("Interrupted output")

        return run(*args, **kwargs, on_equilibrium=reject)

    monkeypatch.setattr(series, "simulate", stop)
    with pytest.raises(ValueError, match="Interrupted"):
        series.solve_series(
            creative.design("box"), {"mode": "solid", "resolution": 16}, tmp_path / "partial"
        )
    assert not list(tmp_path.glob(".solid-*")) and not (tmp_path / "partial").exists()


@pytest.mark.parametrize(
    ("axis", "metre", "area"),
    [("x", 0.35, 1 / 16), ("y", 0.1, 0.25), ("z", 0.12, 0.25), ("x", 0, 1 / 16)],
)
def test_reference_plane_reproduces_tet4_pressure_patch(tmp_path, axis, metre, area):
    meshio = pytest.importorskip("meshio")
    np = pytest.importorskip("numpy")
    plane = importlib.import_module(v.__name__ + ".plane")
    data, options = fitted_box()
    body = v.Surface.load(data, **options)
    result = v.solve(
        body,
        {
            "mode": "coupled",
            "pressureGrid": "tet4",
            "mountPct": 5,
            "clampPct": 34,
            "youngGpa": 0.001,
            "poisson": 0,
            "pressurePa": 10000,
            "law": "linear",
            "steps": 2,
        },
    )
    rows = plane.intersect(result, *plane.parse(f"{axis}={metre}"))
    assert sum(row["area_m2"] for row, _ in rows) == approx(area, abs=1e-13)
    for row, points in rows:
        assert row["step"] == 2 and row["factor"] == 1
        assert row[axis + "_m"] == approx(metre)
        assert row["sxx_MPa"] == approx(0.01, abs=1e-9) and row["mises_MPa"] == approx(
            0.01, abs=1e-9
        )
        assert row["ux_mm"] == approx(10 * row["x_m"], abs=1e-8)
        assert len(points) in (3, 4)
        assert np.all(points[:, "xyz".index(axis)] == metre)
    path = tmp_path / "slice.vtk"
    path.write_bytes(plane.vtk(rows))
    m = meshio.read(path)
    assert sum(len(c) for c in m.cells) == len(rows)
    np.testing.assert_allclose(
        m.point_data["displacement_m"][:, 0], m.points[:, 0] * 0.01, atol=1e-11
    )
    assert sum(np.sum(r) for r in m.cell_data["area_m2"]) == approx(area)
    with pytest.raises(ValueError, match="No solid"):
        plane.intersect(result, "x", 1)


def test_reference_plane_exports_hex8_step_with_units(tmp_path):
    meshio = pytest.importorskip("meshio")
    plane = importlib.import_module(v.__name__ + ".plane")
    out = tmp_path / "hex"
    cli.main(["box", "--mode", "solid", "--grid", "24", "--cut", "y=0", "--vtk", str(out)])
    rows = list(csv.DictReader((tmp_path / "hex-cut.csv").open(encoding="utf-8-sig")))
    assert len(rows) == 95
    assert sum(float(r["area_m2"]) for r in rows) == approx(115.82248263888901)
    m = meshio.read(tmp_path / "hex-cut.vtk")
    assert all(block.type == "quad" for block in m.cells)
    assert len(m.points) == 380
    for arg in ("t=0", "x=inf", "y=NaN", "xyz", "z= ", "x=no"):
        with pytest.raises(ValueError):
            plane.parse(arg)
    for args in (["--mode", "flow", "--vtk", str(out)], ["--mode", "solid"]):
        with pytest.raises(SystemExit):
            cli.main(["box", "--cut", "y=1", *args])
