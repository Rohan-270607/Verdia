"""Make frontend/data/calendar.json: usual sowing and harvest months, and each crop's seasons in each state.

    python ml/build_calendar.py path/to/crop_production.csv

Months come from ml/data/calendar.csv (sources beside it). Seasons come from the same government records as states.json.
"""
import csv, json, sys
from collections import defaultdict
from pathlib import Path

from build_states import CODES, NAMES, code_of

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "frontend/data/calendar.json"
RABI = {"wheat", "barley", "mustard", "chickpea", "lentil"}      # one season each, whatever a state calls it
KHARIF = {"cotton", "jute", "mothbeans", "pigeonpeas"}
SOIL_PH = {"wheat": [6.0, 7.8], "barley": [6.3, 8.0], "mustard": [6.0, 7.5], "tea": [4.5, 5.6]}  # crops missing from the training data


def months(text):
    a, b = map(int, text.split("-"))
    return [a, *([] if a == b else [m % 12 + 1 for m in range(a, a + (b - a) % 12)])]


def season(crop, name, code):
    """Eastern states name seasons after the harvest (autumn, winter, summer). Everyone else names them after the sowing."""
    if code == "LA": return "kharif"  # too cold in winter: sown in spring
    if crop in RABI: return "rabi"
    if crop in KHARIF: return "kharif"
    if name == "Summer": return "rabi" if code == "OD" and crop != "rice" else "summer"
    return {"Kharif": "kharif", "Autumn": "kharif", "Winter": "kharif", "Rabi": "rabi"}.get(name)  # "Whole Year" tells us nothing


crops = defaultdict(dict)
for r in csv.DictReader(open(HERE / "data/calendar.csv", encoding="utf-8")):
    entry = {"sow": months(r["sow"]), "harvest": months(r["harvest"])}
    place = crops[r["crop"]].setdefault(r["season"], {})
    for s in r["states"].split() or [""]: place[s] = entry
trees = {c for c, s in crops.items() if "trees" in s}

area = defaultdict(lambda: defaultdict(float))
for r in csv.DictReader(open(sys.argv[1], encoding="utf-8")):
    r = {k.strip(): (v or "").strip() for k, v in r.items()}
    crop = NAMES.get(r["Crop"])
    if not crop or crop in trees or int(r["Crop_Year"]) < 2003: continue
    code = code_of(r)
    s = season(crop, r["Season"], code)
    if s and s in crops[crop]:
        for place in (code, "IN"): area[place, crop][s] += float(r["Area"] or 0)
seasons = defaultdict(dict)
for (place, crop), a in sorted(area.items()):
    total = sum(a.values())
    if total: seasons[place][crop] = {s: round(v / total, 2) for s, v in sorted(a.items(), key=lambda x: -x[1]) if v / total >= 0.1}
for c in crops:  # in no season in the records: the calendar's own seasons
    if c not in trees: seasons["IN"].setdefault(c, {s: 1 for s in crops[c]})
OUT.write_text(json.dumps({"months": crops, "seasons": seasons, "soil_ph": SOIL_PH}, separators=(",", ":")), encoding="utf-8")
print(len(crops), "crops,", len(seasons) - 1, "states and territories,", OUT.stat().st_size, "bytes")
