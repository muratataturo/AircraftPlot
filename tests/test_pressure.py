"""Check the NTF 197 force/pressure joins and cuts of full-span viscous solutions."""

import csv
import gzip
import io
import json
import math
from hashlib import sha256

import numpy as np
import pytest

from scripts import benchmark_pressure as benchmark
from scripts import pressure_web as web
from scripts import verify_pressure as check

p = web.pressure
folder = web.SRC.parent / "pressure"


@pytest.fixture(scope="module")
def data():
    return web.collect(folder)


def test_coordinates_and_independent_tunnel_repeats(data):
    all_runs = web.observed(folder)
    assert sorted(r["run"] for r in all_runs["records"]) == [44, 51, 53]
    assert sum(len(r["points"]) for r in all_runs["records"]) == 57
    assert all_runs["sources"] == {benchmark.BASE + k: v for k, v in benchmark.DIGEST.items()}
    assert len(data["layout"]) == 9
    for item, (_, wbl, c) in zip(data["layout"], p.LAYOUT, strict=True):
        assert item["y"] == pytest.approx(wbl * 0.0254)
        assert item["nominalChord"] == pytest.approx(c * 0.0254)
    for rec in all_runs["records"]:
        for row in rec["points"]:
            assert len(row["cp"]) == 230 and row["cp"].count(None) == 5
            assert all(-5 < x < 3 for x in row["cp"] if x is not None)
    r = p.match(data["records"], "lift", 0.5)
    assert [(w["run"], w["lo"], w["hi"]) for w in r["weights"]] == [
        (44, 410, 411),
        (51, 563, 564),
        (53, 589, 590),
    ]
    assert r["reference"]["lift"] == pytest.approx(0.5)
    assert r["weights"][0]["weight"] == pytest.approx(
        (0.5 - 0.486730) / (0.521095 - 0.486730), abs=1e-5
    )
    at2 = p.match(data["records"], "alpha", 2.0)
    assert [w["run"] for w in at2["weights"]] == [44]
    with pytest.raises(ValueError):
        p.match(data["records"], "alpha", 5.0)


def test_exact_pressure_point_is_not_averaged_with_neighbors(data):
    r = data["records"][1]
    point = r["points"][2]
    mix = p.match([r], "lift", point["lift"])
    assert mix["weights"][0]["weight"] == 0
    assert mix["weights"][0]["lo"] == mix["weights"][0]["hi"] == point["point"]
    assert mix["taps"] == [point["cp"]]
    assert p.bracket(r["points"], "alpha", 2) is None
    for key, val in [("lift", float("nan")), ("pitch", 0)]:
        with pytest.raises(ValueError):
            p.bracket(r["points"], key, val)
    with pytest.raises(ValueError):
        p.bracket(list(reversed(r["points"])), "lift", 0.5)


def test_compare_published_coefficients_and_tabs(data, tmp_path):
    web.publish(folder, tmp_path / "web", generated=tmp_path)
    desc = json.loads((tmp_path / "pressure-index.json").read_bytes())
    out = (tmp_path / "web" / desc["file"]).read_bytes()
    assert len(out) == desc["bytes"] and sha256(out).hexdigest() == desc["sha256"]
    assert json.loads(out) == data
    found = {c["level"]: c for c in data["cases"] if c["selected"]}
    assert set(found) == {k for k in web.CELLS if (web.SRC / k).is_dir()}
    assert found["222"]["lift"]["all"]["mae"] == pytest.approx(0.049206394191)
    assert found["131"]["lift"]["all"]["mae"] == pytest.approx(0.06751531038)
    assert found["131"]["alpha"]["all"]["rms"] == pytest.approx(0.11139588697)
    for case in data["cases"]:
        assert case["q1"]["n"] == 218
        assert case["q1"]["max"] < 0.001 and case["maxMirror"] < 1e-5
        for which in ("alpha", "lift"):
            m = case[which]
            avg = [sum(z) / len(z) if None not in z else None for z in zip(*m["taps"], strict=True)]
            dif = [
                a - b
                for a, b in zip(case["computed"], avg, strict=True)
                if a is not None and b is not None
            ]
            assert len(dif) == m["all"]["n"] == 213
            assert m["all"]["rms"] == pytest.approx(math.sqrt(sum(x * x for x in dif) / len(dif)))
            assert m["all"]["mae"] == pytest.approx(sum(map(abs, dif)) / len(dif))
    rows = list(csv.DictReader(io.StringIO((tmp_path / "web/taps.csv").read_text())))
    assert len(rows) == len(data["cases"]) * 230 * 2
    assert sum(r["status"] == "missing" for r in rows) == len(data["cases"]) * 5 * 2
    assert sum(r["status"] == "edge" for r in rows) == len(data["cases"]) * 12 * 2
    assert all(bool(r["error"]) == (r["status"] == "compared") for r in rows)


def test_full_span_projection_survives_float32_and_reversed_cells(data):
    for r in data["cases"]:
        if not r["selected"]:
            continue
        blob = web.wall(folder, r)
        n, m = np.frombuffer(blob, dtype="<u4", count=2).tolist()
        coords = np.frombuffer(blob, dtype="<f4", count=n * 4, offset=8).reshape(n, 4).astype(float)
        xyz, cp = coords[:, :3], coords[:, 3]
        quad = np.frombuffer(blob, dtype="<u4", count=m * 4, offset=8 + n * 16).reshape(m, 4)
        for side in (1, -1):
            arr = [p.section(xyz, quad[::-1, ::-1], cp, side * s["y"]) for s in data["layout"]]
            predicted = p.sample(data["layout"], arr)
            diffs = [a - b for a, b in zip(predicted, r["computed"], strict=True) if a is not None]
            assert len(diffs) == 218
            assert max(map(abs, diffs)) < 0.0001
        other, residual = check.alt_sample(data["layout"], r["profiles"], xyz, quad, cp)
        assert residual < 1e-10
        assert (
            max(abs(a - b) for a, b in zip(other, r["bilinear"], strict=True) if a is not None)
            < 0.0001
        )


def test_two_intersections_recover_an_affine_field_and_reject_disconnected_walls():
    shape = np.array([[0, 0], [0.35, 0.09], [0.7, 0.06], [1.0, 0], [0.5, -0.1]])
    xyz = np.array([[x, y, z] for y in (-1, 1) for x, z in shape])
    cp = 2 * xyz[:, 0] + 0.4 * xyz[:, 1] + 1.3 * xyz[:, 2] - 0.7
    q = np.array([[i, (i + 1) % 5, (i + 1) % 5 + 5, i + 5] for i in range(5)])
    section = p.section(xyz, q, cp, 0.2)
    assert p.prediction(section["lower"], 0) is None
    assert p.prediction(section["upper"], 1) is None
    targets = [
        (0.2, 0.2, "lower"),
        (0.4, 0.2, "upper"),
        (0.6, 0.2, "lower"),
        (0.9, 0.2, "upper"),
    ]
    result, res = check.inverse(xyz, q, cp, targets)
    assert res < 1e-12
    assert result == pytest.approx([p.prediction(section[s], x) for x, y, s in targets])
    assert result[0] == pytest.approx(0.4 + 0.08 - 1.3 * 0.04 - 0.7)
    for grid, y in ((q[:-1], 0), (q, 1), (q, 2)):
        with pytest.raises(ValueError):
            p.section(xyz, grid, cp, y)
    with pytest.raises(ValueError):
        p.section(
            np.vstack((xyz, xyz + np.array([0, 0, 1]))),
            np.vstack((q, q + 10)),
            np.tile(cp, 2),
            0,
        )
    with pytest.raises(ValueError):
        check.inverse(xyz, q, cp, [(1.01, 0, "upper")])


def test_modified_observations_and_mesh_do_not_get_published(tmp_path, data):
    path = tmp_path / "observations.json.gz"
    path.write_bytes(gzip.compress(b"{}"))
    with pytest.raises(ValueError):
        web.observed(tmp_path)
    item = data["cases"][0]
    (tmp_path / (item["wall"]["file"] + ".gz")).write_bytes(gzip.compress(bytes(8)))
    with pytest.raises(ValueError):
        web.wall(tmp_path, item)
    with pytest.raises(ValueError):
        web.compare({**item, "bilinear": item["bilinear"][:-1]}, data["layout"], data["records"])


def test_ames_repeated_coordinates_keep_both_readings_and_one_weight(data):
    all_runs = web.observed(folder, ames=True)
    assert [(r["run"], len(r["points"])) for r in all_runs["records"]] == [
        (126, 21),
        (130, 13),
        (133, 13),
    ]
    assert all_runs["sources"] == {benchmark.BASE + k: v for k, v in benchmark.AMES_DIGEST.items()}
    assert len(web.slots(all_runs)) == 230
    for rec in all_runs["records"]:
        for row in rec["points"]:
            assert len(row["cp"]) == 230
            assert all(-5 < x < 3 for x in row["cp"])
            assert len({i for i, _, _ in row["duplicates"]}) == 15
            for i, a, b in row["duplicates"]:
                assert row["cp"][i] == pytest.approx((a + b) / 2)
    group = data["ames"]
    assert [len(r["points"]) for r in group["records"]] == [7, 6, 6]
    assert [w["run"] for w in p.match(group["records"], "alpha", 2)["weights"]] == [126]
    for case in group["cases"]:
        assert case["q1"]["n"] == 218
        for which in ("lift", "alpha"):
            assert case[which]["all"]["n"] == 218
            assert len(case[which]["weights"]) in (1, 3)


def test_shared_taps_are_exact_pairs_and_the_gap_is_independently_recomputed(data):
    pair = data["pairs"]
    assert len({tuple(s) for s in pair}) == len(pair) == 209
    assert [127, 128] in pair
    coords = [
        [(s["eta"], t["side"], t["x"]) for s in d["layout"] for t in s["taps"]]
        for d in (data, data["ames"])
    ]
    assert all(coords[0][i] == coords[1][j] for i, j in pair)
    assert coords[0][127] == (0.502, "upper", 0.01)
    rows = list(csv.DictReader((folder / "shared.csv").read_text().splitlines()))
    assert len(rows) == len(data["cases"]) * 2 * 209
    for a, b in zip(data["cases"], data["ames"]["cases"], strict=True):
        for mode in ("alpha", "lift"):
            stats = a[mode]["shared"]
            sample = [
                r
                for r in rows
                if r["matched"] == mode
                and r["level"] == a["level"]
                and int(r["index"]) == a["point"]["index"]
            ]
            assert [[int(r["ntfSlot"]), int(r["amesSlot"])] for r in sample] == pair
            for d, key, k in ((a, "NTF", 0), (b, "Ames", 1)):
                mean = np.mean([[row[s[k]] for s in pair] for row in d[mode]["taps"]], axis=0)
                assert [float(r[key]) for r in sample] == pytest.approx(mean)
            for key, kind, lhs, rhs in (
                ("ntf", "CFD_NTF", "CFD", "NTF"),
                ("ames", "CFD_Ames", "CFD", "Ames"),
                ("spread", "Ames_NTF", "Ames", "NTF"),
            ):
                diff = np.array([float(r[lhs]) - float(r[rhs]) for r in sample])
                assert [float(r[kind]) for r in sample] == pytest.approx(diff)
                assert stats[key] == pytest.approx(
                    {
                        "n": 209,
                        "mae": abs(diff).mean(),
                        "rms": np.sqrt((diff**2).mean()),
                        "max": max(abs(diff)),
                        "medianAbsolute": np.median(abs(diff)),
                        "bias": diff.mean(),
                    }
                )
    selected = next(a for a in data["cases"] if a["selected"] and a["level"] == "131")
    assert selected["lift"]["shared"]["spread"]["max"] == pytest.approx(0.72641646954)


def test_facility_join_rejects_misaligned_points(data):
    group = data["ames"]
    item, *tail = group["cases"]
    changed = list(item["computed"])
    changed[128] += 0.25
    for mismatch in ({"level": "stale"}, {"computed": changed}):
        with pytest.raises(ValueError):
            web.join(data, {**group, "cases": [{**item, **mismatch}, *tail]})
    with pytest.raises(ValueError):
        web.slots({"layout": group["layout"] * 2})
    with pytest.raises(ValueError):
        benchmark.tunnel(folder, 0)


def test_strip_area_exact_for_affine_pressure_and_rejects_extrapolation():
    u = [(x, 3 * x - 2) for x in (0.04, 0.1, 0.7, 0.9)]
    l = [(x, 4 * x - 1) for x in (0.02, 0.15, 0.23, 0.6, 0.85)]
    for a, b in [(0.04, 0.85), (0.1, 0.23), (0.282, 0.283)]:
        # lower minus upper = x + 1
        area, gap = p.strip_load(u[::-1], l, a, b)
        assert area == pytest.approx(b - a + (b * b - a * a) / 2)
        assert gap == pytest.approx(0.6)
    assert p.integrate_trace(u, 0.04, 0.1)[1] == pytest.approx(0.06)
    for a, b in [(0, 0.5), (0.04, 0.91), (0.7, 0.7), (0.7, 0.05), (0.1, float("nan"))]:
        with pytest.raises(ValueError):
            p.strip_load(u, l, a, b)
    for bad in (u[:1], u + u[:1], u + [(0.8, float("inf"))]):
        with pytest.raises(ValueError):
            p.strip_load(bad, l)


def test_pressure_strip_tabulation_and_dense_off_grid_reconstruction(data):
    rows = list(web.strip_rows(data))
    assert len(rows) == len(data["cases"]) * 2 * 9
    assert web.csv_bytes(rows) == (folder / "strips.csv").read_bytes()
    for x0, x1 in ((0.04, 0.85), (0.16, 0.32), (0.74, 0.79)):
        for r in web.strip_rows(data, x0, x1):
            entry = next(
                c
                for c in data["cases"]
                if c["level"] == r["level"] and c["point"]["index"] == r["index"]
            )
            i = next(j for j, s in enumerate(data["layout"]) if s["eta"] == r["eta"])
            panel = entry["profiles"][i]
            u, l = (np.array(panel[k]) for k in ("upper", "lower"))
            x = np.unique(np.clip(np.r_[x0, x1, u[:, 0], l[:, 0]], x0, x1))
            dp = np.interp(x, l[:, 0], l[:, 2]) - np.interp(x, u[:, 0], u[:, 2])
            integral = np.sum(np.diff(x) * (dp[1:] + dp[:-1]) * 0.5)
            assert r["cutCFD"] == pytest.approx(integral, abs=1e-12)
            assert r["tapMinusCut"] == pytest.approx(r["tapCFD"] - integral, abs=1e-12)
    mid = next(
        r
        for r in rows
        if r["level"] == "131" and r["index"] == 2 and r["matched"] == "lift" and r["eta"] == 0.502
    )
    assert mid["cutCFD"] == pytest.approx(0.476672, abs=1e-6)
    assert mid["tapMinusCut"] == pytest.approx(0.047495, abs=1e-6)


def test_paraview_3d_pressure_taps_retain_source_coordinates(data, tmp_path):
    import xml.etree.ElementTree as ET

    from scripts import package_pressure as vtk

    links = ET.fromstring(vtk.BLOCKS).findall(".//DataSet")
    assert [v.attrib["file"] for v in links] == ["wall.vtu", "taps.vtu"]
    for a, b in zip(data["cases"], data["ames"]["cases"], strict=True):
        if not a["selected"]:
            continue
        w = vtk.wall(folder, a)
        cloud = vtk.probes(data, a, b)
        vtk.checked_vtu(tmp_path / "wall.vtu", w)
        vtk.checked_vtu(tmp_path / "taps.vtu", cloud)
        assert cloud.points.shape == (209, 3)
        fields = cloud.point_data
        xyz = cloud.points
        assert len(set(fields["NTF_slot"])) == len(set(fields["Ames_slot"])) == 209
        assert set(fields["Upper"]) == {0, 1}
        assert np.all(xyz[:, 1] > 0)
        for panel, s in zip(a["profiles"], data["layout"], strict=True):
            mask = fields["eta"] == s["eta"]
            assert np.all(xyz[mask, 1] == s["y"])
            assert (xyz[mask, 0] - panel["le"]) / panel["chord"] == pytest.approx(
                fields["x_over_c"][mask]
            )
        for mode in ("CL", "alpha"):
            assert fields[f"Cp_CFD_minus_NTF_{mode}"] - fields[
                f"Cp_CFD_minus_Ames_{mode}"
            ] == pytest.approx(fields[f"Cp_Ames_minus_NTF_{mode}"])
        if a["level"] == "131":
            i = np.argmax(abs(fields["Cp_Ames_minus_NTF_CL"]))
            assert fields["NTF_slot"][i] == 127 and fields["Ames_slot"][i] == 128
            assert xyz[i, 1] == pytest.approx(581.148 * 0.0254)
            assert fields["Cp_CFD"][i] == pytest.approx(-0.494974073013)


def test_tunnel_download_rejects_changed_content_without_installing_it(tmp_path, monkeypatch):
    target = tmp_path / "downloads"
    seen = []

    def fake(url, timeout):
        seen.append(url)
        return io.BytesIO(b"test")

    monkeypatch.setattr(benchmark, "urlopen", fake)
    with pytest.raises(ValueError):
        benchmark.fetch_observations(target)
    assert len(seen) == 1 and seen[0].startswith(benchmark.BASE)
    assert not target.exists()
    monkeypatch.setattr(benchmark, "DIGEST", {"2014/10/a.csv": sha256(b"test").hexdigest()})
    monkeypatch.setattr(benchmark, "AMES_DIGEST", {"2012/06/b.csv": sha256(b"test").hexdigest()})
    benchmark.fetch_observations(target)
    assert {p.name for p in target.iterdir()} == {"a.csv", "b.csv"}
    with pytest.raises(FileExistsError):
        benchmark.fetch_observations(target)
