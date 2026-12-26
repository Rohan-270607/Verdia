"""Live weather: fixed places only, odd replies refused, and no trouble when the service is down."""
import json
import re

import pytest

from backend import app as server
from backend import weather as w

DAYS = [f"2026-12-{d:02d}" for d in range(12, 32)] + ["2027-01-01"]


def reply(**change):
    d = {"hourly": {"temperature_2m": [20.0, 24.0] * 252, "relative_humidity_2m": [60, 80] * 252},
         "daily": {"time": DAYS, "temperature_2m_max": [28.4] * 21, "temperature_2m_min": [12.2] * 21, "precipitation_sum": [0.0] * 14 + [0, 1.24, 0, 0, 30, 0, 0]}}
    for k, v in change.items():
        group, name = k.split("__")
        d[group][name] = v
    return json.dumps(d).encode()


@pytest.fixture
def service(monkeypatch):
    now, calls, answers = [1000.0], [], [reply()]

    def fetch(state):
        calls.append(state)
        a = answers[min(len(calls), len(answers)) - 1]
        if isinstance(a, Exception):
            raise a
        return a
    monkeypatch.setattr(server, "weather", w.Weather(fetch, lambda: now[0]))
    return now, calls, answers


def test_a_normal_reply(client, service):
    body = client.get("/api/weather/PB").json()
    assert body["temperature"] == 22 and body["humidity"] == 70
    assert len(body["days"]) == 7 and body["days"][4] == {"date": "2026-12-30", "low": 12, "high": 28, "rain": 30.0} and body["days"][1]["rain"] == 1.2


def test_answers_are_kept_and_shared(client, service):
    now, calls, _ = service
    for _ in range(5):
        assert client.get("/api/weather/PB").status_code == 200
    client.get("/api/weather/TN")
    assert calls == ["PB", "TN"]
    now[0] += w.FRESH + 1
    client.get("/api/weather/PB")
    assert calls == ["PB", "TN", "PB"]


@pytest.mark.parametrize("bad", [OSError("no internet"), TimeoutError(), w.Unavailable(), b"", b"<html>", b"[]", b"null", b"\xff\xfe", b'{"hourly":{}}', reply(hourly__temperature_2m=[None] * 504),
                                 reply(hourly__relative_humidity_2m=["80"] * 504), reply(daily__precipitation_sum=[1] * 3), reply(daily__temperature_2m_max=[1e9] * 21), reply(hourly__temperature_2m=5)])
def test_no_service_or_a_strange_reply(client, service, bad):
    _, calls, answers = service
    answers[0] = bad
    for _ in range(3):
        r = client.get("/api/weather/PB")
        assert r.status_code == 503 and r.json() == {"error": "not available right now"}
    assert calls == ["PB"]  # it doesn't keep hammering a service that is down


def test_recent_weather_outlives_a_short_outage(client, service):
    now, _, answers = service
    answers.append(OSError())
    assert client.get("/api/weather/PB").status_code == 200
    now[0] += w.FRESH + 1
    assert client.get("/api/weather/PB").status_code == 200
    now[0] += w.STALE
    assert client.get("/api/weather/PB").status_code == 503


@pytest.mark.parametrize("path", ["XX", "pb", "", "PB/../../health", "https:%2F%2Fevil.example", "169.254.169.254", "PB%00", "PB?latitude=1&host=evil.example"])
def test_nobody_can_choose_where_the_server_goes(client, service, path):
    _, calls, _ = service
    r = client.get("/api/weather/" + path)
    assert "evil" not in r.text and set(calls) <= {"PB"}
    assert r.status_code == (200 if path.startswith("PB?") or path.endswith("health") else 404 if path == "" or "%2F" in path else 422)


def test_values_fit_the_wheels(client, service):
    _, _, answers = service
    answers[0] = reply(hourly__temperature_2m=[-20] * 504, hourly__relative_humidity_2m=[5] * 504)
    body = client.get("/api/weather/LA").json()
    assert body["temperature"] == 5 and body["humidity"] == 20


def test_rate_limited(client, service, monkeypatch):
    monkeypatch.setattr(server.limiter, "limit", 1)
    assert [client.get("/api/weather/PB").status_code for _ in range(2)] == [200, 429]


def test_every_state_has_a_place_in_india():
    assert set(w.PLACES) == set(server.State.__args__)
    assert all(6 < lat < 37 and 68 < lon < 98 for lat, lon in w.PLACES.values())
    assert re.fullmatch(r"[a-z.\-]+", w.HOST)
