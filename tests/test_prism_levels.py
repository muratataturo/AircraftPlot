"""Independent checks for the matched-wall comparison and its reference convention."""

import json
import struct
from pathlib import Path

import pytest

from scripts import prism_levels as levels

BASE = Path(__file__).resolve().parents[1] / "examples/volume/prisms"


def test_volume_orientation_and_arity():
    head = struct.pack("<8s32s4I", b"AEROTET1", bytes(32), 4, 1, 4, 1)
    x = struct.pack("<12d", 1, 2, 3, 2, 2, 3, 1, 4, 3, 1, 2, 6)

    def mesh(end):
        return head + x + struct.pack("<4I", 0, 1, *end) + bytes(48)

    assert levels.solid_volume(mesh((2, 3)), 1) == 1
    with pytest.raises(ValueError, match="Inverted"):
        levels.solid_volume(mesh((3, 2)), 1)
    with pytest.raises(ValueError, match="Wrong reference"):
        levels.solid_volume(mesh((2, 3))[:-1], 1)


def test_pitch_moment_shift():
    s = {
        "momentCenterM": [4, 1, 3],
        "full": {"CMy": 1, "CFx": 2, "CFz": 3},
        "refLengthM": 4,
    }
    assert levels.moment_y(s, [0, 0, 0]) == -0.5
    assert levels.moment_y(s, [4, 1, 3]) == 1


def test_matched_inputs_and_totals():
    rows, raw = levels.table(BASE)
    assert raw == (BASE / "levels.csv").read_bytes()
    first, second = rows[:2]
    assert first["design"] == second["design"] == "box"
    assert first["dynamicPa"] == second["dynamicPa"]
    assert first["solidM3"] == pytest.approx(214.3092, abs=0.0001)
    assert second["deltaCL"] == pytest.approx(0.13366332, abs=1e-7)
    assert second["volumeChangePct"] < -8
    for row in rows:
        source = BASE / row["id"]
        original = json.loads((source / "coupling.json").read_bytes())
        assert not original["coupled"]
        assert original["steps"][0]["CL"] == pytest.approx(row["CL"])
        assert row["minJ"] > 0
        assert row["logRho"] <= -9
        assert row["residual"] <= 1e-7
