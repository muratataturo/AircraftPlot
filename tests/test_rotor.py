"""Trace the current multirotor controls separately from the frozen v1.8 tables."""

import copy
import csv
import gzip
import importlib
import io
import json
import math
from hashlib import sha256
from pathlib import Path

import pytest

from scripts import rotor_web

ROOT = Path(__file__).parents[1]
PACKAGE = "iaea" if (ROOT / "iaea").exists() else "aircraftplot"
lib = importlib.import_module(PACKAGE + ".creative")
cli = importlib.import_module(lib.__name__ + ".__main__")
rotor = importlib.import_module(lib.__name__ + ".rotor")
eng = importlib.import_module(lib.__name__ + ".engineering")
loft = importlib.import_module(lib.__name__ + ".loft")


def test_updated_inputs_and_archived_catalog_have_stable_identity():
    raw = lib.catalog(archived=True)
    active = lib.catalog()
    assert list(raw) == list(active)
    assert {k for k in raw if raw[k] != active[k]} == set(rotor.REFERENCES)
    assert len(rotor.REFERENCES) == 13
    assert sum(raw[k]["layout"] == "light" for k in rotor.REFERENCES) == 10
    source = ROOT / "examples/volume/prisms/survey"
    saved = json.loads((source / "report.json").read_bytes())
    designs = [(k, lib.design(k, archived=True)) for k in raw]
    payload = json.dumps(designs, sort_keys=True, separators=(",", ":"), allow_nan=False)
    assert sha256(payload.encode()).hexdigest() == saved["catalogSHA256"]
    rows = csv.DictReader(
        gzip.decompress((source / "survey.csv.gz").read_bytes()).decode("utf-8-sig").splitlines()
    )
    for row in rows:
        if row["id"] in rotor.REFERENCES:
            assert row["layout"] == raw[row["id"]]["layout"]


def centroids(parts, tag):
    # Rendering batches group surfaces by part, material and side. Count the
    # connected components within each batch instead of counting draw calls.
    for part, material, _, xyz, triangles in parts:
        if part != tag or material != "accent":
            continue
        adj = {i: set() for i in triangles}
        for i in range(0, len(triangles), 3):
            group = triangles[i : i + 3]
            for vertex in group:
                adj[vertex].update(group)
        while adj:
            queue = {next(iter(adj))}
            nodes = []
            while queue:
                v = queue.pop()
                if v in adj:
                    queue.update(adj.pop(v))
                    nodes.append(v)
            yield tuple(sum(xyz[3 * v + j] for v in nodes) / len(nodes) for j in range(3))


def test_shaft_area_power_and_geometry():
    for key, spec in rotor.REFERENCES.items():
        d = lib.design(key)
        o = lib.analyze(d)
        assert d["mass"] == spec["grossKg"]
        assert d["layout"] == "multi" and d["drive"] == "rotor" and d["energy"] == "battery"
        assert o["hover"] and not o["wing"] and not o["fly"]
        assert d["rotors"] == 4 and d["engines"] == (8 if spec["coaxial"] else 4)
        assert math.isclose(d["diameter"], spec["diameterMm"] * 0.001)
        assert o["disk"] == pytest.approx(math.pi * d["diameter"] ** 2)
        assert d["area"] == pytest.approx(o["disk"], abs=1e-7)
        assert o["hoverKw"] * 1000 == pytest.approx(
            rotor.ideal_watts(d["mass"], spec["diameterMm"], o["rho"]) / rotor.BASELINE
        )
        assert lib.grade(lib.catalog()[key]) == "loaded"
        assert lib.reference(lib.catalog()[key]) == spec["url"]
        assert spec["url"].startswith("https://") and "dji.com/" in spec["url"]
        if "derivedWh" in spec:
            assert math.prod(spec["derivedWh"]) == pytest.approx(spec["eachWh"])
        parts = loft.surfaces(d, False)
        axes = list(centroids(parts, "engine"))
        assert len(axes) == 4
        hubs = list(centroids(parts, "propeller"))
        assert len(hubs) == d["engines"]
        assert all(math.isfinite(x) for p in parts for x in p[3])
        g = rotor.geometry(spec)
        assert g["hubDiagonalM"] / math.sqrt(2) >= 1.07 * d["diameter"] - 1e-9
        for x, y, _ in axes:
            assert math.hypot(x - d["length"] / 2, y) * 2 == pytest.approx(
                g["hubDiagonalM"], abs=2e-7
            )
            levels = {z for u, v, z in hubs if math.hypot(x - u, y - v) < 1e-8}
            assert len(levels) == (2 if spec["coaxial"] else 1)
    for v in (math.nan, float("inf"), True, -2, 0):
        with pytest.raises(ValueError):
            rotor.ideal_watts(v, 215)
        with pytest.raises(ValueError):
            rotor.ideal_watts(1, v)


def test_held_out_rows_never_train_their_own_model():
    study = rotor.study()
    assert study["scores"]["n"] == 10
    assert study["scores"]["baselineMin"]["maeMin"] == pytest.approx(18.944401316)
    assert study["scores"]["estimateMin"]["maeMin"] == pytest.approx(2.987440121)
    assert study["loadedScores"]["n"] == 3
    assert {r["condition"] for r in study["loaded"]} == {"load-1", "load-2"}
    for row in study["cases"] + study["loaded"]:
        key = row["id"]
        fit = study["models"][key]
        assert key not in fit["train"]
        assert len(fit["train"]) == (10 if row["publishedMin"] is None else 9)
        assert bool(row["publishedMin"] is None) == (row["errorPct"] is None)
        kg, area = row["massKg"], row["areaM2"]
        assert row["idealW"] == pytest.approx(math.sqrt((9.80665 * kg) ** 3 / (2 * 1.225 * area)))
        assert 0 < row["effectiveRatio"] < 1
    entries = copy.deepcopy(rotor.SOURCE["records"])
    t40 = next(r for r in entries if r["coaxial"])
    t40["hoverMin"] = 1
    t40["comparisons"][0][1] = 1
    alternate = rotor.study(entries)
    assert alternate["models"][t40["id"]] == study["models"][t40["id"]]
    assert alternate["loaded"][0]["estimateMin"] == study["loaded"][0]["estimateMin"]
    with pytest.raises(ValueError, match="Duplicate"):
        rotor.study(entries + [entries[0]])
    t40["hoverMin"] = 1200
    with pytest.raises(ValueError, match="ideal"):
        rotor.study(entries)


def test_portable_cli_json_and_csv(tmp_path):
    rotor.main([str(tmp_path)])
    report = json.loads((tmp_path / "hover.json").read_bytes())
    assert report == rotor.study()
    table = list(csv.DictReader(io.StringIO((tmp_path / "hover.csv").read_text("utf-8-sig"))))
    assert len(table) == 16
    assert sum(not r["publishedMin"] for r in table) == 3
    assert all(r["id"] not in r["fitIDs"] for r in table)
    key = "w78723066"
    for archived in (True, False):
        path = tmp_path / "file.json"
        cli.main([key, "--save", str(path)] + (["--archived"] if archived else []))
        data = json.loads(path.read_bytes())
        assert data["design"] == lib.design(key, archived=archived)
        assert (data.get("snapshot") == "v1.8") == archived
        assert ("dji.com" in data["source"]) != archived
        cli.main(["--read", str(path), "--save", str(path)])
        assert json.loads(path.read_bytes())["design"] == data["design"]


def test_hypothetical_cell_scaling_and_thermal_selection():
    data = json.loads((ROOT / "examples/rotor/packs.json").read_bytes())
    rotor_web.check_packs(lib, data)
    assert sum(r["packs"]["standard"]["feasible"] == 0 for r in data["cases"]) == 7
    assert all(c["packs"]["compact"]["feasible"] for c in data["cases"])
    d = lib.design("w80798339")
    packs = [eng.run(d, eng.study(cfg), ["battery"]) for cfg in rotor.pack_options().values()]
    regular, compact = packs
    assert regular["battery"]["state"] == "infeasible"
    assert regular["battery"]["minimum"]["kg"] == pytest.approx(0.35)
    assert compact["battery"]["best"]["kg"] == pytest.approx(0.05)
    a, b = [p["settings"] for p in packs]
    assert a["cellAh"] / a["cellGrams"] == pytest.approx(b["cellAh"] / b["cellGrams"])
    assert a["cellMohm"] * a["cellAh"] == pytest.approx(b["cellMohm"] * b["cellAh"])
    assert b["cellUA"] / a["cellUA"] == pytest.approx((1 / 7) ** (2 / 3))
    p = next(r for r in data["cases"] if r["id"] == "w80798339")["packs"]["compact"]
    p["trace"][60][1] = 0
    with pytest.raises(ValueError, match="Thermal history"):
        rotor_web.check_packs(lib, data)
