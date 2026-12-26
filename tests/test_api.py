import json

import pytest
from conftest import FARM

from backend.app import State, model, planner, states

STATES = State.__args__
FACTORS = {"rain", "temp", "humidity", "ph", "nitrogen", "phosphorus", "potassium"}
LIMITS = {"n": (0, 140), "p": (0, 145), "k": (0, 205), "ph": (3.5, 9.5), "temperature": (5, 42), "humidity": (14, 100), "rainfall": (0, 300)}


def test_health_and_crops(client):
    assert client.get("/api/health").json() == {"status": "ok", "crops": 22}
    crops = client.get("/api/crops").json()["crops"]
    assert len(crops) == 22 and {"id": "rice", "name": "Rice"} in crops


@pytest.mark.parametrize("state", STATES)
def test_every_state_gets_three_crops(client, state):
    r = client.post("/api/recommend", json={**FARM, "state": state})
    assert r.status_code == 200
    body = r.json()
    recs = body["recommendations"]
    assert len(recs) == 3 and len({c["crop_id"] for c in recs}) == 3
    assert [c["score"] for c in recs] == sorted((c["score"] for c in recs), reverse=True)
    for c in recs:
        assert set(c) == {"crop_id", "score", "risk", "reasons", "grown_in_state", "sow"}
        assert c["crop_id"] in model.classes and 0 <= c["score"] <= 1 and c["risk"] in ("low", "medium", "high")
        assert c["grown_in_state"] in (True, False, None)
        assert c["sow"] == planner.plan(c["crop_id"], state, FARM)["seasons"][0]["sow"]
        assert 1 <= len(c["reasons"]) <= 3 and len({x["factor"] for x in c["reasons"]}) == len(c["reasons"])
        assert all(x["factor"] in FACTORS and x["fit"] in ("low", "ok", "high") for x in c["reasons"])
    assert not set(body["also_grown"]) & set(model.classes)


def test_rice_in_a_wet_warm_delta(client):
    top = client.post("/api/recommend", json=FARM).json()["recommendations"][0]
    assert top["crop_id"] == "rice" and top["risk"] == "low" and top["grown_in_state"] is True


def test_failed_rain_changes_the_answer(client):
    wet = client.post("/api/recommend", json=FARM).json()["recommendations"]
    dry = client.post("/api/recommend", json={**FARM, "rainfall": 59}).json()["recommendations"]
    assert [c["crop_id"] for c in wet] != [c["crop_id"] for c in dry]
    assert dry[0]["crop_id"] != "rice"


@pytest.mark.parametrize("field", LIMITS)
def test_limits_are_exact(client, field):
    lo, hi = LIMITS[field]
    for good in (lo, hi):
        assert client.post("/api/recommend", json={**FARM, field: good}).status_code == 200
    for bad in (lo - 0.01, hi + 0.01, -1e308, 1e308):
        r = client.post("/api/recommend", json={**FARM, field: bad})
        assert r.status_code == 422 and r.json() == {"error": "invalid input", "fields": [field]}


@pytest.mark.parametrize("bad", ["75", "", None, True, [], {}, [1], "NaN"])
@pytest.mark.parametrize("field", ["n", "ph", "rainfall"])
def test_only_numbers_are_accepted(client, field, bad):
    assert client.post("/api/recommend", json={**FARM, field: bad}).status_code == 422


@pytest.mark.parametrize("raw", ["NaN", "Infinity", "-Infinity", "1e999"])
def test_not_a_number_and_infinity(client, raw):
    body = json.dumps(FARM).replace('"n": 75', f'"n": {raw}')
    assert client.post("/api/recommend", content=body, headers={"content-type": "application/json"}).status_code == 422


@pytest.mark.parametrize("state", ["", "wb", "XX", "WB ", None, 5, "Punjab", "'; DROP TABLE farms;--"])
def test_unknown_states(client, state):
    assert client.post("/api/recommend", json={**FARM, "state": state}).status_code == 422


def test_missing_and_extra_fields(client):
    for field in FARM:
        assert client.post("/api/recommend", json={k: v for k, v in FARM.items() if k != field}).status_code == 422
    assert client.post("/api/recommend", json={**FARM, "admin": True}).status_code == 422


@pytest.mark.parametrize("body", [b"", b"{", b"[]", b"null", b"\xff\xfe", b'{"n":1,"n":2}', b"[" * 900])
def test_broken_json(client, body):
    r = client.post("/api/recommend", content=body, headers={"content-type": "application/json"})
    assert r.status_code == 422 and r.json()["error"] == "invalid input"


def test_wrong_method_and_address(client):
    assert client.get("/api/recommend").status_code in (404, 405)
    assert client.get("/api/nothing").json() == {"error": "not found"}


def test_same_question_same_answer(client):
    assert client.post("/api/recommend", json=FARM).content == client.post("/api/recommend", json=FARM).content


def test_state_records_look_right():
    top = {s: next(iter(states[s]["area"])) for s in ("PB", "UP", "WB", "KL", "GJ", "RJ")}
    assert top == {"PB": "wheat", "UP": "wheat", "WB": "rice", "KL": "coconut", "GJ": "cotton", "RJ": "mustard"}
