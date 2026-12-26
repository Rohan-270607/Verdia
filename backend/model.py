"""Crop scoring. Plain Python: no ML library or pickle is needed to run the app.

A random forest says how much a farm looks like each crop's farms. A range check says whether the weather and
soil suit that crop, and gives the risk and the reasons. frontend/model.js does the same sums for offline use,
and tests/test_model.py checks that the two agree.
"""
import json
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "frontend" / "data"
# request field, name used in reasons, how far outside a crop's range still counts for something, fixable with fertiliser
FACTORS = [("n", "nitrogen", 80, True), ("p", "phosphorus", 60, True), ("k", "potassium", 60, True), ("temperature", "temp", 11, False),
           ("humidity", "humidity", 32, False), ("ph", "ph", 1.9, False), ("rainfall", "rain", 75, False)]
LOCAL = {True: 1.0, None: 0.9, False: 0.65}  # grown in the state, records can't tell, no record of it
OK = 0.85  # this close to the crop's range counts as right for it


class CropModel:
    def __init__(self, data):
        self.classes, self.trees, self.ranges, self.limits, self.metrics = (data[k] for k in ("classes", "trees", "ranges", "limits", "metrics"))

    def probabilities(self, x):
        total = [0.0] * len(self.classes)
        for tree in self.trees:
            node = tree[0]
            while node and not isinstance(node[0], list):
                node = tree[node[2] if x[node[0]] <= node[1] else node[3]]
            for c, p in node:
                total[c] += p
        return [t / len(self.trees) for t in total]

    def rank(self, x):
        """Every crop, best first."""
        probs = self.probabilities(x)
        top = max(probs) or 1.0
        out = []
        for i, crop in enumerate(self.classes):
            product, risk_fit, checks = 1.0, 1.0, []
            for j, (field, name, span, fixable) in enumerate(FACTORS):
                lo, hi = self.ranges[crop][field]
                fit = max(0.0, 1 - max(lo - x[j], x[j] - hi, 0.0) / span)
                product *= 0.5 + 0.5 * fit if fixable else fit
                if not fixable:
                    risk_fit = min(risk_fit, fit)
                centre = abs(x[j] - (lo + hi) / 2) / max(hi - lo, 1e-6)
                checks.append((name, "ok" if fit >= OK else "low" if x[j] < lo else "high", fit, centre, fixable))
            score = product ** 0.5 * (0.5 + 0.5 * probs[i] / top)
            out.append({"crop_id": crop, "score": round(score, 3), "risk": "low" if risk_fit >= OK else "medium" if risk_fit >= 0.5 else "high",
                        "reasons": reasons(checks), "_exact": score})
        out.sort(key=lambda r: (-r["_exact"], r["crop_id"]))
        return out

    def recommend(self, x, state=None, states=None, count=3):
        """Best crops for a farm. Crops with no record of being grown in the state are marked down a little:
        seed, buyers and know-how are harder to find there. This never lifts a crop, and never changes its risk."""
        out = self.rank(x)
        for r in out:
            grown = grown_in(states or {}, state, r["crop_id"])
            r["_exact"] *= LOCAL[grown] if states else 1
            r.update(score=round(r["_exact"], 3), grown_in_state=grown)
        out.sort(key=lambda r: (-r["_exact"], r["crop_id"]))
        return [{k: v for k, v in r.items() if k != "_exact"} for r in out[:count]]


def reasons(checks):
    """What holds the crop back first, then what suits it best. Nutrients only when clearly off, since fertiliser can fix them."""
    bad = sorted((c for c in checks if c[1] != "ok" and (not c[4] or c[2] < 0.6)), key=lambda c: (c[4], c[2], c[0]))[:2]
    good = sorted((c for c in checks if c[1] == "ok" and not c[4]), key=lambda c: (c[3], c[0]))[: max(1, 3 - len(bad))]
    return [{"factor": c[0], "fit": c[1]} for c in bad + good][:3]


def load():
    model = CropModel(json.loads((DATA / "model.json").read_text(encoding="utf-8")))
    states = json.loads((DATA / "states.json").read_text(encoding="utf-8"))
    return model, states


def grown_in(states, state, crop):
    """True or False from the government records, or None when they can't tell."""
    s = states.get(state)
    if not s:
        return None
    return True if crop in s["area"] else False if crop in s["absent"] else None


def also_grown(states, model, state):
    """Major crops of the state that the model has no data for, so the app can say so instead of hiding them."""
    s = states.get(state)
    return [c for c in list(s["area"])[:4] if c not in model.classes] if s else []
