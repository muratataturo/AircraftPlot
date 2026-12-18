"""Build the optional local bibliography of recent conceptual aircraft research.

Use only public bibliographic facts from Crossref. No abstracts or papers.
The study exercises and their manually checked source tables are separate.
"""

import argparse
import html
import json
import re
import time
from collections import Counter
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / ("iaea" if (ROOT / "iaea").is_dir() else "aircraftplot") / "creative" / "data"
AS_OF = "2026-12-18"
QUERIES = [
    "blended wing body aircraft design",
    "flying wing design aerodynamic performance",
    "box wing configuration aircraft conceptual design",
    "truss braced wing aircraft aeroelasticity",
    "strut braced high aspect ratio wing aircraft design",
    "twin fuselage aerodynamic aircraft",
    "hydrogen powered aircraft conceptual design",
    "liquid hydrogen aircraft design performance",
    "battery electric aircraft design",
    "hybrid electric aircraft conceptual sizing",
    "distributed electric propulsion aircraft aerodynamics",
    "boundary layer ingestion aircraft design",
    "solar powered aircraft design",
    "high altitude pseudo satellite aircraft design",
    "eVTOL aircraft sizing design performance",
    "vertical take off landing aircraft battery design",
    "lift cruise eVTOL aerodynamic configuration",
    "tiltrotor aircraft conceptual design",
    "rotorcraft helicopter aerodynamic performance",
    "multirotor quadrotor hover performance design",
    "airship conceptual design aerodynamics",
    "glider sailplane wing design aerodynamics",
    "regional turboprop aircraft design optimization",
    "propeller aircraft conceptual design",
    "airliner aerodynamic shape optimization wing design",
    "commercial aircraft conceptual design",
    "folding wingtip aerodynamic design aircraft",
    "laminar flow aircraft wing design drag",
    "canard configuration aircraft aerodynamics",
    "amphibious seaplane aircraft design",
    "aircraft multidisciplinary design optimization conceptual",
    "aircraft aerodynamic performance drag polar",
    "morphing wing aerodynamic performance aircraft",
    "航空機 概念設計 空力 最適化",
    "電動航空機 機体 設計",
]
RULES = [
    ("box", r"box[- ]?wing|joined[- ]wing|prandtlplane"),
    ("bwb", r"blended[- ]wing|hybrid[- ]wing[- ]body|flying[- ]wing|\bBWB\b|翼胴一体|全翼機"),
    ("twin", r"twin[- ]fuselage|dual[- ]fuselage|double[- ]fuselage"),
    ("truss", r"truss[- ]braced|\bTTBW\b"),
    ("brace", r"strut[- ]braced|braced[- ]wing"),
    (
        "solar",
        r"solar[- ](?:powered|energy|electric|unmanned|aircraft|UAV)|pseudo[- ]?satellite|solar.*(?:drone|airplane|aerial vehicle)|ソーラー飛行機",
    ),
    ("blimp", r"\bairships?\b|lighter[- ]than[- ]air|飛行船"),
    ("tilt", r"tilt[- ]?(?:rotor|wing|propeller)|ティルトロータ"),
    ("multi", r"(?:multi|quad|hexa|octo)[- ]?(?:rotor|copter)|マルチコプタ"),
    ("gyro", r"\bgyroplane|autogyro|オートジャイロ"),
    ("helo", r"rotorcraft|helicopter|ヘリコプタ"),
    (
        "lift",
        r"\be?VTOLs?\b|lift[- +&]+cruise|lift[- ]plus[- ]cruise|vertical take[- ]?off.*landing|垂直離着陸",
    ),
    (
        "dep",
        r"distributed (?:electric |hybrid[- ]electric )?propulsion|distributed propeller|分散推進",
    ),
    ("aft", r"boundary[- ]layer[- ]ingest|boundary[- ]layer[- ]suction.*propuls"),
    ("canard", r"\bcanard\b"),
    ("boat", r"\bseaplane|amphibious aircraft|flying boat"),
    ("sail", r"sailplane|glider|滑空機"),
    (
        "electric",
        r"electric.*(?:aircraft|airplane|propulsion|aviation|commuter|aeroplane)|(?:aircraft|airplane).*electric|hybridi[sz]ation.*aircraft|電動航空機",
    ),
    ("prop", r"turboprop|propeller[- ]driven aircraft"),
    ("high", r"high[- ]aspect[- ]ratio|ultra[- ]high[- ]aspect|高アスペクト"),
    (
        "jet",
        r"\b(?:aircraft|aviation|aeroplane|airplane|airliner|transport wing|regional jet|transport airplane|commercial wing|passenger airplane)\b|航空機|飛行機",
    ),
]
EXCLUDE = re.compile(
    r"retract|corrigendum|erratum|correction|editorial|preface|obituary|under water|atmospheric glider|sea glider|ocean|uuv|water glider|forest fire detection|hydrofoil|undersea|medical|spacecraft|offshore|antenna|localization|wireless|seismic|trajectory tracking|sliding mode control|attitude control|robot arm|landing pad|air taxi network|airspace|route planning|routes|turboprop engine|scheduling|drone delivery|coordination control|flight dynamics control|turboshaft engine|unmanned surface|aircraft propulsion engine|tracking performance|fault.detection|swarm|roadmap to|seismic|sensor|thermal management|irradiation|air mobility demand|unmanned marine|structural health monitoring|vertiport|transmission line|detection of|airship control|feather|under water|medical|clinical|underwater|submarine|wind turbine|combustion|fuel injection|cryogenic pump|aircraft engine|jet engine|low altitude econom|weapon|military|combat|missile|security|stealth|hypersonic|supersonic|UAS traffic|crash|bird strike|flight control|controller|fault diagnosis|attack detection|flight scheduling|aircraft routing|aircraft maintenance|fatigue crack|radar|aircraft noise|flight path|path planning|air traffic|navigation|tracking control|autonomous landing|heat exchanger|containment",
    re.IGNORECASE,
)
INTEREST = re.compile(
    r"concept|airframe|sizing|\bdesign\b|configuration|layout|propuls|aerodynami|wing|fuselage|drag|lift|energy|performance|power demand|hydrogen|optimization|形状|設計|空力|性能|電動化|揚力|抵抗",
    re.IGNORECASE,
)


def clean(s):
    return " ".join(html.unescape(re.sub(r"<[^>]*>", "", s)).split())


def record(m):
    title = clean((m.get("title") or [""])[0])
    doi = m["DOI"].lower().strip()
    venue = clean((m.get("container-title") or [""])[0])
    dates = [
        m.get(k, {}).get("date-parts", [[None]])[0]
        for k in ("published", "published-online", "published-print")
    ]
    dates = [x for x in dates if x and x[0]]
    if not dates or len(title) < 15 or len(title) > 260 or not venue:
        return None
    if not re.fullmatch(r"10\.\d{4,9}/[-._;()/:a-z0-9]+", doi):
        return None
    first = min(date(*((x + [1, 1])[:3])) for x in dates)
    if first.isoformat() > AS_OF or first.year < 2024:
        return None
    if not INTEREST.search(title) or EXCLUDE.search(title):
        return None
    topic = next((k for k, pattern in RULES if re.search(pattern, title, re.IGNORECASE)), None)
    if not topic:
        return None
    if topic == "solar" and not re.search(
        r"\b(?:UAVs?|HAPS|HALE|aircraft|airships?|airplanes?|drones?|avionics|aerial|flight|glider|wings?|stratospheric|aviation|aeroplane|fixed[- ]wing)\b|ソーラー飛行機",
        title,
        re.IGNORECASE,
    ):
        return None
    if topic == "sail" and not re.search(
        r"(?:aero|performance of.*glider|glider wing|sailplane|flight|aircraft|飛行|滑空機)",
        title,
        re.IGNORECASE,
    ):
        return None
    if topic in ("high", "box", "canard") and not re.search(
        r"(wing|plane|aircraft|aerodynamic|飛行|航空機)", title, re.IGNORECASE
    ):
        return None
    if not re.search(
        r"(?:(?:preliminary|conceptual|configuration|aircraft|airframe|vehicle|uav|propulsion|propeller|rotor|structural|multidisciplinary|shape|aerodynamic|airfoil) design|configuration|sizing|aerodynam|conceptual|wing|airframe|fuselage|drag|propuls|hover|thrust|flight performance|endurance|power consumption|energy consum|energy demand|flight range|energy efficiency|aircraft performance|vehicle performance|aeroelastic|機体|空力|航空機|翼|揚力|誘導抵抗|垂直離着陸)",
        title,
        re.IGNORECASE,
    ):
        return None
    if topic == "jet" and not re.search(
        r"aerodynami|folding wing|wingtip|laminar|aircraft desig|aircraft sizing|aircraft performance|aircraft configuration|conceptual|hydrogen|aircraft drag|航空機.*設計|航空機.*空力",
        title,
        re.IGNORECASE,
    ):
        return None
    authors = m.get("author") or [{}]
    surname = clean(authors[0].get("family") or authors[0].get("name") or "")[:65]
    return [doi, title, first.year, topic, surname, venue[:140]]


def collect(cache):
    import requests

    cache.mkdir(parents=True, exist_ok=True)
    client = requests.Session()
    client.headers.update(
        {"User-Agent": "AircraftDesignCatalog/1.1 (https://github.com/muratataturo/IAEA)"}
    )
    for n, query in enumerate(QUERIES):
        path = cache / f"topic-{n:02}.json"
        if not path.exists():
            args = {
                "query.title": query,
                "filter": "from-pub-date:2024-01-01,until-pub-date:"
                + AS_OF
                + ",type:journal-article,type:proceedings-article",
                "rows": 200,
                "select": "title,DOI,published,published-online,published-print,container-title,author",
            }
            for attempt in range(4):
                try:
                    res = client.get("https://api.crossref.org/works", params=args, timeout=45)
                    if res.status_code == 429:
                        time.sleep(max(10, int(res.headers.get("Retry-After", "30"))))
                        continue
                    res.raise_for_status()
                    items = res.json()["message"]["items"]
                    reduced = [
                        {
                            **m,
                            "author": [
                                {k: a[k] for k in ("family", "name") if k in a}
                                for a in (m.get("author") or [])[:1]
                            ],
                        }
                        for m in items
                    ]
                    path.write_text(json.dumps(reduced, ensure_ascii=False))
                    break
                except (ValueError, requests.RequestException) as exc:
                    print("retry", str(exc)[:145], flush=True)
                    time.sleep(4 * (attempt + 1))
            else:
                raise RuntimeError("Crossref request failed for " + query)
            time.sleep(1)
        rows = json.loads(path.read_text())
        print(n, query, len(rows), flush=True)
        yield from rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    args = parser.parse_args()
    rows = {}
    for raw in collect(args.cache):
        row = record(raw)
        if row:
            rows[row[0]] = row
    titles = set()
    unique = []
    for row in rows.values():
        key = re.sub(r"[^\w]+", "", row[1].casefold())
        if key in titles:
            continue
        titles.add(key)
        unique.append(row)
    results = sorted(unique, key=lambda r: (-r[2], r[1].lower()))
    print(len(results), Counter(r[3] for r in results), Counter(r[2] for r in results))
    (DATA / "papers.json").write_text(
        "[\n"
        + ",\n".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in results)
        + "\n]\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
