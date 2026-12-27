"""Validate the controlled refinement before sharing it with the browser."""

import csv
import io
from math import isclose, isfinite

from . import airframe_web as web

OUT = web.PRISMS / "refined"
CASES = web.CASES[3:]
ORDERS = web.TYPES[:2]


def span_metrics(d):
    return {
        key: {
            "peakMm": d[key]["peakMm"],
            "strainEnergyJ": d[key]["stats"]["strainEnergyJ"],
            **{metric: web.score(d["rows"], key, "y", metric) for metric in ("FzN", "MxNm")},
        }
        for key in ORDERS
    }


def check_case(root, name):
    if name not in CASES:
        raise ValueError("Unknown refinement")
    d = web.read(root / (name + ".json"))
    parent = web.check_case(web.OUT, name)
    before = parent["mesh"]
    mesh = d["mesh"]
    transfer = d["transfer"]
    pairs = transfer["baseline"]
    after = transfer["refined"]
    start = transfer["original"]
    ref4 = d["tet4"]
    check = ref4["check"]
    if not (
        d["schema"] == "airframe-refinement/1"
        and d["id"] == name
        and all(
            d[k] == parent[k]
            for k in (
                "source",
                "ja",
                "en",
                "coupledT4",
                "geometry",
                "loads",
                "solver",
                "flow",
                "youngGPa",
                "poisson",
            )
        )
        and transfer["mode"] == "short"
        and transfer["parentSHA256"] == web.digest((web.OUT / (name + ".json")).read_bytes())
        and mesh["tetrahedra"] == 8 * before["tetrahedra"]
        and mesh["vertices"] == before["nodes"] < mesh["nodes"] <= 500000
        and mesh["faces"] == 4 * before["faces"]
        and all(before[k] == mesh[k] for k in ("low", "high", "fixedLow", "fixedHigh"))
        and ref4["stats"]["fixedNodes"] == before["clamped"]
        and ref4["stats"]["freeNodes"] == mesh["vertices"] - before["clamped"]
        and 0 < ref4["stats"]["minJ"] <= ref4["stats"]["maxJ"]
        and ref4["stats"]["relative"] <= 2e-8
        and check["relativePhysical"] < 1e-6
        and check["internalMaxN"] < 0.001
        and max(map(abs, check["imbalance"].values())) < 0.2
        and 0 <= transfer["maxVolumeRatioError"] < 1e-7
        and 0 <= transfer["restrictedLoadMaxN"] < 1e-8
        and isclose(
            transfer["restrictedWorkJ"],
            transfer["parentWorkJ"],
            abs_tol=1e-8,
            rel_tol=1e-11,
        )
        and isclose(
            transfer["parentWorkJ"],
            parent["tet10"]["stats"]["forceDotUJ"],
            abs_tol=1e-6,
            rel_tol=1e-9,
        )
        and isclose(after["volumeM3"], start["volumeM3"], rel_tol=1e-10)
        and isclose(start["volumeM3"], parent["tet4"]["stats"]["meshVolume"], rel_tol=1e-9)
        and pairs == span_metrics(parent)
    ):
        raise ValueError("Mesh, supports, baseline or applied work changed")
    for key in ORDERS:
        if not (
            0 < transfer[key]["relativeL2"] < 1
            and isfinite(transfer[key]["peakChangeMm"])
            and abs(pairs[key]["peakMm"] - d[key]["peakMm"]) <= transfer[key]["peakChangeMm"] + 1e-8
        ):
            raise ValueError("Invalid displacement comparison")
    for left, right in zip(parent["rows"], d["rows"], strict=True):
        if not all(
            left[k] == right[k] for k in ("axis", "side", "stationM", "fraction")
        ) or not isclose(left["tet4"]["areaM2"], right["tet4"]["areaM2"], rel_tol=1e-8):
            raise ValueError("Material section area or position changed")
        for key in web.COMPONENTS[:3]:
            if abs(left["tet10"]["external"][key] - right["tet10"]["external"][key]) > 1e-5:
                raise ValueError("Clipped surface force changed")
    return web.checked_fields(root, d)


def table(studies):
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(
        [
            "case",
            "nodes_per_tet",
            "mesh",
            "elements",
            "nodes",
            "E_GPa",
            "peak_mm",
            "strain_energy_J",
            "Fz_gap_pct",
            "Mx_gap_pct",
            "L2_change_vs_fine_pct",
            "max_nodal_change_mm",
            "max_force_restriction_gap_N",
            "coarse_work_J",
            "transferred_work_J",
        ]
    )
    for d in studies:
        t = d["transfer"]
        for key in ORDERS:
            for label, metrics in (
                ("original", t["baseline"]),
                ("refined", span_metrics(d)),
            ):
                new = label == "refined"
                field = metrics[key]
                m = d["mesh"] if new else web.read(web.OUT / (d["id"] + ".json"))["mesh"]
                writer.writerow(
                    [
                        d["id"],
                        4 if key == "tet4" else 10,
                        label,
                        m["tetrahedra"],
                        m["vertices" if key == "tet4" else "nodes"],
                        d["youngGPa"],
                        field["peakMm"],
                        field["strainEnergyJ"],
                        field["FzN"],
                        field["MxNm"],
                        100 * t[key]["relativeL2"] if new else "",
                        t[key]["peakChangeMm"] if new else "",
                        t["restrictedLoadMaxN"],
                        t["parentWorkJ"],
                        t["restrictedWorkJ"],
                    ]
                )
    return out.getvalue().encode("utf-8")


def publish(root, dest, generated):
    studies = [check_case(root, n) for n in CASES]
    web.write_assets(root, dest, generated, studies, "refinement-index.json")
    (dest / "comparison.csv").write_bytes(table(studies))
