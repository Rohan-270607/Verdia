"""Train the crop model and write it as plain JSON (no pickle), so the app needs no ML library to run.

    python ml/train.py

Data: ml/data/crop_recommendation.csv, 2,200 rows, 22 crops, 100 rows each.
"""
import csv, json, sys
from pathlib import Path
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import train_test_split

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from backend.model import CropModel  # noqa: E402

FEATURES = ["n", "p", "k", "temperature", "humidity", "ph", "rainfall"]
SEED = 42

rows = list(csv.reader(open(ROOT / "ml/data/crop_recommendation.csv", encoding="utf-8")))[1:]
X = np.array([[float(v) for v in r[:7]] for r in rows])
y = np.array([r[7].strip() for r in rows])


lo, hi = X.min(0), X.max(0)


def rough(X, sd, seed):
    """The same farms, described the way a farmer would estimate them."""
    return np.clip(X + np.random.default_rng(seed).normal(0, sd, X.shape) * (hi - lo), lo, hi)


def train(X, y, copies=4):
    """The source data is unusually tidy, so the forest also learns from roughened copies of the training rows."""
    Xa = np.vstack([X] + [rough(X, 0.08, 10 + i) for i in range(copies)])
    m = RandomForestClassifier(n_estimators=40, min_samples_leaf=8 if copies else 3, max_features=3, random_state=SEED, n_jobs=-1)
    return m.fit(Xa, np.concatenate([y] * (copies + 1)))


def export(model, X, y):
    classes, trees = list(model.classes_), []
    for est in model.estimators_:
        t, nodes = est.tree_, []
        for i in range(t.node_count):
            if t.children_left[i] == -1:
                v = t.value[i][0] / t.value[i][0].sum()
                nodes.append([[int(c), round(float(v[c]), 3)] for c in np.nonzero(v > 0.004)[0]])
            else:
                nodes.append([int(t.feature[i]), round(float(t.threshold[i]), 3), int(t.children_left[i]), int(t.children_right[i])])
        trees.append(nodes)
    # The range each crop was seen growing in: the middle 96% of its rows.
    ranges = {c: {f: [round(float(np.percentile(X[y == c][:, j], q)), 2) for q in (2, 98)] for j, f in enumerate(FEATURES)} for c in classes}
    limits = {f: [round(float(lo[j]), 2), round(float(hi[j]), 2)] for j, f in enumerate(FEATURES)}
    return {"features": FEATURES, "classes": classes, "ranges": ranges, "limits": limits, "metrics": {}, "trees": trees}


def score(app_model, X, y):
    """Top-1 and top-3 accuracy of the finished scoring that the app uses, not just of the forest."""
    ranked = [[r["crop_id"] for r in app_model.rank(list(map(float, x)))[:3]] for x in X]
    return [round(float(np.mean([t in r[:k] for r, t in zip(ranked, y)])), 3) for k in (1, 3)]


# ---- measure on 440 rows that were never used for training ----
Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.2, stratify=y, random_state=SEED)
plain, final = (CropModel(export(train(Xtr, ytr, c), Xtr, ytr)) for c in (0, 4))
metrics = {"test_rows": len(yte)}
for name, m in (("without_rough_training", plain), ("shipped", final)):
    metrics[name] = {"clean": score(m, Xte, yte), "rough_5pct": score(m, rough(Xte, 0.05, 99), yte), "rough_10pct": score(m, rough(Xte, 0.10, 99), yte)}
metrics["how_to_read"] = "[top-1, top-3] share correct. rough_10pct: every input shifted at random, standard deviation 10% of its full range."

# ---- final model uses every row ----
out = export(train(X, y), X, y)
out["metrics"] = metrics
path = ROOT / "frontend/data/model.json"
path.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
print(json.dumps(metrics, indent=1), path.stat().st_size // 1024, "KB", sum(map(len, out["trees"])), "nodes")
