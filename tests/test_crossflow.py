"""Unit checks for full-span DPW5 solves independent of an external SU2 executable."""

import csv
import importlib
import math
from hashlib import sha256
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]
PACKAGE = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
v = importlib.import_module(PACKAGE + ".creative.volume")
grid = importlib.import_module(v.__name__ + ".rans.grid")
surface = importlib.import_module(v.__name__ + ".surface")
DATA = ROOT / "examples/volume/cycle"


def solvers():
    pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    return importlib.import_module(v.__name__ + ".rans.solution")


def test_half_configuration_rejects_crossflow():
    for options in (
        {"sideslip": 1},
        {"full": 1},
        {"full": True, "sideslip": 11},
        {"full": True, "sideslip": math.nan},
        {"sideslip": False},
    ):
        with pytest.raises(ValueError):
            grid.configuration(**options)
    for beta in (-10, 0, 10):
        cfg = grid.configuration(full=True, sideslip=beta)
        assert "MARKER_SYM" not in cfg and "REF_AREA= 383.6895552" in cfg
        assert "SIDESLIP_ANGLE= " + str(float(beta)) in cfg


def test_join_and_orient_two_hexes():
    np = pytest.importorskip("numpy")
    points = np.array(
        [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
        float,
    )
    faces = np.array(
        [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [3, 2, 6, 7], [1, 5, 6, 2], [0, 3, 7, 4]]
    )
    markers = np.array([9, 18, 1, 10, 18, 18])
    half = grid.Grid(points, faces, markers, np.arange(8)[None, :])
    full = grid.full_span(half)
    assert full.full and len(full.xyz) == 12 and len(full.hexes) == 2 and len(full.quad) == 10
    assert len(full.body) == 4
    assert set(full.hexes[0]) & set(full.hexes[1]) == {0, 1, 4, 5}
    report = grid.grid_report(full)
    assert report["centrePlaneNodes"] == 4 and report["minGaussRatio"] == pytest.approx(1)
    assert report["minVolumeM3"] == pytest.approx(1)
    assert report["lowOrNegativeCornerCells"] == 0
    with pytest.raises(ValueError):
        grid.full_span(full)
    markers[2] = 14
    with pytest.raises(ValueError, match="centre-plane"):
        grid.full_span(half)


def test_full_configuration_and_history_are_checked_together(tmp_path, monkeypatch):
    solution = solvers()
    mesh = b"fixture"
    monkeypatch.setitem(grid.MESHES, "full-fixture", sha256(mesh).hexdigest())
    (tmp_path / "fluid.su2").write_bytes(mesh)
    cfg = tmp_path / "wing.cfg"
    cfg.write_text(grid.configuration())
    with pytest.raises(ValueError, match="boundary"):
        solution.options(tmp_path)
    cfg.write_text(grid.configuration(full=True, sideslip=-3))
    params = solution.options(tmp_path)
    assert params["sideslip"] == -3 and params["full"]
    path = tmp_path / "history.csv"

    def history(vary=None, names=solution.FULL_COMPONENTS):
        with path.open("w", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["Inner_Iter", "rms[Rho]", "rms[nu]", *names])
            for i in range(100):
                writer.writerow(
                    [i, -9, -10, *[0.05 + (0.01 * i if k == vary else 0) for k in names]]
                )

    history()
    result = solution.status(path)
    assert result["settled"] and "half" not in result
    assert result["full"]["CSF"] == 0.05
    for name in ("CSF", "CFy", "CMx", "CMz"):
        history(name)
        assert not solution.status(path)["settled"]
    history(names=solution.COMPONENTS)
    with pytest.raises(ValueError, match="columns"):
        solution.status(path)


def test_pressure_must_explicitly_identify_the_full_domain():
    profile = {
        "schema": "aero-traction/1",
        "method": "jst-sa",
        "solver": "SU2 RANS",
        "logNu": -9,
        "reynolds": 5e6,
        "logRho": -9,
        "iterations": 500,
        "cells": 1200,
        "cp": [0.1] * 3,
        "vectors": [0, 1, 2, 3, 4, 5, 6, 0.01, 2],
        "mach": 0.85,
        "angle": 3,
        "sideslip": 0,
        "dynamicPa": 2034,
    }
    surface.check_pressure(profile, 3)
    for beta in (-10, -3, 0, 3, 10):
        surface.check_pressure(dict(profile, domain="full", sideslip=beta), 3)
    for change in (
        {"sideslip": -3},
        {"domain": "half"},
        {"domain": None},
        {"domain": "full", "sideslip": 11},
        {"domain": "full", "sideslip": True},
        {"domain": "full", "sideslip": float("inf")},
    ):
        with pytest.raises(ValueError):
            surface.check_pressure({**profile, **change}, 3)


def test_side_force_and_rolling_moment_are_not_mirrored():
    solution = solvers()
    import numpy as np

    coupling = importlib.import_module(v.__name__ + ".rans.coupling")
    x = np.array([[0.0, -1, 0], [1, -1, 0], [1, 1, 0], [0, 1, 0]])
    q = np.array([[0, 1, 2, 3]])
    p = np.array([[1.0, 2, 3], [1, 2, 3], [1, 2, 1], [1, 2, 1]])
    shear = np.array([[1.0, 0, 0]] * 4)
    audit = {}
    a, b = map(math.radians, (5, 3))
    coupling.transfer((x, q, p, shear, np.ones((4, 3))), x[coupling.split(x, q)], 5, audit, 3)
    forces = audit["projection"]["pressure"]["full"]
    assert forces["CFy"] == pytest.approx(8 / grid.AREA)
    drag = 4 * math.cos(a) + 8 * math.sin(a)
    assert forces["CSF"] == pytest.approx((8 * math.cos(b) - drag * math.sin(b)) / grid.AREA)
    assert forces["CD"] == pytest.approx((drag * math.cos(b) + 8 * math.sin(b)) / grid.AREA)
    assert forces["CL"] == pytest.approx((8 * math.cos(a) - 4 * math.sin(a)) / grid.AREA)
    assert forces["CMx"] == pytest.approx((-4 + 8 * grid.ORIGIN[2]) / (grid.AREA * grid.CHORD))
    assert solution.components(x, p, 5).shape == (8,)


@pytest.mark.parametrize("eta", [0, 0.03, 0.25, 0.5, 0.93, 0.999])
@pytest.mark.parametrize("degrees", [-22, 0, 73])
def test_tet4_section_recovers_rigid_rotation_and_translation(eta, degrees):
    np = pytest.importorskip("numpy")
    sections = importlib.import_module(v.__name__ + ".sections")
    x = np.array(
        [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
        float,
    )
    t = np.array(
        [[0, 1, 2, 6], [0, 2, 3, 6], [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6], [0, 5, 1, 6]]
    )
    a = math.radians(degrees)
    rot = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
    u = (x - 0.5) @ (rot - np.eye(3)).T + [0.006, 0, 0.01]
    r = sections.section(x, u, t, eta)
    assert r["areaM2"] == pytest.approx(1, abs=1e-13)
    assert r["zMm"] == pytest.approx(10, abs=1e-10)
    assert r["twistDeg"] == pytest.approx(degrees, abs=1e-11)
    assert r["fitRmsMm"] < 1e-10
    with pytest.raises(ValueError, match="crosses"):
        sections.section(x, u, t, 1.1)


def test_integrate_linear_field_on_a_slanted_tetrahedron():
    np = pytest.importorskip("numpy")
    sections = importlib.import_module(v.__name__ + ".sections")
    x = np.array([[0, 0, 0], [2, 0, 0], [0, 2, 0], [0, 0, 4]], float)
    u = np.zeros_like(x)
    u[:, 2] = 0.2 * x[:, 2] + 0.1 * x[:, 0] + 0.01 * x[:, 1]
    t = np.array([[0, 1, 2, 3]])
    section = sections.section(x, u, t, 1.0)
    assert section["areaM2"] == pytest.approx(1)
    assert section["zMm"] == pytest.approx(1000 * (0.2 * 2 / 3 + 0.1 / 3 + 0.01))
    # Var(x), Var(z), Cov(x,z) are 1/18, 4/18 and -1/18 on the triangle.
    assert section["twistDeg"] == pytest.approx(math.degrees(math.atan2(0.1, 5.7)))
    assert section["fitRmsMm"] > 0


def records(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def test_cycle_summary_reproduces_all_accepted_states_and_work():
    directory = DATA
    summary = records(directory / "comparison.csv")
    path = records(directory / "steps.csv")
    verify = records(directory / "checks.csv")
    assert [int(r["increments"]) for r in summary] == [4, 8, 12, 16, 24, 32]
    assert len(path) == len(verify) == 192
    gaps = []
    for row in summary:
        n = int(row["increments"])
        u = [r for r in path if int(r["increments"]) == n]
        a = [r for r in verify if int(r["increments"]) == n]
        assert len(u) == len(a) == 2 * n
        factor = distance = work = diss = 0.0
        for i, (step, check) in enumerate(zip(u, a, strict=True), 1):
            assert float(step["step"]) == int(check["step"]) == i
            assert len(bytes.fromhex(step["sha256"])) == 32
            value = float(step["loadFactor"])
            assert value == min(i, 2 * n - i) / n == float(check["factor"])
            disp = float(check["referenceDotDispJ"])
            work += (disp - distance) * (factor + value) / 2
            distance, factor = disp, value
            assert work == pytest.approx(float(check["externalWorkJ"]))
            assert float(step["relative"]) <= 1e-6 and float(step["minJ"]) > 0
            assert float(check["stressRelL2"]) < 1e-7
            assert float(check["forceRelL2"]) < 1.05e-6
            assert float(check["maxPlasticVolumeError"]) <= 1e-9
            assert float(check["tipOrBodyPeakMm"]) == pytest.approx(float(step["maxDispMm"]))
            assert float(check["storedJ"]) == pytest.approx(float(step["strainEnergyJ"]))
            assert float(check["dissipatedJ"]) == pytest.approx(float(step["dissipatedJ"]))
            assert float(step["dissipatedJ"]) >= diss
            diss = float(step["dissipatedJ"])
        assert row["residualMm"] == u[-1]["maxDispMm"] and row["atLoadMm"] == u[n - 1]["maxDispMm"]
        assert float(row["maxForceRelL2"]) == max(float(c["forceRelL2"]) for c in a)
        assert float(row["maxStressRelL2"]) == max(float(c["stressRelL2"]) for c in a)
        gap = 100 * (work / (float(row["storedJ"]) + diss) - 1)
        assert float(row["workGapPct"]) == pytest.approx(gap, abs=1e-9)
        gaps.append(abs(gap))
    assert gaps[0] > 4 and gaps[-1] < 0.15 and gaps == sorted(gaps, reverse=True)
    assert float(summary[0]["residualMm"]) == pytest.approx(209.31395947)
    assert float(summary[-1]["residualMm"]) < float(summary[0]["residualMm"])
