"""Crop plans make sense, and the browser's offline copy gives the same ones as the server."""
import itertools
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from backend.app import State, model, planner, states
from backend.plan import ORDER, PULSES, gap

ROOT = Path(__file__).resolve().parent.parent
STATES = State.__args__
SOILS = [{"n": 75, "p": 40, "k": 40, "ph": 7}, {"n": 0, "p": 0, "k": 0, "ph": 3.5}, {"n": 140, "p": 145, "k": 205, "ph": 9.5}, {"n": 35.5, "p": 30, "k": 28, "ph": 6.9}]
ASK = {"crop": "rice", "state": "WB", **SOILS[0]}
EVERY = list(itertools.product(planner.crops, STATES))


def test_every_crop_in_every_state():
    for i, (crop, state) in enumerate(EVERY):
        p = planner.plan(crop, state, SOILS[i % 4])
        assert p["seasons"], (crop, state)
        for s in p["seasons"]:
            assert s["sow"] and s["harvest"] and all(1 <= m <= 12 for m in s["sow"] + s["harvest"])
            assert s["season"] in ("trees", *ORDER) and (s["season"] == "trees") <= (s["next"] is None)
            if s["next"]:
                ids = [c["crop_id"] for c in s["next"]["crops"]]
                assert 1 <= len(ids) <= 3 and len(set(ids)) == len(ids) and crop not in ids
                assert all(c["pulse"] == (c["crop_id"] in PULSES) for c in s["next"]["crops"])
        assert [x["factor"] for x in p["soil"]] in (["ph"], ["nitrogen", "phosphorus", "potassium", "ph"])


def test_the_next_crop_can_be_sown_in_time():
    for crop, state in EVERY:
        for s in planner.plan(crop, state, SOILS[0])["seasons"]:
            if s["next"] and s["next"]["season"] != s["season"]:
                ready = s["harvest"][0] if len(s["harvest"]) <= 3 else s["harvest"][len(s["harvest"]) // 2]
                for c in s["next"]["crops"]:
                    assert gap(ready, planner.when(c["crop_id"], s["next"]["season"], planner.plan(crop, state, SOILS[0])["records_from"])["sow"][-1]) <= 8


def after(crop, state):
    n = planner.plan(crop, state, SOILS[0])["seasons"][0]["next"]
    return n["season"], [c["crop_id"] for c in n["crops"]]


def test_well_known_rotations():
    assert after("rice", "PB") == ("rabi", ["wheat", "mustard", "chickpea"])
    assert after("wheat", "UP") == ("summer", ["mungbean"])
    assert after("mustard", "RJ")[1][0] == "mothbeans"
    assert after("rice", "WB")[1][0] == "mustard"
    assert planner.plan("coconut", "KL", SOILS[0])["seasons"][0]["next"] is None


def test_known_sowing_times():
    when = lambda c, s: [(x["season"], x["sow"]) for x in planner.plan(c, s, SOILS[0])["seasons"]]  # noqa: E731
    assert when("wheat", "PB") == [("rabi", [11, 12])] and when("wheat", "LA") == [("kharif", [4, 5])]
    assert when("rice", "WB") == [("kharif", [6, 7]), ("summer", [12, 1])]
    assert when("cotton", "PB") == [("kharif", [4, 5])] and when("cotton", "MH") == [("kharif", [6, 7])]


def test_soil_advice_points_the_right_way():
    fit = lambda crop, soil: {x["factor"]: x["fit"] for x in planner.plan(crop, "MH", soil)["soil"]}  # noqa: E731
    assert fit("rice", SOILS[0]) == {"nitrogen": "ok", "phosphorus": "ok", "potassium": "ok", "ph": "ok"}
    assert fit("rice", SOILS[1]) == {"nitrogen": "low", "phosphorus": "low", "potassium": "low", "ph": "low"}
    assert fit("rice", SOILS[2])["nitrogen"] == "high" and fit("chickpea", SOILS[0])["nitrogen"] == "high"  # pulses need little nitrogen
    assert fit("tea", SOILS[0]) == {"ph": "high"} and fit("wheat", SOILS[0]) == {"ph": "ok"}


def test_endpoint(client):
    r = client.post("/api/plan", json=ASK)
    assert r.status_code == 200 and r.json() == planner.plan("rice", "WB", SOILS[0])
    for bad in ({**ASK, "crop": "weed"}, {**ASK, "crop": None}, {**ASK, "state": "XX"}, {**ASK, "n": 141}, {**ASK, "ph": "7"}, {**ASK, "temperature": 20}, {k: v for k, v in ASK.items() if k != "crop"}):
        assert client.post("/api/plan", json=bad).status_code == 422, bad
    assert client.post("/api/plan", content=b"[]").status_code == 422 and client.get("/api/plan").status_code in (404, 405)


def test_endpoint_counts_towards_the_rate_limit(client, monkeypatch):
    from backend import app as server
    monkeypatch.setattr(server.limiter, "limit", 2)
    assert [client.post("/api/plan", json=ASK).status_code for _ in range(3)] == [200, 200, 429]


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
def test_browser_copy_agrees_with_server(tmp_path):
    cases = [{"crop": c, "state": s, **SOILS[i % 4]} for i, (c, s) in enumerate(EVERY)]
    (tmp_path / "cases.json").write_text(json.dumps(cases))
    data = (ROOT / "frontend/data").as_uri()
    (tmp_path / "run.mjs").write_text(f"""import {{readFileSync}} from 'fs';import {{plan,sowing}} from '{(ROOT / 'frontend/plan.js').as_uri()}';
const [m,s,c]=['model','states','calendar'].map(f=>JSON.parse(readFileSync(new URL('{data}/'+f+'.json'))));
console.log(JSON.stringify(JSON.parse(readFileSync('{(tmp_path / 'cases.json').as_posix()}')).map(q=>[plan(m,s,c,q),sowing(c,q.crop,q.state)])))""")
    out = json.loads(subprocess.run(["node", str(tmp_path / "run.mjs")], capture_output=True, text=True, check=True, cwd=tmp_path).stdout)
    for q, (js, sow) in zip(cases, out):
        assert sow == planner.sowing(q["crop"], q["state"]) == js["seasons"][0]["sow"]
        assert planner.plan(q["crop"], q["state"], {k: q[k] for k in ("n", "p", "k", "ph")}) == js, q
    assert model.ranges and states
