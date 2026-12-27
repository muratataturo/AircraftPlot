"""NASA X-57 load profile and a transparent sizing exercise.

Source for numerical schedule and architecture
https://ntrs.nasa.gov/citations/20260009425 (Table 1, SI §S1 and Table S1).
Use the tabulated per-cell powers, even where their sum differs from the
summary estimate. Do not infer raw cell telemetry or scale to fit that total.
"""

from . import study

SOURCE = "https://ntrs.nasa.gov/citations/20260009425"
PAPER = "https://ntrs.nasa.gov/api/citations/20260009425/downloads/X57paper_final.pdf"
SUPPLEMENT = "https://ntrs.nasa.gov/api/citations/20260009425/downloads/SI_final.pdf"
SERIES = 128
PARALLEL = 20
PACKS = 2
CELLS = SERIES * PARALLEL * PACKS

# Unique identifiers, seconds and W per cell in the two-pack reference.
LOAD = (
    ("taxi-out", 600, 2.15),
    ("check", 120, 0),
    ("runup", 30, 25.76),
    ("hold", 60, 0),
    ("takeoff", 100, 25.76),
    ("climb", 540, 25.76),
    ("cruise", 300, 19.32),
    ("descent", 450, 12.88),
    ("approach", 180, 0),
    ("go-around", 90, 25.76),
    ("pattern", 90, 19.32),
    ("final", 180, 0),
    ("rollout", 60, 3.22),
    ("taxi-in", 600, 2.15),
)


def scenario(reserve=20, *, ambient=25, objective="mass"):
    """Hold the aircraft load fixed as the number of cells changes."""
    inputs = {
        "profile": "manual",
        "cooldownMin": 0,
        "cellAh": 3,
        "cellV": 3.6,
        "cellCp": 1100,
        "lowBusV": 320,
        "highBusV": 538,
        # Study assumptions below. The paper fits a different thermal model.
        "fullV": 4.2,
        "cellGrams": 46,
        "cellMl": 16.6,
        "overheadPct": 40,
        "initialC": ambient,
        "cellMohm": 12,
        "cellUA": 0.08,
        "cellAmps": 15,
        "maxCellC": 50,
        "budgetKg": 415,
        "budgetL": 230,
        "maxParallel": 100,
        "reservePct": reserve,
        "objective": objective,
        "coupling": "off",
    }
    stages = [
        {"minutes": dt / 60, "powerKw": watts * CELLS / 1000, "ambientC": ambient}
        for name, dt, watts in LOAD
    ]
    return study(inputs, stages)
