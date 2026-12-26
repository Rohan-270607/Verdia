"""Work out which crops each state really grows, from government crop records.

    python ml/build_states.py path/to/crop_production.csv

Source: Ministry of Agriculture, "District-wise, season-wise crop production statistics" (data.gov.in), 1997-2015.
The 15 MB source file is not included. Only the summary it produces is: frontend/data/states.json.
"""
import csv, json, sys
from collections import defaultdict
from pathlib import Path

NAMES = {"Rice": "rice", "Paddy": "rice", "Maize": "maize", "Wheat": "wheat", "Barley": "barley", "Rapeseed &Mustard": "mustard", "Cotton(lint)": "cotton", "Kapas": "cotton",
         "Tea": "tea", "Coconut": "coconut", "Gram": "chickpea", "Arhar/Tur": "pigeonpeas", "Moong(Green Gram)": "mungbean", "Urad": "blackgram", "Blackgram": "blackgram",
         "Masoor": "lentil", "Lentil": "lentil", "Moth": "mothbeans", "Rajmash Kholar": "kidneybeans", "Pome Granet": "pomegranate", "Banana": "banana", "Mango": "mango",
         "Grapes": "grapes", "Water Melon": "watermelon", "Apple": "apple", "Orange": "orange", "Papaya": "papaya", "Jute": "jute", "Jute & mesta": "jute", "Coffee": "coffee"}
CODES = {"andaman and nicobar": "AN", "andhra pradesh": "AP", "arunachal pradesh": "AR", "assam": "AS", "bihar": "BR", "chandigarh": "CH", "chhattisgarh": "CG", "dadra and nagar haveli": "DD",
         "goa": "GA", "gujarat": "GJ", "haryana": "HR", "himachal pradesh": "HP", "jammu and kashmir": "JK", "jharkhand": "JH", "karnataka": "KA", "kerala": "KL", "madhya pradesh": "MP",
         "maharashtra": "MH", "manipur": "MN", "meghalaya": "ML", "mizoram": "MZ", "nagaland": "NL", "odisha": "OD", "puducherry": "PY", "punjab": "PB", "rajasthan": "RJ", "sikkim": "SK",
         "telangana": "TS", "tamil nadu": "TN", "tripura": "TR", "uttar pradesh": "UP", "uttarakhand": "UK", "west bengal": "WB"}
# If at least this many states report a crop, a state without it can fairly be read as not growing it much.
ENOUGH = 8


def code_of(row):
    state = row["State_Name"].lower().replace(" islands", "").replace(" ut", "")
    if state == "ladakh" or state == "jammu and kashmir" and row["District_Name"].upper().startswith(("LEH", "KARGIL")): return "LA"
    if state not in CODES: raise SystemExit(f"unknown state: {state}")
    return CODES[state]


def main():
    area = defaultdict(lambda: defaultdict(float)); years = defaultdict(set)
    with open(sys.argv[1], encoding="utf-8") as f:
        for r in csv.DictReader(f):
            r = {k.strip(): (v or "").strip() for k, v in r.items()}
            code = code_of(r)
            years[code].add(int(r["Crop_Year"]))
            if r["Crop"] in NAMES: area[code, NAMES[r["Crop"]]][int(r["Crop_Year"])] += float(r["Area"] or 0)
    out, reported = {}, defaultdict(int)
    for code in sorted(years):
        recent = sorted(years[code])[-10:]
        avg = {c: sum(a for y, a in area[code, c].items() if y in recent) / max(1, len([y for y in area[code, c] if y in recent])) for (s, c) in list(area) if s == code}
        total = sum(avg.values()) or 1
        keep = sorted(((c, a) for c, a in avg.items() if a >= 20 and a / total >= 0.0005), key=lambda x: -x[1])
        out[code] = {"years": [recent[0], recent[-1]], "area": {c: round(a) for c, a in keep}}
        for c, _ in keep: reported[c] += 1
    covered = {c for c, n in reported.items() if n >= ENOUGH}
    for v in out.values(): v["absent"] = sorted(covered - set(v["area"]))
    print("states reporting each crop:", dict(sorted(reported.items(), key=lambda x: -x[1])))
    path = Path(__file__).resolve().parent.parent / "frontend/data/states.json"
    path.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(len(out), "states and territories;", path.stat().st_size, "bytes")
    for k, v in out.items(): print(k, v["years"], list(v["area"].items())[:6], "| no record:", v["absent"])


if __name__ == "__main__":
    main()
