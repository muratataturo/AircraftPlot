"""Extract public numerical aircraft specification templates only, by revision, in series."""

import json
import re
import sys
import time
from pathlib import Path

import mwparserfromhell as mw
import requests

s = requests.Session()
s.headers.update(
    {
        "User-Agent": "AircraftPlotDataBot/1.1 (https://github.com/muratataturo/AircraftPlot; aircraft design education) python-requests"
    }
)
url = "https://en.wikipedia.org/w/api.php"
title = sys.argv[1] if len(sys.argv) > 1 else "Aircraft specs"
path = Path(re.sub("[^A-Za-z0-9]", "_", title))
path.mkdir(exist_ok=True)
pattern = re.compile(
    r"\{\{\s*(?:template:)?(?:" + re.escape(title).replace(r"\ ", r"[\s_]+") + r")\s*(?=[|}\n])",
    re.IGNORECASE,
)


def clean(v):
    v = re.sub(
        r"<!--.*?-->|<ref\b[^>/]*/\s*>|<ref\b.*?</ref\s*>",
        "",
        str(v),
        flags=re.IGNORECASE | re.DOTALL,
    )
    return " ".join(v.split())


def find_specs(src):
    specs = []
    for occurrence in pattern.finditer(src):
        i = occurrence.start()
        level = 0
        for pair in re.finditer(r"\{\{|\}\}", src[i : i + 40000]):
            level += 1 if pair.group() == "{{" else -1
            if level == 0:
                break
        else:
            continue
        tc = src[i : i + pair.end()]
        try:
            t = mw.parse(tc).filter_templates(recursive=False)[0]
        except (IndexError, ValueError, RecursionError):
            continue
        d = {}
        for p in t.params:
            name = clean(p.name).lower().replace("_", " ")
            if not re.fullmatch(
                r"(?:length|height|width|(?:lower |upper )?span|dia|rotor dia(?:meter)?|rot dia|rotor|main rotor dia(?:meter)?|prop dia) (?:ft|in|m|cm)|(?:empty|gross|useful|loaded|max takeoff|max take-off|takeoff) weight (?:lb|kg)|(?:wing|swept|rot|rotor|disk) area (?:sqft|sqm)|(?:eng[123]|rotor|prop|main rotor) (?:number|type|kw|hp|shp|kn|lbf)|(?:max|cruise|stall) speed (?:kts|kn|kmh|km/h|mph|mach)|(?:range|ferry range) (?:nmi|km|mi|miles)|ceiling (?:ft|m)|aspect ratio|prime units\?|prop blade number|max glide ratio|glide ratio|airscrew number|rotors|rot number|rotor number|volume m3|volume ft3",
                name,
            ):
                continue
            v = clean(p.value)
            if v and v not in ["-", "0.0.0", "?", "—"] and len(v) <= 120:
                d[name] = v
        if len(d) < 1:
            continue
        headings = re.findall(
            r"^\s*==+\s*([^=\n]+?)\s*==+\s*$", src[max(0, i - 1600) : i], re.MULTILINE
        )
        tag = clean(headings[-1])[:120] if headings else ""
        if d not in [x[1] for x in specs]:
            specs.append((tag, d))
    return specs


def extract(p):
    if "revisions" not in p:
        return
    revision = p["revisions"][0]
    src = revision["slots"]["main"].get("content", "")
    if not src:
        return
    specs = find_specs(src)
    if not specs:
        return
    role = re.search(r"(?im)^\s*\|\s*(?:type|role)\s*=\s*([^\n<]{1,150})", src)
    first = re.search(r"(?im)^\s*\|\s*first[_\s]*flight\s*=\s*([^\n<]{1,150})", src)
    short = re.search(r"(?i)\{\{\s*short[ _]description\s*\|([^}\n]+)", src)
    return {
        "page": p["pageid"],
        "name": p["title"],
        "id": revision["revid"],
        "q": p.get("pageprops", {}).get("wikibase_item"),
        "ja": next((l["title"] for l in p.get("langlinks", []) if l["lang"] == "ja"), None),
        "meta": [v.group(1).strip()[:140] if v else "" for v in [role, short, first]],
        "data": specs,
    }


def download():
    args = {
        "action": "query",
        "format": "json",
        "formatversion": "2",
        "generator": "embeddedin",
        "geititle": "Template:" + title,
        "geilimit": 45,
        "geinamespace": 0,
        "prop": "revisions|langlinks|pageprops",
        "lllang": "ja",
        "lllimit": 500,
        "ppprop": "wikibase_item",
        "rvslots": "main",
        "rvprop": "ids|content",
        "maxlag": 5,
    }
    nxt = {}
    for batch in range(950):
        file = path / f"{batch:04}.json"
        if file.exists():
            nxt = json.loads(file.read_text())["next"]
            if not nxt:
                break
            continue
        for attempt in range(6):
            try:
                r = s.get(url, params={**args, **nxt}, timeout=65)
                if r.status_code == 429:
                    time.sleep(max(float(r.headers.get("Retry-After", 60)), 60))
                    continue
                r.raise_for_status()
                obj = r.json()
                if "error" in obj:
                    print(obj["error"], flush=True)
                    if obj["error"]["code"] == "maxlag":
                        time.sleep(10)
                        continue
                    raise SystemExit(1)
                break
            except (requests.RequestException, ValueError) as e:
                print("retry", str(e)[:250], flush=True)
                time.sleep(min(60, 3 * 2**attempt))
        else:
            raise SystemExit(2)
        if batch < 2 and "warnings" in obj:
            print(obj["warnings"], flush=True)
        prev = nxt
        nxt = obj.get("continue", {})
        pages = obj.get("query", {}).get("pages", [])
        rows = [d for p in pages if (d := extract(p))]
        print(batch, len(pages), len(rows), sum(len(d["data"]) for d in rows), nxt, flush=True)
        file.with_suffix(".temp").write_text(
            json.dumps({"next": nxt, "rows": rows}, ensure_ascii=False)
        )
        file.with_suffix(".temp").rename(file)
        if not nxt:
            break
        if nxt == prev:
            raise ValueError("unexpected continuation")
        time.sleep(1.2)


if __name__ == "__main__":
    download()
