#!/usr/bin/env python3
"""Draw the blank map of Europe for config/templates/tpl-geografie-pinpoint.json
and write the pin zones that match it into that template.

Source: Natural Earth 1:50m, version 5.1.2, public domain. Download these two files
from https://github.com/nvkelso/natural-earth-vector/tree/v5.1.2/geojson into one directory:
  ne_50m_admin_0_countries.geojson
  ne_50m_admin_0_boundary_lines_land.geojson

Usage: python3 -I scripts/build-europe-map.py <source directory> [control image.png]
The optional control image shows every zone with its place. Needs Pillow.
"""
import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
# Quizzes keep the address of the picture together with their zones. A new projection or
# section therefore needs a new name. Zones for another picture exist for europe-map.webp.
MAP = ROOT / "packages/web/public/media/europe-natural-earth.webp"
TEMPLATE = ROOT / "config/templates/tpl-geografie-pinpoint.json"

# Lambert azimuthal equal-area around 52° N, 10° E, the usual projection for Europe.
EARTH_KM = 6371.0
LAT0, LON0 = math.radians(52), math.radians(10)

# 16:9 like the answer frame, so the picture fills it on every device.
WIDTH, HEIGHT = 1920, 1080
KM_PER_PX = 3.9
LEFT_KM, TOP_KM = -3080, 2340
SMOOTH = 3

# Light land on dark sea: the difference is brightness, not hue.
SEA, LAND, BORDER = (38, 92, 138), (250, 243, 224), (74, 74, 74)
BORDER_PX = 4
# Smaller borders would only be dots, and the one of Vatican City would give Rome away.
MIN_BORDER_PX = 3

# A pin counts up to this far north, south, east or west of the place. That is a
# square of about 20 CSS pixels on the smallest phone.
TOLERANCE_KM = 250

# In the order of the questions. Iceland is asked as a whole, so its centre counts.
# The zone stops well before the next capital: Brussels lies 206 km further north than
# Paris and Prague 267 km further south than Berlin.
PLACES = [
    ("Paris", 48.857, 2.352, {"north": 150}),
    ("Berlin", 52.520, 13.405, {"south": 200}),
    ("Rom", 41.903, 12.496, {}),
    ("Madrid", 40.417, -3.704, {}),
    ("Athen", 37.984, 23.728, {}),
    ("Island", 64.96, -19.02, {}),
]


def project(lon, lat):
    """Longitude and latitude in degrees to pixels of the finished picture."""
    lam, phi = math.radians(lon) - LON0, math.radians(lat)
    cos_c = math.sin(LAT0) * math.sin(phi) + math.cos(LAT0) * math.cos(phi) * math.cos(lam)
    k = EARTH_KM * math.sqrt(2 / max(1 + cos_c, 1e-9))
    x = k * math.cos(phi) * math.sin(lam)
    y = k * (math.cos(LAT0) * math.sin(phi) - math.sin(LAT0) * math.cos(phi) * math.cos(lam))
    return (x - LEFT_KM) / KM_PER_PX, (TOP_KM - y) / KM_PER_PX


def zone(lat, lon, north=TOLERANCE_KM, south=TOLERANCE_KM):
    x, y = project(lon, lat)
    side = TOLERANCE_KM / KM_PER_PX
    return {
        "x": round((x - side) / WIDTH, 4),
        "y": round((y - north / KM_PER_PX) / HEIGHT, 4),
        "w": round(2 * side / WIDTH, 4),
        "h": round((north + south) / KM_PER_PX / HEIGHT, 4),
    }


def parts(geometry, single):
    coordinates = geometry["coordinates"]
    return [coordinates] if geometry["type"] == single else coordinates


def features(source, name):
    return json.loads((source / name).read_text(encoding="utf-8"))["features"]


def draw_map(source):
    image = Image.new("RGB", (WIDTH * SMOOTH, HEIGHT * SMOOTH), SEA)
    draw = ImageDraw.Draw(image)

    def scaled(points):
        return [(x * SMOOTH, y * SMOOTH) for x, y in (project(*point[:2]) for point in points)]

    for country in features(source, "ne_50m_admin_0_countries.geojson"):
        for polygon in parts(country["geometry"], "Polygon"):
            # Holes are other countries, which are filled with the same colour.
            draw.polygon(scaled(polygon[0]), fill=LAND)
    for border in features(source, "ne_50m_admin_0_boundary_lines_land.geojson"):
        kind = border["properties"]["FCLASS_DE"] or border["properties"]["FEATURECLA"]
        # Leaves out disputed lines, such as the one between Crimea and the rest of Ukraine.
        if not kind.startswith("International boundary"):
            continue
        for line in parts(border["geometry"], "LineString"):
            points = scaled(line)
            if max(max(axis) - min(axis) for axis in zip(*points)) < MIN_BORDER_PX * SMOOTH:
                continue
            draw.line(points, fill=BORDER, width=BORDER_PX * SMOOTH, joint="curve")
    return image.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)


def write_zones():
    template = json.loads(TEMPLATE.read_text(encoding="utf-8"))
    for question, (name, lat, lon, limits) in zip(template["questions"], PLACES, strict=True):
        if name not in question["question"]:
            raise SystemExit(f"{name} does not match: {question['question']}")
        question["hotspots"] = [zone(lat, lon, **limits)]
    TEMPLATE.write_text(json.dumps(template, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return template["questions"]


def draw_control(image, questions, target):
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=30)
    for question, (name, lat, lon, _) in zip(questions, PLACES, strict=True):
        # Read back from the template, so the picture shows what the game will use.
        box = question["hotspots"][0]
        left, top = box["x"] * WIDTH, box["y"] * HEIGHT
        right, bottom = left + box["w"] * WIDTH, top + box["h"] * HEIGHT
        x, y = project(lon, lat)
        draw.rectangle((left, top, right, bottom), outline=(200, 0, 0), width=4)
        draw.ellipse((x - 6, y - 6, x + 6, y + 6), fill=(200, 0, 0))
        draw.text((left, top - 38), name, fill=(200, 0, 0), font=font, stroke_width=3, stroke_fill="white")
    image.save(target)


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        raise SystemExit(__doc__)
    europe = draw_map(Path(sys.argv[1]))
    MAP.parent.mkdir(parents=True, exist_ok=True)
    # 64 colours keep the edges smooth and halve the file.
    europe.quantize(64, dither=Image.Dither.NONE).convert("RGB").save(MAP, lossless=True, method=6)
    zones = write_zones()
    if len(sys.argv) == 3:
        draw_control(europe, zones, sys.argv[2])
