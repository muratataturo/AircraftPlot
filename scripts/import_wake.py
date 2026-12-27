"""Re-read scalar observations from Bauersfeld et al., arXiv:2403.13321v3.

Run with the local PDF, Poppler pdftocairo 25.12.0 and a destination JSON file.
Table I values are transcribed. Only the colored markers and visible vertices
of median curves are read, no fitted lines, uncertainty polygons or bitmap data.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path
from xml.etree import ElementTree

SOURCE = "https://arxiv.org/abs/2403.13321v3"
DIGEST = "81987dfd1cf2980270defd9447a9e5fb6c1586eab77b75b730de127c932d373c"
TABLE = (
    ("kolibri", "Kolibri", 0.230, 0.0737, 0.118, 7.41, "flat"),
    ("offboard1", "Offboard 1", 0.572, 0.1295, 0.266, 6.66, "flat"),
    ("offboard2", "Offboard 2", 1.207, 0.1295, 0.266, 9.66, "flat"),
    ("matrice300", "Matrice 300", 6.300, 0.5334, 0.894, 5.36, "flat"),
    ("mavic3e", "Mavic 3E", 0.958, 0.2388, 0.385, 4.67, "in"),
    ("elios3", "Elios 3", 2.398, 0.1270, 0.275, 13.89, "out"),
)
COLORS = [(0, 45, 74), (85, 32, 10), (93, 69, 12), (60, 60, 60)]
CM = 72 / 2.54


def numbers(s):
    return [float(t) for t in re.findall(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?", s)]


def curves(root, origin, color):
    for row in root.iter("{http://www.w3.org/2000/svg}path"):
        channels = tuple(round(x) for x in numbers(row.get("stroke", "")))
        affine = numbers(row.get("transform", ""))
        if channels != color or affine != [1, 0, 0, -1, *origin]:
            continue
        line = row.get("d")
        points = numbers(line)
        yield line, list(zip(points[::2], points[1::2], strict=True))


def center(pts):
    return tuple(sum(v) / len(v) for v in zip(*pts, strict=True))


def scale(pts, limits, size):
    return [
        [max(0.0, round(v * hi / (w * CM), 3)) for v, hi, w in zip(pt, limits, size, strict=True)]
        for pt in pts
    ]


def stations(root, origin, color, limit):
    circles = []
    triangles = []
    for code, pts in curves(root, origin, color):
        if code.count("C") == 4:
            circles.append(center(pts[:12:3]))
        elif code.count("L") == 2 and "Z" in code:
            triangles.append(center(pts[:3]))
    return scale(triangles + circles, (15, limit), (5, 3.9)), len(triangles)


def read(pdf: Path):
    if hashlib.sha256(pdf.read_bytes()).hexdigest() != DIGEST:
        raise ValueError("Use the December 12, 2024 arXiv v3 PDF")
    with tempfile.TemporaryDirectory() as d:
        pages = []
        for p in ("5", "6"):
            path = Path(d) / (p + ".svg")
            subprocess.run(
                ["pdftocairo", "-f", p, "-l", p, "-svg", str(pdf.resolve()), str(path)],
                check=True,
            )
            pages.append(ElementTree.parse(path).getroot())
    p5, p6 = pages
    rows = []
    for idx, (key, name, mass, diam, diagonal, speed, cant) in enumerate(TABLE):
        row = {
            "id": key,
            "name": name,
            "massKg": mass,
            "diameterM": diam,
            "diagonalM": diagonal,
            "inducedMS": speed,
            "cant": cant,
        }
        rows.append(row)
        if cant != "flat":
            continue
        color = COLORS[idx]
        stars = [
            center(pts)
            for code, pts in curves(p5, (83.709, 345.952), color)
            if code.count("M") == 3 and code.count("L") == 3
        ]
        row["offset"] = scale(stars, (3.5, 0.5), (7, 3.5))
        [line] = [
            pts
            for code, pts in curves(p5, (350.386, 326.591), color)
            if code.count("L") >= 10 and "Z" not in code
        ]
        row["median"] = scale([pt for pt in line if pt[0] <= 7 * CM], (3, 1.5), (7, 3.5))
        widths, n1 = stations(p6, (87.432, 172.713), color, 1.75)
        speeds, n2 = stations(p6, (278.771, 172.713), color, 2)
        samples = []
        for i, ((s1, w), (s2, u)) in enumerate(zip(widths, speeds, strict=True)):
            if abs(s1 - s2) > 0.0011 or n1 != n2 or (s1 >= 2.5) != (i >= n1):
                raise ValueError("Check alignment of the two Fig. 8 panels")
            samples.append([round(0.5 * (s1 + s2), 3), w, u])
        row["stations"] = samples
        counts = (len(stars), len(row["median"]), len(samples))
        if counts != [(3, 15, 9), (6, 16, 6), (4, 16, 6), (5, 16, 6)][idx]:
            raise ValueError(f"Unexpected count for {key}, check Poppler version")
    return {
        "source": SOURCE,
        "pdfSha256": DIGEST,
        "credit": "L. Bauersfeld, K. Muller, D. Ziegler, F. Coletti & D. Scaramuzza (2024), arXiv:2403.13321v3",
        "table": "I",
        "offset": "Fig. 5: [s/l, delta/l]",
        "median": "Fig. 7: [r/l, |u|/UH] at s/l=3",
        "stations": "Fig. 8a-b: [s/l, half-width/l, center speed/UH]",
        "precision": "Plot coordinates rounded to 0.001. Digitized summaries, no raw probe samples.",
        "cases": rows,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    args.destination.write_text(
        json.dumps(read(args.pdf), ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
