"""Shared illustrative heat-transfer cases, in browser and CSV order.

Tuple fields are resolution, exterior film coefficient (W/m²/K), maximum
step (s) and the multiplier of nominal pack-to-solid contact UA.
"""

SAMPLES = [(n, h, 5, 1) for n in (24, 32, 48) for h in (25, 20, 30)]
SAMPLES += [(24, 25, 2.5, 1), (24, 25, 5, 0.5), (24, 25, 5, 1.5)]
WEAK = (24, 25, 5, 0.5)
ORDER = [WEAK] + [s for s in SAMPLES if s != WEAK]
