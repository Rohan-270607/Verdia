"""The model behaves, and the browser's offline copy gives the same answers as the server."""
import csv
import json
import random
import shutil
import subprocess
from pathlib import Path

import pytest

from backend.app import State, model, states
from backend.model import also_grown

ROOT = Path(__file__).resolve().parent.parent
FIELDS = ["n", "p", "k", "temperature", "humidity", "ph", "rainfall"]
BOUNDS = [(0, 140), (0, 145), (0, 205), (5, 42), (14, 100), (3.5, 9.5), (0, 300)]


def farms(count, seed=5):
    r = random.Random(seed)
    out = [[r.choice(b) if r.random() < 0.08 else round(r.uniform(*b), 1) for b in BOUNDS] for _ in range(count)]
    return [(x, r.choice(State.__args__)) for x in out]


def test_known_farms_are_recognised():
    rows = list(csv.reader(open(ROOT / "ml/data/crop_recommendation.csv", encoding="utf-8")))[1:]
    right = sum(model.rank([float(v) for v in r[:7]])[0]["crop_id"] == r[7] for r in rows[::7])
    assert right / len(rows[::7]) > 0.97


def test_reported_accuracy_is_present_and_honest():
    m = model.metrics
    assert m["test_rows"] == 440 and m["shipped"]["clean"][0] > 0.97
    assert m["shipped"]["rough_10pct"][0] < m["shipped"]["clean"][0]  # rough inputs are harder, and we say so


def test_scores_stay_in_range_everywhere():
    for x, state in farms(300):
        for c in model.recommend(x, state, states, count=22):
            assert 0 <= c["score"] <= 1 and c["reasons"]


def test_local_records_never_lift_a_crop():
    for x, state in farms(60):
        base = {c["crop_id"]: c["score"] for c in model.rank(x)}
        assert all(c["score"] <= base[c["crop_id"]] + 1e-9 for c in model.recommend(x, state, states, count=22))


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
def test_browser_copy_agrees_with_server(tmp_path):
    cases = farms(400)
    (tmp_path / "cases.json").write_text(json.dumps([{**dict(zip(FIELDS, x)), "state": s} for x, s in cases]))
    data = (ROOT / "frontend/data").as_uri()
    script = f"""import {{readFileSync}} from 'fs';import {{recommend}} from '{(ROOT / 'frontend/model.js').as_uri()}';
const read=u=>JSON.parse(readFileSync(new URL(u)));const m=read('{data}/model.json'),s=read('{data}/states.json');
console.log(JSON.stringify(JSON.parse(readFileSync('{(tmp_path / 'cases.json').as_posix()}')).map(f=>recommend(m,s,f))))"""
    (tmp_path / "run.mjs").write_text(script)
    out = json.loads(subprocess.run(["node", str(tmp_path / "run.mjs")], capture_output=True, text=True, check=True, cwd=tmp_path).stdout)
    for (x, state), js in zip(cases, out):
        py = {"recommendations": model.recommend(x, state, states), "also_grown": also_grown(states, model, state)}
        for a, b in zip(py["recommendations"], js["recommendations"]):
            assert abs(a.pop("score") - b.pop("score")) <= 0.0011
        assert py == js, (x, state)
