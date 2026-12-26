"""Crop plan: when to sow, what the soil needs for one crop, and what to grow after it.

frontend/plan.js does the same for offline use, and tests/test_plan.py checks that the two agree.
"""
import json

from .model import DATA, FACTORS, OK, grown_in

ORDER = ["kharif", "rabi", "summer"]
PULSES = {"chickpea", "pigeonpeas", "mungbean", "blackgram", "lentil", "mothbeans", "kidneybeans"}  # these put nitrogen back in the soil
NEARBY = {"DL": "HR", "LD": "KL"}  # no government records of their own
SPAN = {name: (field, span) for field, name, span, _ in FACTORS}


def gap(a, b):
    """Months from a forward to b."""
    return (b - a) % 12


class Planner:
    def __init__(self, model, states, calendar):
        self.model, self.states = model, states
        self.months, self.seasons, self.ph = calendar["months"], calendar["seasons"], calendar["soil_ph"]
        self.crops = sorted(self.months)

    def when(self, crop, season, place):
        m = self.months[crop][season]
        return m.get(place) or m[""]

    def seasons_of(self, crop, place):
        """The crop's seasons in this state, biggest first. All of India if the state has no record."""
        if "trees" in self.months[crop]:
            return {"trees": 1.0}
        return self.seasons.get(place, {}).get(crop) or self.seasons["IN"][crop]

    def sowing(self, crop, state):
        """Sowing months in the crop's main season there."""
        place = NEARBY.get(state, state)
        return self.when(crop, next(iter(self.seasons_of(crop, place))), place)["sow"]

    def soil(self, crop, soil):
        ranges = self.model.ranges.get(crop) or {"ph": self.ph[crop]}
        out = []
        for name in ("nitrogen", "phosphorus", "potassium", "ph"):
            field, span = SPAN[name]
            if field in ranges:
                (lo, hi), x = ranges[field], soil[field]
                fit = 1 - max(lo - x, x - hi, 0.0) / span
                out.append({"factor": name, "fit": "ok" if fit >= OK else "low" if x < lo else "high"})
        return out

    def after(self, crop, season, place):
        """Up to three crops for the next season that has any, by area in the state. After a crop that isn't a pulse, one of them is a pulse if the state grows one."""
        harvest = self.when(crop, season, place)["harvest"]
        ready = harvest[0] if len(harvest) <= 3 else harvest[len(harvest) // 2]  # long harvests keep the field busy
        area = self.states[place]["area"]
        few = sum(area.values()) * 0.002  # too rare in the state to suggest, unless it helps the soil
        for i in (1, 2, 3):
            s = ORDER[(ORDER.index(season) + i) % 3]
            found = []
            for c, a in area.items():
                share = 0 if c == crop or s not in self.months[c] or a < few and c not in PULSES else self.seasons[place].get(c, {}).get(s, 0)
                if share and (i == 3 or gap(ready, self.when(c, s, place)["sow"][-1]) <= 8):
                    found.append((round(a * share, 1), c))
            if found:
                found.sort(key=lambda f: (-f[0], f[1]))
                total, best = sum(f[0] for f in found), found[:3]
                pulse = next((f for f in found if f[1] in PULSES), None)
                if pulse and crop not in PULSES and pulse not in best:
                    best = best[:2] + [pulse]
                return {"season": s, "crops": [{"crop_id": c, "pulse": c in PULSES, "common": a / total >= 0.1} for a, c in best]}
        return None

    def plan(self, crop, state, soil):
        place = NEARBY.get(state, state)
        return {
            "crop_id": crop,
            "grown_in_state": grown_in(self.states, state, crop),
            "records_from": place,
            "seasons": [{"season": s, "share": share, **self.when(crop, s, place), "next": None if s == "trees" else self.after(crop, s, place)} for s, share in self.seasons_of(crop, place).items()],
            "soil": self.soil(crop, soil),
        }


def load_planner(model, states):
    return Planner(model, states, json.loads((DATA / "calendar.json").read_text(encoding="utf-8")))
