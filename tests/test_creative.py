"""Reference checks for the source-backed labs in both packages."""

import csv
import importlib
import json
import math
import struct
from collections import Counter
from pathlib import Path

import pytest

PACKAGE = "iaea" if (Path(__file__).parents[1] / "iaea").exists() else "aircraftplot"
c = importlib.import_module(PACKAGE + ".creative")
cli = importlib.import_module(c.__name__ + ".__main__")
loft = importlib.import_module(c.__name__ + ".loft")
glb = importlib.import_module(c.__name__ + ".glb").glb


@pytest.mark.parametrize("key", ["box", "bwb", "evlift", "solar", "freya"])
def test_published_example_matches_live_calculation(key):
    path = Path(__file__).parents[1] / "examples" / (key + ".json")
    saved = json.loads(path.read_text(encoding="utf8"))
    current = cli.report(key)
    assert saved.pop("metrics") == pytest.approx(current.pop("metrics"), rel=1e-10)
    assert saved == current
    assert saved["origin"] == "studies"
    assert c.validate(saved["design"]) == c.design(key)


def test_snapshot_completeness_and_finite_results():
    catalog = c.catalog()
    assert Counter(r["origin"] for r in catalog.values()) == {
        "world": 11286,
        "haw": 63,
        "openap": 37,
        "faa": 388,
        "fast": 468,
        "studies": 18,
        "new": 28,
    }
    assert len({key.lower() for key in catalog}) == len(catalog)
    for k, r in catalog.items():
        assert k.isascii() and k.replace("-", "").replace("_", "").isalnum()
        d = c.design(k)
        assert c.validate(d) == d
        assert c.grade(r) in ("partial", "geometry", "loaded", "cruise", "studies", "new")
        if r["origin"] != "new":
            assert c.reference(r).startswith("https://")
        if r["origin"] == "world":
            if "propSource" in r:
                assert "dji.com/" in c.reference(r)
                assert c.reference(c.catalog(archived=True)[k]).endswith(str(r["rev"]))
            else:
                assert c.reference(r).endswith(str(r["rev"]))
        result = c.analyze(d)
        assert all(math.isfinite(v) for v in result.values() if v is not None), k
        if result["fly"]:
            assert result["drag"] > 0 and result["ld"] > 0
            assert result["drag"] * result["ld"] == pytest.approx(9.80665 * d["mass"])
        if r.get("pair"):
            c.analyze(c.design(k, **r["pair"]))


def test_conversion_and_missing_values_are_separate_from_scenarios():
    r = c.catalog()["w173462"]
    assert r["name"] == "Cessna 172"
    assert r["span"] == pytest.approx(10.9982)
    assert r["area"] == pytest.approx(16.16513)
    assert r["speed"] == pytest.approx(122 * 1.852 / 3.6)
    observation = cli.report("faa-a20n")
    assert "approach" in observation["observations"]
    assert "speed" not in observation["observations"]
    assert observation["design"]["speed"] > 0
    assert c.grade(c.catalog()["faa-a20n"]) in ("partial", "geometry")
    assert cli.spreadsheet("  =1+1") == "'  =1+1"
    assert cli.spreadsheet(-1) == -1


def test_inconsistent_observations_are_flagged_and_excluded():
    r = cli.report("w44693585")
    assert "mtow/below_empty" in r["omitted"]
    assert "mtow" not in r["observations"] and r["observations"]["empty"] == 380
    assert r["design"]["mass"] == 475
    assert "area/aspect" in cli.report("w595226")["omitted"]
    assert "gross/above_mtow" in cli.report("w11721")["omitted"]
    for key, record in c.catalog().items():
        assert record.get("gross", 0) <= record.get("mtow", math.inf)
        assert record.get("empty", 0) <= min(
            record.get("gross", math.inf), record.get("mtow", math.inf)
        )
        assert record.get("speed", 0) <= record.get("maximum", math.inf)
        if record.get("speed", 0) > 350:
            assert c.design(key)["speed"] == record["speed"]
            assert not c.analyze(c.design(key))["fly"]


def test_selected_bibliography():
    rows = json.loads((c.DATA / "papers.json").read_text())
    assert len(rows) == len({r[0] for r in rows}) == 1304
    for doi, name, year, layout, _, venue in rows:
        assert 2024 <= year <= 2026
        assert doi.startswith("10.") and len(name) > 8 and venue
        assert layout in c.PROFILES


def test_dry_air_in_lower_layers():
    rho, a = c.air(0)
    assert rho == pytest.approx(1.225, abs=0.00001)
    assert a == pytest.approx(340.294, abs=0.001)
    assert c.air(11000)[0] == pytest.approx(0.3648, abs=0.0001)
    assert c.air(20000)[0] == pytest.approx(0.08891, abs=0.0001)
    if PACKAGE == "iaea":
        atmosphere = importlib.import_module("iaea").atmosphere
        for h in (0, 1500, 6452, 11000, 15600, 20000):
            assert c.air(h)[0] == pytest.approx(atmosphere(h).density_kg_m3, rel=1e-7)


def test_clean_polar_and_induced_drag():
    for k, r in c.catalog().items():
        if r["origin"] != "openap":
            continue
        d = c.design(k)
        o = c.analyze(d)
        assert o["cd"] == pytest.approx(r["cd0"] + r["k"] * o["cl"] ** 2, abs=2e-9)
        assert k[3:] + ".yml" in c.reference(r)
    d = c.design("oa-a320")
    o = c.analyze(d)
    assert o["mach"] == pytest.approx(0.78)
    assert o["ld"] == pytest.approx(18.40266, rel=1e-5)
    m = c.analyze(d | {"speed": o["bestSpeed"]})
    assert m["di"] == pytest.approx(m["d0"])
    assert c.analyze(d | {"span": d["span"] * 1.5})["di"] == pytest.approx(o["di"] / 2.25)
    assert o["cruiseKwh"] == pytest.approx(o["drag"] * d["km"] / 3600 / d["eta"])


def test_nonlinear_outputs_and_out_of_scope():
    d = c.design("w173462", solver="line")
    a = c.analyze(d)
    assert 0.75 < a["lineE"] <= 1
    b = c.analyze(d | {"twist": -6.0, "taper": 0.25})
    assert 0 < b["lineE"] < 1 and a["lineE"] != b["lineE"]
    for update in ({"sweep": 16}, {"span": 3}, {"layout": "bwb"}):
        bad = c.analyze(d | update)
        assert bad["outOfLine"] and not bad["fly"] and "drag" not in bad
    for update in ({"speed": 1}, {"speed": 350}, {"area": 0.01}):
        bad = c.analyze(d | update)
        assert not bad["fly"] and "ld" not in bad
    assert "drag" not in c.analyze(c.design("w7045"))
    assert c.analyze(c.design("box", span=28))["wingKg"] is None


def test_research_calibration_and_independent_estimates():
    assert c.analyze(c.design("bwb"))["ld"] == pytest.approx(15.26, abs=0.001)
    heart = c.analyze(c.design("heart"))
    assert heart["glideKm"] == pytest.approx(16.9, abs=0.02)
    assert heart["cl"] == pytest.approx(0.8)
    freya = cli.report("freya")
    assert freya["reference"]["ld"] == 11.5
    assert freya["metrics"]["ld"] == pytest.approx(9.3465, abs=0.001)
    pv = c.analyze(c.design("solar"))
    assert pv["pvKwh"] == pytest.approx(1.56 * 0.75 * 0.23 * 5.71)
    assert pv["balanceKwh"] == pytest.approx(pv["pvKwh"] - pv["dailyKwh"])
    assert c.analyze(c.design("solar", sun=0))["balanceKwh"] < 0
    assert c.analyze(c.design("ttbw"))["gateSpan"] == pytest.approx(118 * 0.3048)
    for k in ("evquad", "evlift"):
        r = cli.report(k)
        assert r["metrics"]["hoverKw"] == pytest.approx(r["reference"]["hoverKw"], rel=0.015)


def test_rotary_glide_buoyancy_and_storage():
    d = c.design("new-helo")
    hover = c.analyze(d)
    assert hover["hover"] and not hover["fly"]
    assert c.analyze(d | {"diameter": d["diameter"] * 2})["shaftKw"] == pytest.approx(
        hover["shaftKw"] * 0.5
    )
    assert c.analyze(d | {"mass": d["mass"] * 2})["shaftKw"] == pytest.approx(
        hover["shaftKw"] * 2**1.5
    )
    lift = c.analyze(c.design("evlift"))
    assert lift["inputKwh"] == pytest.approx(lift["hoverKwh"] + lift["cruiseKwh"])
    assert lift["storeKg"] == pytest.approx(lift["inputKwh"] * 1000 / 400)
    assert "shaftKw" not in c.analyze(c.design("new-gyro"))
    assert "storeKg" not in c.analyze(c.design("new-sail"))
    gas = c.analyze(c.design("new-blimp", alt=0, volume=1000, mass=560))
    assert gas["buoyantKg"] == pytest.approx(1055.72, abs=0.2)
    assert gas["marginKg"] == pytest.approx(gas["buoyantKg"] - 560)
    liquid = c.analyze(c.design("lh2", energy="fuel"))
    h2 = c.analyze(c.design("lh2"))
    assert liquid["storeKg"] / h2["storeKg"] == pytest.approx(120 / 43)


def test_actual_box_grid_and_ideas():
    d = c.design("box")
    items = list(c.explore(d, "table6"))
    assert len(items) == 600
    assert len({(a["area"], a["span"], a["mass"], a["taper"]) for a in items}) == 600
    assert {a["area"] for a in items} == {55, 56.5, 58, 61, 64, 67}
    assert all(c.analyze(a)["wingKg"] for a in items)
    assert c.analyze(d)["wingKg"] == pytest.approx(3585.1229869, rel=1e-9)
    assert len(list(c.explore(d))) == 169
    ideas = list(c.explore(d, "ideas", seed=1))
    assert len(ideas) == 72 and ideas[0]["span"] == pytest.approx(27.528397288)
    assert ideas == list(c.explore(d, "ideas", seed=1))
    assert ideas != list(c.explore(d, "ideas", seed=2))
    assert len(list(c.explore(c.design("new-multi")))) == 25
    for mode, seed in [("grid", 0), ("ideas", 2**31), ("other", 4)]:
        with pytest.raises(ValueError):
            list(c.explore(d, mode, seed))


def test_mass_balance_never_mutates_the_baseline():
    d = c.design("electric")
    original = d.copy()
    fixed = 0.68 * d["mass"]
    result = c.balance(d, fixed, 0.8)
    assert d == original and result["state"] == "ok"
    assert result["mass"] == pytest.approx(99412.84, abs=0.01)
    assert fixed + result["storage"] == pytest.approx(result["mass"])
    assert c.analyze(d | {"mass": result["mass"]})["storeKg"] / 0.8 == pytest.approx(
        result["storage"]
    )
    assert c.balance(d, fixed, 0)["state"] == "input"
    assert c.balance(d | {"km": 25000}, fixed, 0.5)["state"] == "domain"
    assert c.balance(c.design("new-gyro"), 1000)["state"] == "unsupported"


@pytest.mark.parametrize(
    "field,value",
    [
        ("speed", True),
        ("mass", math.nan),
        ("area", -1),
        ("span", math.inf),
        ("engines", 2.4),
        ("rotors", 0),
        ("energy", "plasma"),
        ("layout", "prototype"),
    ],
)
def test_invalid_inputs(field, value):
    with pytest.raises(ValueError):
        c.analyze(c.design() | {field: value})


def test_all_primitive_families_have_finite_indexed_surfaces():
    for family in c.PROFILES:
        d = c.design("new-" + family)
        mesh = loft.surfaces(d)
        assert mesh
        for group, material, side, xyz, faces in mesh:
            assert group and material and side in (-1, 0, 1)
            assert len(xyz) % 3 == len(faces) % 3 == 0
            assert min(faces) >= 0 and max(faces) < len(xyz) // 3
            assert all(math.isfinite(n) for n in xyz)
        assert loft.surfaces(d, False)
    if PACKAGE == "aircraftplot":
        package = importlib.import_module(PACKAGE)
        assert "upper_wing" in package.concept("box").groups
        assert "arm" in package.concept("evlift").groups
        assert "panels" in package.concept("solar").groups


def test_portable_glb():
    data = glb(c.design("box"), "teal")
    magic, version, size, length, tag = struct.unpack_from("<4sIII4s", data)
    assert (magic, version, size, tag) == (b"glTF", 2, len(data), b"JSON")
    metadata = json.loads(data[20 : 20 + length])
    assert all(b["byteOffset"] % 4 == 0 for b in metadata["bufferViews"])
    assert "upper_wing" in {n["name"] for n in metadata["nodes"]}
    assert "uri" not in metadata["buffers"][0]
    assert len(data) == 28 + length + metadata["buffers"][0]["byteLength"]


def test_cli_exchange(tmp_path, capsys):
    a = tmp_path / "a.json"
    b = tmp_path / "b.json"
    mesh = tmp_path / "preview.glb"
    cli.main(["box", "--set", "span=24.05", "--save", str(a), "--glb", str(mesh)])
    assert mesh.read_bytes().startswith(b"glTF")
    contents = json.loads(a.read_text())
    assert contents["design"]["span"] == 24.05
    contents["metrics"] = {"wingKg": -4000}
    contents["name"] = "My design"
    contents["paint"] = "rose"
    contents["inspiration"] = "10.3390/aerospace13111060"
    a.write_text(json.dumps(contents))
    cli.main(["--read", str(a), "--save", str(b), "--balance", "21000", "--usable", ".9"])
    back = json.loads(b.read_text())
    assert back["name"] == "My design" and back["paint"] == "rose"
    assert back["inspiration"] == contents["inspiration"]
    assert back["metrics"]["wingKg"] > 0
    assert back["balance"]["state"] == "ok"
    table = tmp_path / "result.csv"
    cli.main(["box", "--explore", "table6", "--batch", str(table)])
    with table.open(encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 600 and float(rows[0]["source_span"]) == 26
    assert float(rows[0]["scenario_area"]) == 55
    cli.main(["--find", "airbus a320", "--source", "openap"])
    assert "oa-a320" in capsys.readouterr().out
    cli.main(["--papers", "box wing"])
    assert "10.3390/aerospace13111060" in capsys.readouterr().out
    cli.main(["--papers", "blended wing"])
    assert "https://doi.org/" in capsys.readouterr().out
    with pytest.raises(SystemExit):
        cli.main(["--set", "engines=2.25"])


def test_analyses_connect_citations_to_pages(capsys):
    from urllib.parse import parse_qs, urlsplit

    rows = json.loads((c.DATA / "analyses.json").read_bytes())
    assert len({r["id"] for r in rows}) == len({r["url"] for r in rows}) == len(rows) == 14
    assert {r["kind"] for r in rows} == {"input", "method", "measured"}
    for r in rows:
        q = parse_qs(r["query"], strict_parsing=True)
        assert q["study"][0] in {
            "s10",
            "gvt",
            "x57",
            "wake",
            "tunnel",
            "crm",
            "flutter",
            "euler",
            "pressure",
            "quadratic",
        }
        assert urlsplit(r["url"]).scheme == "https"
        assert r["layout"] in c.PROFILES
    cli.main(["--papers", "Schneider TET10"])
    qrow = capsys.readouterr().out.strip().split("\t")
    assert qrow[0] == "2022" and qrow[4].endswith("10.1145/3508372")
    assert qrow[5].endswith("/examples/?study=quadratic&eta=0.502&side=right&order=10")
    cli.main(["--papers", "DPW8 Ames"])
    info = capsys.readouterr().out.strip().split("\t")
    assert info[0] == "2026" and "workshop presentation" in info[3]
    assert info[5].endswith(
        "/examples/?study=pressure&tunnel=ames&level=131&point=2&match=lift&eta=0.502&tap=128&side=upper"
    )
    cli.main(["--papers", "pazy フラッター"])
    a = capsys.readouterr().out.strip().split("\t")
    assert len(a) == 6 and a[0] == "2026" and a[4].endswith("10.2514/1.J066240")
    assert a[5].endswith("/examples/?study=s10&s10=wind&chart=markers&trial=a10-v60&marker=26")
    cli.main(["--papers", "X-57 電池"])
    out = capsys.readouterr().out
    assert out.count("study=x57") == 1 and "20260009425" in out
