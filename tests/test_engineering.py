"""Independent checks of the coupled and individual engineering models."""

import csv
import importlib
import json
import math
from pathlib import Path

import pytest

PACKAGE = "iaea" if (Path(__file__).parents[1] / "iaea").exists() else "aircraftplot"
creative = importlib.import_module(PACKAGE + ".creative")
e = importlib.import_module(creative.__name__ + ".engineering")
cli = importlib.import_module(e.__name__ + ".__main__")
heat = importlib.import_module(e.__name__ + ".thermal")
mechanics = importlib.import_module(e.__name__ + ".structure")
plastic = importlib.import_module(e.__name__ + ".plasticity")
battery = importlib.import_module(e.__name__ + ".battery")


def solve(key="evlift", modules=None, **settings):
    return e.run(creative.design(key), e.study(settings), modules)


def test_module_selection_and_partial_flight_domains():
    d = creative.design("evlift")
    o = creative.analyze(d)
    out = solve(modules="thermal")
    assert set(out) == {"settings", "mission", "thermal"}
    legs = out["mission"]["legs"]
    assert [x["kind"] for x in legs] == ["hoverOut", "cruise", "hoverIn", "cooldown"]
    assert legs[0]["minutes"] + legs[2]["minutes"] == d["minutes"]
    assert out["mission"]["energyKwh"] == pytest.approx(o["inputKwh"])
    assert out["mission"]["peakKw"] == pytest.approx(o["hoverKw"])
    assert "thermal" not in solve(modules="plasticity")
    assert solve("new-helo")["structure"]["state"] == "noWing"
    assert solve("new-helo")["plasticity"]["coupon"]["peakMpa"] > 0
    assert solve("new-sail")["thermal"]["state"] == "unpowered"
    assert solve("box")["battery"]["state"] == "fuel"
    assert solve("freya", profile="electric")["battery"]["state"] == "ok"
    failed = e.run(creative.design("evlift", speed=1500))
    for k in ("battery", "thermal", "mission"):
        assert failed[k]["state"] == "domain"
    assert failed["structure"]["state"] == "ok"
    assert solve(profile="manual")["thermal"]["state"] == "empty"
    assert solve("solar")["mission"]["energyKwh"] == pytest.approx(
        creative.analyze(creative.design("solar"))["dailyKwh"] / 24
    )


@pytest.mark.parametrize(
    "invalid",
    [
        {"gLoad": True},
        {"elements": 4.4},
        {"distribution": "bad"},
        {"gLoad": math.inf},
        {"cellV": math.nan},
        {"cellMohm": -1},
        {"corePct": 100},
        {"unused": 5},
        {"maxParallel": 1e8},
    ],
)
def test_invalid_settings(invalid):
    with pytest.raises(ValueError):
        e.study(invalid)


def test_custom_segments_and_invalid_schema():
    seg = {"powerKw": 2, "minutes": 60, "ambientC": 10}
    for raw in [[{}], [seg | {"minutes": 0}], [seg | {"ambientC": "n/a"}], [seg] * 33]:
        with pytest.raises(ValueError):
            e.study({}, raw)
    for raw in [{}, [], {"schema": "aero-study/2", "settings": {}, "segments": []}]:
        with pytest.raises(ValueError):
            e.run(creative.design(), raw)
    with pytest.raises(ValueError):
        e.run(creative.design(), modules=["other"])
    duty = e.run(creative.design("new-blimp"), e.study({"profile": "manual"}, [seg, seg]))
    assert duty["mission"]["energyKwh"] == 4
    assert duty["thermal"]["state"] == "ok"
    with pytest.raises(ValueError):
        e.run(creative.design(), modules="structure", fixed_kg=1000)


def test_two_temperatures_match_independent_energy_and_equilibrium():
    # Adiabatic network, no generation. U is conserved; temperature
    # difference decays with G * (1/C1 + 1/C2).
    modes = heat.thermal_modes(80, 20, -20, 0, 3000, 1200, 10, 0)
    for t in (0, 0.000001, 60, 1440):
        a, b = [heat.temperature_at(m, t) for m in modes]
        assert 3000 * a + 1200 * b == pytest.approx(3000 * 80 + 1200 * 20)
        assert a - b == pytest.approx(60 * math.exp(-t * 10 * (1 / 3000 + 1 / 1200)))
    # At steady state case excess = Q/UA and core-case gap = Q/G.
    steady = heat.thermal_modes(0, 10, 20, 500, 1500, 2500, 25, 10)
    assert [heat.temperature_at(m, 1e6) for m in steady] == pytest.approx([90, 70])
    assert heat.lumped_step(10, 40, 500, 1000, 0, 60) == pytest.approx(40)
    assert heat.lumped_step(10, 40, 500, 1000, 50, 20) == pytest.approx(50 - 40 / math.e)
    # A hot shell continues heating the core briefly after load removal.
    transient = heat.thermal_modes(35, 80, 20, 0, 1500, 2500, 25, 10)
    peak = heat.extreme_time(transient[0])
    assert peak > 0
    assert heat.temperature_at(transient[0], peak) > max(
        heat.temperature_at(transient[0], peak + delta) for delta in (-1, 1)
    )


def test_energy_conservation_custom_duty_and_step_invariance():
    seg = {"minutes": 20, "powerKw": 3.5, "ambientC": 24}
    cfg = {
        "profile": "manual",
        "coolingW": 0,
        "lossPct": 12,
        "cooldownMin": 0,
        "thermalKg": 10,
        "specificHeat": 900,
        "corePct": 40,
    }
    d = creative.design()
    a = e.run(d, e.study(cfg, [seg]), "thermal")["thermal"]
    b = e.run(d, e.study(cfg, [seg | {"minutes": 5}] * 4), "thermal")["thermal"]
    end = a["trace"][-1]
    assert a["endC"] == pytest.approx(b["endC"])
    assert abs(a["rejectedKwh"]) < 1e-10
    assert (end["coreC"] - 25) * 3600 + (end["caseC"] - 25) * 5400 == pytest.approx(
        3500 * 0.12 * 1200
    )
    cooled = solve(coolingW=240)["thermal"]
    assert cooled["generatedKwh"] == pytest.approx(solve()["mission"]["energyKwh"] * 0.015)
    assert max(x["coreC"] for x in cooled["trace"]) == cooled["peakC"]
    assert all(
        a["minute"] <= b["minute"]
        for a, b in zip(cooled["trace"][:-1], cooled["trace"][1:], strict=True)
    )


@pytest.mark.parametrize("count", [4, 16, 64, 96])
def test_beam_static_equilibrium_and_closed_form_uniform_case(count):
    d = creative.design("evlift", taper=1)
    c = e.study({"elements": count, "distribution": "uniform", "wallMm": 5, "gLoad": 2})
    result = e.run(d, c, "structure")["structure"]
    length = d["span"] / 2
    chord = d["area"] / d["span"]
    b, h, t = chord * 0.4, chord * 0.14, 0.005
    inertia = (b * h**3 - (b - 2 * t) * (h - 2 * t) ** 3) / 12
    kg = (b * h - (b - 2 * t) * (h - 2 * t)) * d["span"] * 2700
    assert result["rootIM4"] == pytest.approx(inertia)
    assert result["beamKg"] == pytest.approx(kg)
    force = d["mass"] * 9.80665
    assert result["shearKn"] * 1000 == pytest.approx(force)
    assert result["rootKnm"] * 1000 == pytest.approx(force * length / 2)
    assert result["peakMpa"] == pytest.approx(force * length / 2 * h / 2 / inertia / 1e6)
    assert len(result["trace"]) == count + 1
    assert result["tipMm"] / 1000 == pytest.approx(
        force * length**3 / (8 * 70e9 * inertia), rel=1e-7
    )
    assert result["strainEnergyJ"] == pytest.approx(
        force**2 * length**3 / (40 * 70e9 * inertia), rel=0.002
    )
    for row in result["trace"]:
        x = row["xM"]
        exact = (
            force
            / length
            * x
            * x
            * (6 * length**2 - 4 * length * x + x * x)
            / (24 * 70e9 * inertia)
        )
        assert row["deflectionMm"] * 0.001 == pytest.approx(exact, rel=1e-6)


def test_elliptical_centroid_point_load_superposition_and_weight_relief():
    d = creative.design("box", taper=1)
    c = {"elements": 96, "distribution": "ellipse"}
    a = e.run(d, e.study(c), "structure")["structure"]
    b = e.run(d, e.study(c | {"podKg": 200, "podPct": 62.5}), "structure")["structure"]
    L = d["span"] / 2
    assert a["panelCount"] == 2
    assert a["rootKnm"] / a["liftKn"] / L == pytest.approx(4 / (3 * math.pi), rel=1e-5)
    force = 200 * 9.80665
    x = 0.625 * L
    assert a["rootKnm"] - b["rootKnm"] == pytest.approx(force * x / 1000)
    assert (a["tipMm"] - b["tipMm"]) / 1000 == pytest.approx(
        force * x * x * (3 * L - x) / (6 * 70e9 * a["rootIM4"]), rel=1e-7
    )
    r = e.run(d, e.study({"selfWeight": "on"}), "structure")["structure"]
    assert r["shearKn"] * 4000 == pytest.approx((d["mass"] - a["beamKg"]) * 9.80665)
    assert solve("solar", wallMm=50)["structure"]["state"] == "section"
    assert solve("solar", podKg=6)["structure"]["state"] == "pod"
    assert solve(gLoad=0)["structure"]["tipMm"] == 0


def test_bilinear_yield_residual_and_reversal():
    c = solve(modules="plasticity")["plasticity"]["coupon"]
    plastic_strain = (70000 * 0.008 - 280) / (70000 + 1000)
    assert c["residualPct"] == pytest.approx(100 * plastic_strain)
    assert c["peakMpa"] == pytest.approx(280 + 1000 * plastic_strain)
    assert c["trace"][-1]["stressMpa"] == pytest.approx(0, abs=1e-9)
    reverse = solve(reversal="reverse")["plasticity"]["coupon"]
    assert reverse["residualPct"] < 0 and reverse["accumPct"] > c["accumPct"]
    assert all(q["accumPct"] >= abs(q["plasticPct"]) - 1e-10 for q in reverse["trace"])
    assert solve(strainPct=0.1)["plasticity"]["coupon"]["residualPct"] == 0
    perfect = solve(hardeningGpa=0)["plasticity"]["coupon"]
    assert perfect["peakMpa"] == pytest.approx(280)
    assert perfect["residualPct"] == pytest.approx(0.4)


def test_fiber_section_elastic_limit_cyclic_plasticity_and_cutoff():
    a = solve("box")
    elastic = a["plasticity"]["section"]
    beam = a["structure"]
    assert elastic["peakMpa"] == pytest.approx(beam["peakMpa"])
    assert elastic["yieldedPct"] == 0
    assert elastic["residualCurvature"] == pytest.approx(0, abs=1e-11)
    assert elastic["trace"][20]["curvature"] == pytest.approx(
        beam["trace"][beam["critical"]]["curvature"]
    )
    b = solve("box", momentScale=1.5)["plasticity"]["section"]
    assert 0 < b["yieldedPct"] < 100
    assert b["residualMpa"] < 0 and b["residualCurvature"] > 0
    assert b["equilibriumErrorKnm"] < 1e-6
    assert b["trace"][-1]["momentKnm"] == pytest.approx(0, abs=1e-6)
    for x, y in zip(b["residual"], reversed(b["residual"]), strict=True):
        assert x["stressMpa"] == pytest.approx(-y["stressMpa"])
    r = solve("box", momentScale=1.5, reversal="reverse")["plasticity"]["section"]
    assert r["residualCurvature"] < 0 and r["equilibriumErrorKnm"] < 1e-6
    failed = solve("box", momentScale=5, hardeningGpa=0)["plasticity"]["section"]
    assert failed["state"] == "cutoff" and "residualCurvature" not in failed


@pytest.mark.parametrize("objective", ["mass", "loss"])
@pytest.mark.parametrize("resistance", [0, 15])
def test_integer_optimum_against_independent_exhaustive_enumeration(objective, resistance):
    # A deliberately small design space with voltage, heat and packaging constraints.
    d = creative.design("evlift")
    seg = {"powerKw": 1.1, "minutes": 12, "ambientC": 25}
    s = e.study(
        {
            "profile": "manual",
            "objective": objective,
            "cellMohm": resistance,
            "lowBusV": 24,
            "highBusV": 55,
            "budgetKg": 7,
            "budgetL": 2.4,
            "maxParallel": 15,
            "cooldownMin": 0,
            "maxCellC": 39,
            "cellUA": 0.2,
        },
        [seg],
    )
    r = e.run(d, s, "battery")
    c = r["settings"]
    valid = []
    for series in range(1, 18):
        for parallel in range(1, 16):
            n = series * parallel
            if n * 0.0875 > 7 or n * 0.03125 > 2.4 or series * 4.2 > 55:
                continue
            ohms = resistance / 1000
            power = 1100 / n
            if 3.6**2 < 4 * ohms * power:
                continue
            amps = (
                (3.6 - math.sqrt(3.6**2 - 4 * ohms * power)) / (2 * ohms) if ohms else power / 3.6
            )
            if amps > 25 or (3.6 - ohms * amps) * series < 24 or amps * 0.2 > 4.5 * 0.8:
                continue
            heat_w = amps * amps * ohms
            temperature = 25 + heat_w / 0.2 * (1 - math.exp(-720 * 0.2 / 70))
            if temperature <= 39:
                valid.append((n, n * heat_w * 0.2 / 1000, series, parallel))
    pack = r["battery"]
    assert len(valid) == pack["feasible"] > 0
    assert sum(row["maxParallel"] - row["minParallel"] + 1 for row in pack["candidates"]) == len(
        valid
    )
    best = pack["best"]
    expected = min(valid, key=lambda x: (x[1], x[0], x[2])) if objective == "loss" else min(valid)
    assert (best["cells"], best["lossKwh"], best["series"], best["parallel"]) == pytest.approx(
        expected
    )
    assert best["peakA"] <= c["cellAmps"]
    assert best["endSoc"] >= c["reservePct"]
    assert best["peakC"] <= c["maxCellC"]


def test_pack_energy_power_heat_and_integer_bounds():
    study = solve()
    p = study["battery"]
    x = p["best"]
    assert p["checks"] < p["space"] / 10 and p["feasible"] > 1
    assert x["nominalKwh"] * (1 - x["endSoc"] / 100) == pytest.approx(
        study["mission"]["energyKwh"] + x["lossKwh"]
    )
    assert x["series"] * x["parallel"] == x["cells"]
    for row in x["trace"]:
        leg = study["mission"]["legs"][row["leg"]]
        assert row["busA"] * row["busV"] * 0.001 == pytest.approx(leg["powerKw"])
        assert row["lossKw"] == pytest.approx(row["cellA"] ** 2 * 0.012 * x["cells"] / 1000)
    assert x["kg"] > creative.analyze(creative.design("evlift"))["storeKg"]
    assert battery.discharge_current(5000, 3, 1) == -1
    assert battery.discharge_current(0, 3, 1) == 0
    assert battery.discharge_current(21, 3, 0) == 7
    assert solve(lowBusV=900)["battery"]["state"] == "bus"
    assert solve(cellV=5)["battery"]["state"] == "cell"
    for options in (
        {"maxCellC": 10},
        {"budgetL": 0.002},
        {"cellAmps": 0.1},
        {"budgetKg": 20},
        {"maxParallel": 1},
    ):
        result = solve(**options)["battery"]
        assert result["state"] == "infeasible" and "best" not in result
        assert sum(result["rejected"].values()) == result["last"] - result["first"] + 1
    cold = solve(initialC=5, maxCellC=17, ambientShift=20)
    assert cold["battery"]["state"] == "infeasible"
    assert cold["battery"]["rejected"]["temperature"] > 0


def test_mass_coupling_recomputes_demand_and_secondary_outputs():
    d = creative.design("evlift")
    report = e.run(d, fixed_kg=2700)
    resize = report["resize"]
    assert resize["state"] == "ok" and len(resize["trace"]) > 1
    assert resize["grossKg"] == pytest.approx(2700 + resize["packKg"])
    current = d | {"mass": resize["grossKg"]}
    check = e.run(current, e.study(report["settings"] | {"coupling": "off"}))
    assert check["battery"]["best"]["kg"] == resize["packKg"]
    assert check["thermal"]["peakC"] == pytest.approx(resize["peakCoreC"])
    assert check["structure"]["peakMpa"] == pytest.approx(resize["peakMpa"])
    assert resize["energyKwh"] != report["mission"]["energyKwh"]
    failure = e.run(d, e.study({"budgetKg": 5}), fixed_kg=3400)["resize"]
    assert failure["state"] == "infeasible" and "grossKg" not in failure
    assert e.run(d, e.study({"objective": "loss"}), fixed_kg=3400)["resize"]["state"] == "mode"


def test_all_templates_and_research_cases_are_finite():
    for k, r in creative.catalog().items():
        if r["origin"] not in ("studies", "new"):
            continue
        d = creative.design(k)
        e.study(e.defaults(d))
        result = e.run(d)
        assert set(result) == {"settings", *e.MODULES}
        json.dumps(result, allow_nan=False)


def test_cli_round_trip_recomputes_untrusted_results(tmp_path):
    source = tmp_path / "input.json"
    output = tmp_path / "out.json"
    table = tmp_path / "out.csv"
    cli.main(
        [
            "evlift",
            "--design",
            "minutes=2",
            "--set",
            "gLoad=1.3",
            "--fixed-kg",
            "2600",
            "--save",
            str(source),
        ]
    )
    data = json.loads(source.read_text())
    data["analysis"]["thermal"]["peakC"] = 123456
    source.write_text(json.dumps(data))
    cli.main(["--read", str(source), "--save", str(output), "--csv", str(table)])
    doc = json.loads(output.read_text())
    assert doc["design"]["minutes"] == 2 and doc["engineering"]["settings"]["fixedKg"] == 2600
    assert doc["analysis"]["thermal"]["peakC"] != 123456
    assert doc["analysis"]["settings"]["gLoad"] == 1.3
    with table.open(encoding="utf-8-sig") as f:
        assert {"thermal", "structure", "section", "pack", "resize"} <= {
            r["table"] for r in csv.DictReader(f)
        }
    with pytest.raises(SystemExit):
        cli.main(["--read", str(source), "--set", "cellV=nan"])


def test_free_and_restrained_thermal_strain_and_elastic_solution():
    s = solve("solar", modules="restraint", coolingW=0.025, ambientShift=10)
    assert set(s) == {"settings", "mission", "thermal", "restraint"}
    r = s["restraint"]
    assert r["state"] == "ok"
    assert r["peakMpa"] == pytest.approx((s["thermal"]["peakC"] - 25) * 23e-6 * 70000)
    assert r["trace"][r["peakIndex"]]["stressMpa"] == pytest.approx(-r["peakMpa"])
    free = solve("solar", modules="restraint", restraintPct=0)["restraint"]
    assert free["peakMpa"] == free["endMpa"] == 0
    assert all(x["totalMicro"] == x["freeMicro"] for x in free["trace"])
    partial = solve("solar", modules="restraint", restraintPct=50, thermalNode="case")
    for x, y in zip(partial["restraint"]["trace"], partial["thermal"]["trace"], strict=True):
        assert x["tempC"] == y["caseC"]
        assert x["totalMicro"] == pytest.approx(0.5 * x["freeMicro"])
        assert x["stressMpa"] == pytest.approx(-70000 * x["freeMicro"] * 0.5e-6)


def test_thermal_yield_reversal_and_limiting_strain():
    model = importlib.import_module(e.__name__ + ".restraint")
    c = e.BASE | {
        "initialC": 20,
        "alphaMicro": 20,
        "youngGpa": 100,
        "yieldMpa": 100,
        "hardeningGpa": 0,
    }
    path = [20, 120, 20, -30, 20]
    q = {"state": "ok", "trace": [{"minute": i, "coreC": t, "leg": 0} for i, t in enumerate(path)]}
    out = model.restrained_member(q, c)
    assert [row["stressMpa"] for row in out["trace"]] == pytest.approx(
        [0, -100, 100, 100, 0], abs=1e-9
    )
    assert out["accumulatedPct"] == pytest.approx(0.2)
    q["trace"][-1]["coreC"] = 3000
    assert model.restrained_member(q, c) == {"state": "thermalRange"}
    assert solve("new-gyro", modules="restraint")["restraint"]["state"] == "domain"


def test_engineering_comparisons_and_selection(tmp_path):
    batch = importlib.import_module(e.__name__ + ".batch")
    path = tmp_path / "collection.csv"
    cli.main(["--batch", str(path), "--source", "studies", "--set", "gLoad=2"])
    with path.open(encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 18
    assert all(r["origin"] == "studies" for r in rows)
    box = next(r for r in rows if r["id"] == "box")
    assert float(box["structure_peakMpa"]) == pytest.approx(
        solve("box", gLoad=2)["structure"]["peakMpa"]
    )
    assert box["battery_state"] == "fuel" and box["battery_best_kg"] == ""
    assert box["restraint_state"] == "ok"
    cli.main(["box", "--module", "structure", "--explore", "table6", "--batch", str(path)])
    with path.open(encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 600
    assert {row["thermal_state"] for row in rows} == {""}
    assert len({row["design_taper"] for row in rows}) == 4
    assert all(row["structure_state"] == "ok" for row in rows)
    assert len(list(batch.batch_rows(modules=["structure"], source="new"))) == 28
    with pytest.raises(SystemExit):
        cli.main(["--batch", str(path), "--source", "new", "--set", "cellV=nan"])
    with pytest.raises(SystemExit):
        cli.main(["--segments", str(path), "--batch", str(path)])
    assert len(path.read_text().splitlines()) == 601


def test_engineering_survives_standard_design_roundtrip(tmp_path):
    design_cli = importlib.import_module(creative.__name__ + ".__main__")
    study_file, design_file, report_file = [
        tmp_path / name for name in ("from.json", "design.json", "report.json")
    ]
    cli.main(["evlift", "--set", "restraintPct=15", "--save", str(study_file)])
    payload = json.loads(study_file.read_text())
    payload["inspiration"] = "10.3390/aerospace13111060"
    payload["analysis"]["unknown_stale"] = True
    study_file.write_text(json.dumps(payload))
    design_cli.main(["--read", str(study_file), "--set", "minutes=2", "--save", str(design_file)])
    changed = json.loads(design_file.read_text())
    assert "analysis" not in changed and changed["engineering"] == payload["engineering"]
    cli.main(["--read", str(design_file), "--save", str(report_file)])
    doc = json.loads(report_file.read_text())
    assert doc["inspiration"] == payload["inspiration"]
    assert doc["analysis"]["settings"]["restraintPct"] == 15
    assert doc["analysis"]["mission"]["energyKwh"] > payload["analysis"]["mission"]["energyKwh"]


@pytest.mark.parametrize("name,profile", [("evlift", "aircraft"), ("freya", "electric")])
def test_adopting_closed_mass_preserves_coupled_solution(name, profile, tmp_path):
    revised = tmp_path / "applied.json"
    original = solve(name, profile=profile, coupling="on", fixedKg=2700)
    r = original["resize"]
    assert r["state"] == "ok"
    cli.main(
        [
            name,
            "--set",
            "profile=" + profile,
            "--fixed-kg",
            "2700",
            "--adopt",
            "--save",
            str(revised),
        ]
    )
    item = json.loads(revised.read_text())
    assert item["design"]["energy"] == "battery"
    assert item["design"]["mass"] == r["grossKg"]
    out = item["analysis"]
    assert "resize" not in out and out["settings"]["profile"] == "aircraft"
    assert out["battery"]["best"]["kg"] == r["packKg"]
    assert out["mission"]["energyKwh"] == pytest.approx(r["energyKwh"])
    assert out["structure"]["peakMpa"] == pytest.approx(r["peakMpa"])
    assert out["thermal"]["peakC"] == pytest.approx(r["peakCoreC"])
    with pytest.raises(SystemExit):
        cli.main(["box", "--adopt", "--save", str(revised)])


def test_insulated_stiff_contact_does_not_erase_weak_power():
    cc, cs = 0.22, 0.27
    watts, seconds = 1e-5, 86400
    modes = heat.thermal_modes(90, 0, 20, watts, cc, cs, 1e8, 0)
    a, b = (heat.temperature_at(m, seconds) for m in modes)
    assert cc * (a - 90) + cs * b == pytest.approx(watts * seconds, abs=1e-11)
    assert a - b == pytest.approx(watts * cs / (cc + cs) / 1e8, abs=1e-14)


def test_vtk_hollow_wing_coordinates_orientation_and_stress(tmp_path):
    d = creative.design("bwb")
    out = e.run(d, e.study({"elements": 8, "gLoad": 1.5}), modules="structure")
    b = out["structure"]
    grid = cli.beam_grid(d, b, out["settings"])
    points = grid["points"]
    assert len(grid["cells"]) == 32 and len(points) == 72
    for i, station in enumerate(b["trace"]):
        low, high = points[8 * i], points[8 * i + 2]
        assert low[6] == pytest.approx(-high[6])
        assert abs(low[6]) == pytest.approx(station["stressMpa"])
        assert low[5] * 1000 == pytest.approx(station["deflectionMm"])
        assert low[3] == pytest.approx(-station["slope"] * low[2])
        assert low[7] == pytest.approx(abs(low[6]) / out["settings"]["yieldMpa"])
        assert low[0] == pytest.approx(station["xM"])
    for cell in grid["cells"]:
        assert len(set(cell)) == 8
        a, f, g, h, p, _, _, _ = [points[i] for i in cell]
        assert (f[1] - a[1]) * (h[2] - a[2]) - (f[2] - a[2]) * (h[1] - a[1]) > 0
        assert a[0] == f[0] == g[0] == h[0] < p[0]
    target = tmp_path / "beam.vtk"
    cli.main(
        [
            "bwb",
            "--module",
            "thermal",
            "--set",
            "elements=8",
            "--set",
            "gLoad=1.5",
            "--vtk",
            str(target),
        ]
    )
    text = target.read_text()
    assert text == cli.vtk_text(grid)
    assert "POINTS 72 double" in text and "CELLS 32 288" in text
    assert "VECTORS displacement_m double" in text
    assert "SCALARS sigma_xx_MPa double" in text
    with pytest.raises(SystemExit):
        cli.main(["new-helo", "--vtk", str(target)])
    assert target.read_text() == text


@pytest.mark.parametrize("key", ["new-light", "evlift", "new-sail"])
def test_fixed_cruise_drag_power_and_no_implicit_resize(key):
    design = creative.design(key)
    base = solve(key, profile="electric", electricEta=82, accessoryKw=0.7)
    result = solve(
        key,
        profile="drag",
        cruiseCd=0.06125,
        electricEta=82,
        accessoryKw=0.7,
        coupling="on",
    )
    rho = creative.analyze(design)["rho"]
    drag = 0.5 * rho * design["speed"] ** 2 * design["area"] * 0.06125
    assert result["mission"]["battery"] is True
    assert result["resize"]["state"] == "mode"
    expected = drag * design["speed"] / 820 + 0.7
    cruise = []
    for leg, ref in zip(result["mission"]["legs"], base["mission"]["legs"], strict=True):
        if leg["kind"] == "cruise":
            cruise.append(leg)
            assert leg["powerKw"] == pytest.approx(expected, rel=1e-13)
            assert leg["minutes"] == ref["minutes"]
        else:
            assert leg == ref
    assert len(cruise) == 1
    assert solve("new-multi", profile="drag")["mission"]["state"] == "domain"
    for bad in (0, float("inf"), -0.5):
        with pytest.raises(ValueError):
            solve(key, profile="drag", cruiseCd=bad)
