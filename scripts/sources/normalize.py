"""Convert numeric specifications to SI. Never join on a family name.

Run on the local inputs listed in SOURCES.md. Missing entries are absent,
never zeros. No source text is reproduced beyond identifiers and variants.
"""

import argparse
import json
import math
import re
import unicodedata
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

import yaml
from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / ("iaea" if (ROOT / "iaea").is_dir() else "aircraftplot") / "creative" / "data"
KG, M, KT = 0.45359237, 0.3048, 1.852 / 3.6


def text(v):
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", str(v or ""))).strip()


def number(v):
    s = text(v).replace("−", "-").strip("~ ")
    s = re.sub(r"(?<=\d)[, ](?=\d{3}(?:[,. ]|$))", "", s)
    if re.fullmatch(r"[-+]?(?:\d+(?:\.\d*)?|\.\d+)", s):
        n = float(s)
        if math.isfinite(n):
            return n
    return None


def scale(v, f=1):
    n = number(v)
    return n * f if n and n > 0 else None


def hull(name, info, engines, span, year, jet=False, turbo=False, rotor=False):
    """Categorize a model for a *schematic* mesh, never to identify an exact subtype."""
    s = (name + " " + info).lower()
    # This revision has an empty type and no Zeppelin prefix. The pre-1914
    # fallback would turn the hull and its diameter into a fictitious biplane.
    if name.casefold() == "lz 13 hansa":
        return "blimp"
    if re.search(r"airship|dirigible|blimp|zeppelin|balloon|aerostat", s) and not re.search(
        "airship fighter|zeppelin.staaken|zeppelin-lindau|zeppelin rammer", s
    ):
        return "blimp"
    if re.search(r"autog[yir]|autogiro|gyroplane|gyrocopter|gyrodyne", s):
        return "gyro"
    if re.search(r"\b(v-?22|v-?280)\b|tilt.?(?:rotor|wing)", s):
        return "tilt"
    if re.search(
        "volocopter|skydrive|gamera [i12]|aerovelo|solar gamera|cierva w.11|de bothezat|bensen b-12|multicopter|quadcopter|quadrotor|hexacopter|multirotor|octocopter|multirotor",
        s,
    ):
        return "multi"
    if re.search(
        "lilium jet|voloregion|pipistrel 801|sqa evtol|lift and cruise|lift.plus.cruise|lift.cruise",
        s,
    ):
        return "lift"
    if re.search("tandem[ -]rotor|yakovlev yak-24|chinook|ch-46|ch-47|vertol 107|sea knight", s):
        return "tandem"
    if rotor or re.search("helicopter|rotorcraft|rotor helicopter|rotary-wing|sikorsky cypher", s):
        return "helo"
    if re.search(r"solar[- ](?:power|electric)|solar impulse|pathfinder plus", s):
        return "solar"
    if re.search(r"glider|sailplane|soaring|motorglider|segelflug", s) and not (jet or turbo):
        return "sail"
    if re.search(
        r"\b(?:biplane|triplane|sesquiplane|biplan|bisdecker|camel|fokker dr\.i)\b", s
    ) or (year and year < 1914):
        return "bi"
    if re.search(
        r"concorde|tu-144|boom overture|sr-71|delta.wing|mirage [12345iv]|vulcan|saab 35|dassault rafale|eurofighter typhoon",
        s,
    ):
        return "delta"
    if re.search(r"flying.wing|blended.wing|northrop (?:yb-|b-[2])|horten h\.", s):
        return "bwb"
    if re.search(r"canard|vari.?eze|long.?ez|starship 2000|beechcraft starship", s):
        return "canard"
    if re.search(r"flying.boat|amphibious aircraft|seaplane|amphibian", s) and not jet:
        return "boat"
    if re.search(
        r"\b(boeing (?:707|717|727|737|747|757|767|777|787)|airbus a(?:2[0-9]|3[0-9])|[a-z]?irbus beluga|embraer e-?jet|dc-?(?:8|9|10)\b|comac c9|bombardier crj|concorde|md-11)\w*",
        s,
    ):
        jet = True
    if jet:
        if re.search(
            r"\b(?:c-17|c-5|an-?124|an-?225)\b|bae 146|il-?76|high.wing|military transport", s
        ):
            return "cargo"
        if re.search(r"hondajet", s):
            return "jet"
        if re.search(
            r"gulfstream|learjet|business.jet|bizjet|global (?:express|[567])|citation|embraer emb 1[34]|crj|falcon [0-9]|md[- ]?[89]|tu-1[35]4|dc[- ]?9\b|727|cessna 5|regional jet.*rear",
            s,
        ):
            return "rear"
        if re.search(r"fighter|interceptor|attack aircraft|bomber|trainer|military jet", s) or (
            span and span < 14
        ):
            return "swept"
        return "jet"
    if turbo or ((engines or 0) >= 2 and (span or 0) > 18):
        return "prop"
    if re.search(
        r"cessna 1|cessna 2|cessna skyhawk|cessna skylane|cessna [34]37|cessna caravan|pilatus|otter|cub|high[- ]wing|stol|de havilland canada|antonov an-2",
        s,
    ):
        return "high"
    return "light"


def compact(d):
    clean = {}
    for k, v in d.items():
        if v is None or v == "":
            continue
        if isinstance(v, float):
            if not math.isfinite(v):
                continue
            v = round(v, 5)
            if v.is_integer():
                v = int(v)
        clean[k] = v
    return clean


def audit(row):
    bounds = {
        "span": (0.1, 180),
        "length": (0.1, 360),
        "height": (0.05, 110),
        "area": (0.01, 4000),
        "diameter": (0.02, 58),
        "width": (0.01, 75),
        "engines": (1, 20),
        "rotors": (1, 18),
        "mtow": (0.02, 1600000),
        "gross": (0.02, 1600000),
        "empty": (0.01, 950000),
        "speed": (1, 1300),
        "maximum": (1, 1900),
        "stall": (1, 260),
        "ceiling": (50, 100000),
        "year": (1783, 2026),
        "ar": (0.35, 80),
        "range": (0.05, 80000),
        "mach": (0.02, 5),
        "volume": (0.05, 400000),
        "sweep": (-25, 65),
        "taper": (0.04, 1.2),
        "seats": (1, 920),
    }
    r = compact(row)
    if r.get("plant", "").lower() in ("n/a", "-", "nan", "tbd", "na"):
        r.pop("plant")
    omitted = []

    def omit(field, reason):
        if field in r:
            r.pop(field)
            omitted.append(field + "/" + reason)

    bounds.update(alt=(0, 20000), ratedKw=(0, 100000), ratedKn=(0, 800))
    for k, (lo, hi) in bounds.items():
        if k in r and not lo <= r[k] <= hi:
            omit(k, "range")
    for k in ("year", "engines", "rotors", "seats"):
        if k in r and not isinstance(r[k], int):
            omit(k, "integer")
    if r.get("speed", 0) > r.get("maximum", math.inf):
        omit("speed", "above_max")
    if r.get("stall", 0) > min(r.get("maximum", math.inf), r.get("speed", math.inf)):
        omit("stall", "stall")
    # Never infer a factor of 10, swap fields or guess the original units.
    for k in ("gross", "mtow"):
        if k in r and r.get("empty", 0) > r[k]:
            omit(k, "below_empty")
    if r.get("gross", 0) > r.get("mtow", math.inf):
        omit("gross", "above_mtow")
    if r.get("span") and r.get("area"):
        ar = r["span"] ** 2 / r["area"]
        # Screen mismatched ft²/m² and misplaced decimal points conservatively.
        lo = 0.35 if r["layout"] in ("swept", "bwb", "delta", "helo") else 1
        hi = 85 if r["layout"] in ("sail", "solar") else 45
        if not lo <= ar <= hi:
            omit("area", "aspect")
    if r["layout"] == "tilt" and r.get("rotors") == 1 and r.get("engines") == 2:
        omit("rotors", "tilt")
    if omitted:
        r["omitted"] = "|".join(omitted)
    if "diameter" in r and r["layout"] not in (
        "helo",
        "multi",
        "gyro",
        "tilt",
        "tandem",
        "lift",
        "blimp",
    ):
        r.pop("diameter")
    return r


def openap(path):
    """Use the type-specific clean polar, falling back to the aircraft's drag block."""
    with ZipFile(path) as z:
        for filename in sorted(z.namelist()):
            if not filename.startswith("aircraft/") or not filename.endswith(".yml"):
                continue
            code = Path(filename).stem
            r = yaml.safe_load(z.read(filename))
            fus = r["fuselage"]
            wing = r["wing"]
            cruise = r["cruise"]
            engine = r["engine"]
            polar_file = "dragpolar/" + code + ".yml"
            separate = polar_file in z.namelist()
            polar = yaml.safe_load(z.read(polar_file))["clean"] if separate else r["drag"]
            rear = engine["mount"] == "rear" or code in ("crj9", "e145")
            yield audit(
                {
                    "id": "oa-" + code,
                    "name": r["aircraft"],
                    "code": code.upper(),
                    "layout": "rear" if rear else "jet",
                    "length": fus["length"],
                    "width": fus.get("width"),
                    "alt": cruise["height"],
                    "mach": cruise["mach"],
                    "area": wing["area"],
                    "span": wing["span"],
                    "sweep": wing["sweep"],
                    "cd0": polar["cd0"],
                    "k": polar["k"],
                    "polar": "clean" if separate else "drag",
                    "mtow": r["mtow"],
                    "empty": r["oew"],
                    "seats": (r.get("pax") or {}).get("max"),
                    "engines": engine["number"],
                    "plant": engine.get("default")
                    if isinstance(engine.get("default"), str)
                    else None,
                }
            )


def faa(path):
    book = load_workbook(path, read_only=True, data_only=True)
    sheet = book["ACD_Data"]
    seen = Counter()
    for i, r in enumerate(sheet.iter_rows(min_row=2, values_only=True), 2):
        code = text(r[0])
        name = text(r[3])
        if not name:
            continue
        seen[code] += 1
        span = scale(r[16], M) or scale(r[15], M)
        count = scale(r[6])
        layout = hull(
            name, text(r[27]), count, span, None, jet=r[5] == "Jet", turbo=r[5] == "Turboprop"
        )
        yield audit(
            {
                "id": "faa-"
                + (re.sub(r"\W+", "", code).lower() or "x")
                + ("" if seen[code] == 1 else "-" + str(seen[code])),
                "name": name,
                "code": code,
                "layout": layout,
                "row": i,
                "span": span,
                "length": scale(r[17], M),
                "height": scale(r[18], M),
                "mtow": scale(r[22], KG),
                "engines": count,
                "diameter": scale(r[33], M),
                "approach": scale(r[12], KT),
                "plant": text(r[5]),
                "variant": text(r[4])
                if r[4] and text(r[4]) != name and text(r[4]) not in ("N/A", "N/A.", "NA")
                else None,
            }
        )


def fast(path):
    book = load_workbook(path, read_only=True, data_only=True)
    seen = Counter()
    for category in ["Jet Aircraft", "Propeller Aircraft"]:
        table = {text(r[0]): r for r in book[category].values if r[0]}
        for j, raw in enumerate(table["AircraftDesignation"][7:], 7):
            code = text(raw).replace("_", "-")
            if not code or code.lower() in ("name", "n/a", "na", "-"):
                continue

            def get(k, table=table, j=j):
                return table[k][j] if k in table else None

            def n(k):
                return scale(get(k))

            mfr = text(get("Manufacturer")).replace("_", " ")
            name = code if code.lower().startswith(mfr.lower()) else (mfr + " " + code).strip()
            slug = re.sub(r"[^a-z0-9]+", "-", code.lower()).strip("-")
            seen[slug] += 1
            span = n("Wingspan")
            jet = category.startswith("Jet")
            engines = n("NumberEngines")
            tips = n("TipChord")
            root = n("RootChord")
            layout = hull(
                name, text(get("Description")), engines, span, None, jet=jet, turbo=not jet
            )
            yield audit(
                {
                    "id": "fast-" + slug + ("" if seen[slug] == 1 else "-" + str(seen[slug])),
                    "name": name,
                    "code": code,
                    "layout": layout,
                    "col": j + 1,
                    "sheet": "J" if jet else "P",
                    "span": span,
                    "length": n("OverallLength"),
                    "height": n("Height"),
                    "area": n("WingArea"),
                    "sweep": number(get("WingSweep")),
                    "taper": tips / root if tips and root else None,
                    "tip": tips,
                    "root": root,
                    "mtow": n("MTOW"),
                    "empty": n("OEW"),
                    "mach": n("M_Cr"),
                    "engines": engines,
                    "plant": text(get("EngineDesignation")).replace("_", "-"),
                    "seats": n("TypicalPassengers"),
                    "cert": n("CertificationDate"),
                    "range": n("DesignRange"),
                    "ceiling": n("MaximumOperatingAltitude_Cr"),
                    "alt": n("Cruise Altitude"),
                }
            )


def haw(path):
    table = list(load_workbook(path, read_only=True, data_only=True)["Full Table"].values)
    seen = Counter()
    for j in range(2, len(table[1])):

        def n(i, j=j):
            return scale(table[i][j])

        code = text(table[1][j])
        maker = text(table[0][j])
        name = code if code.lower().startswith(maker.lower()) else maker + " " + code
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
        seen[slug] += 1
        turboprop = j in [15, 16, 17, 18, 19, 20, 21, 47, 48, 49, 50, 58, 59, 60, 62, 64]
        layout = hull(name, "", n(4), n(16), None, jet=not turboprop, turbo=turboprop)
        variant = text(table[3][j])
        yield audit(
            {
                "id": "haw-" + slug + ("" if seen[slug] == 1 else "-" + str(seen[slug])),
                "name": name,
                "variant": None if variant in ["-", "N/A"] else variant,
                "col": j + 1,
                "layout": layout,
                "plant": text(table[5][j]),
                "engines": n(4),
                "width": n(14),
                "length": n(15),
                "span": n(16),
                "height": n(17),
                "area": n(20),
                "taper": n(21),
                "sweep": number(table[22][j]),
                "mach": n(33),
                "alt": scale(table[35][j], 30.48),
                "ceiling": scale(table[34][j], 30.48),
                "range": scale(table[41][j], 1.852),
                "mtow": n(43),
                "empty": n(46),
                "seats": n(53),
                "tailSpan": n(28),
                "tailArea": n(27),
                "tailV": n(23),
                "ratedKn": n(6),
            }
        )


def wiki_item(data, heading, d, idx):
    name = data["name"]
    meta = " ".join(data["meta"][:2])
    # Aircraft-specification templates also appear on non-aircraft pages.
    if name in ("Aerojet General X-8", "R.A.E. – Vickers Transonic Research Rocket"):
        return
    if re.search(
        r"\b(?:rocket-powered spacecraft|air-cushion vehicle|hovercraft|ekranoplan|spaceplane|spacecraft|ground.effect (?:vehicle|craft|aircraft|watercraft)|wingship|maglev|rocket engine test stand|rocketry company|rocket car|rocket pack|rocket space launchers|decoy missile|cruise missile|experimental missile|unmanned aerial torpedo|loitering munition|kamikaze|suicide attack)\b",
        meta,
        re.IGNORECASE,
    ):
        return

    def n(k):
        return scale(d.get(k))

    def length(k):
        return (
            n(k + " m") or (n(k + " ft") + (n(k + " in") or 0) / 12) * M
            if n(k + " m") or n(k + " ft")
            else None
        )

    def weight(k):
        return n(k + " weight kg") or scale(d.get(k + " weight lb"), KG)

    def speed(k):
        return (
            scale(d.get(k + " speed kts"), KT)
            or scale(d.get(k + " speed kmh"), 1 / 3.6)
            or scale(d.get(k + " speed mph"), 0.44704)
        )

    def sq(k):
        return n(k + " area sqm") or scale(d.get(k + " area sqft"), M * M)

    length_m = length("length")
    span = length("span") or length("upper span") or length("lower span")
    area = sq("wing")
    dia = (
        length("rot dia")
        or length("main rotor dia")
        or length("rotor dia")
        or length("rotor diameter")
    )
    eng = d.get("eng1 type", "").lower()
    engines = n("eng1 number")
    turbo = "turboprop" in eng
    jet = bool(
        re.search(r"turbo.?[jf]|jet engine|turbo ?fan", eng)
        or (not turbo and (n("eng1 kn") or n("eng1 lbf")))
    )
    yt = re.search(r"(?<!\d)(?:17[89]\d|18\d\d|19\d\d|20[012]\d)(?!\d)", data["meta"][2])
    year = int(yt.group()) if yt else None
    layout = hull(
        name, meta, engines, span, year, jet, turbo, bool(dia or n("rot number") or sq("rot"))
    )
    if layout == "blimp" and not (
        length("dia")
        or n("volume m3")
        or n("volume ft3")
        or "airship" in name.lower()
        or "blimp" in meta.lower()
        or "zeppelin" in name.lower()
    ):
        layout = "light"
    if layout == "blimp":
        dia = length("dia")
        span = None
    if layout in ("helo", "tandem", "gyro", "multi", "tilt") and not dia:
        dia = length("dia")
    if layout in ("helo", "tandem", "gyro", "multi") and span and not area:
        # Width with rotors is not a wingspan for the hover calculation.
        span = None
    if name.startswith("Wright Flyer"):
        layout = "bi"
    if "biplane" not in meta.lower() and (length("upper span") and length("lower span")):
        layout = "bi"
    if not any(
        [
            span,
            length_m,
            dia,
            area,
            n("volume m3"),
            weight("gross"),
            weight("max takeoff"),
            speed("cruise"),
            speed("max"),
        ]
    ):
        return
    variant = re.sub(
        r"(?i)^(?:specifications?|technical data|characteristics|performance|dimensions|data|general characteristics|specs?)\s*[:–-]?\s*",
        "",
        heading,
    ).strip("() '")
    if (
        any(k in variant for k in ["{", "<", "[", "|", "*", ";", "/wiki"])
        or len(variant) > 65
        or variant.lower()
        in (
            name.lower(),
            "design",
            "variants",
            "description",
            "aircraft",
            "other",
            "general",
            "history",
        )
    ):
        variant = ""
    variant = variant.replace("''", "")
    if not variant and idx > 1:
        variant = f"#{idx}"
    main_power = (
        "Electric"
        if "electric" in eng
        else "Turboprop"
        if turbo
        else "Jet"
        if jet
        else "Turboshaft"
        if "turboshaft" in eng
        else "Piston"
        if re.search(r"piston|radial|cylinder|inline", eng)
        else None
    )
    rotors = n("rot number") or n("rotor number")
    if layout in ("helo", "gyro") and rotors and rotors > 2:
        # Some templates place blade count in the rotor-count field.
        rotors = None
    return audit(
        {
            "id": "w" + str(data["page"]) + ("" if idx == 1 else "-" + str(idx)),
            "name": name,
            "ja": data.get("ja"),
            "variant": variant,
            "rev": data["id"],
            "layout": layout,
            "year": year,
            "span": span,
            "area": area,
            "ar": n("aspect ratio"),
            "length": length_m,
            "height": length("height"),
            "engines": engines,
            "diameter": dia,
            "rotors": rotors,
            "volume": (n("volume m3") or scale(d.get("volume ft3"), M**3))
            if layout == "blimp"
            else None,
            "mtow": weight("max takeoff") or weight("max take-off"),
            "gross": weight("gross") or weight("loaded"),
            "empty": weight("empty"),
            "speed": speed("cruise"),
            "maximum": speed("max"),
            "stall": speed("stall"),
            "ceiling": length("ceiling"),
            "range": n("range km")
            or scale(d.get("range nmi"), 1.852)
            or scale(d.get("range miles") or d.get("range mi"), 1.609344),
            "plant": main_power,
            "mach": n("cruise speed mach"),
            "ratedKw": n("eng1 kw") or scale(d.get("eng1 shp") or d.get("eng1 hp"), 0.745699872),
            "ratedKn": n("eng1 kn") or scale(d.get("eng1 lbf"), 0.004448221615),
        }
    )


def wiki(path):
    seen = set()
    for file in sorted((path / "Aircraft_specs").glob("*.json")):
        for data in json.loads(file.read_text())["rows"]:
            if data["page"] in seen:
                continue
            seen.add(data["page"])
            extra = path / "rotors" / (str(data["id"]) + ".json")
            if extra.exists():
                data["data"] = json.loads(extra.read_text())
            for idx, (heading, d) in enumerate(data["data"], 1):
                row = wiki_item(data, heading, d, idx)
                if row:
                    yield row


def save(source, records):
    items = list(records)
    counts = Counter(r["id"] for r in items)
    if len(counts) != len(items):
        raise ValueError(counts.most_common(3))
    print(source, len(items), Counter(r["layout"] for r in items))
    print("coverage", Counter(k for r in items for k in r))
    with (DEST / (source + ".json")).open("w", encoding="utf8") as f:
        f.write(
            "[\n"
            + ",\n".join(
                json.dumps(r, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
                for r in items
            )
            + "\n]\n"
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path)
    base = parser.parse_args().input
    save("openap", openap(Path(__file__).with_name("OpenAP-data.zip")))
    save("faa", faa(base / "faa.xlsx"))
    save("fast", fast(base / "fast.xlsx"))
    save("haw", haw(base / "haw.xlsx"))
    save("world", wiki(base))
