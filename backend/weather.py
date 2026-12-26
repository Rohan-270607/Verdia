"""Live weather for each state from Open-Meteo (free, no key, data under CC BY 4.0).

The browser never talks to the weather service: only this file does, and only with the fixed places below, so nobody can
make the server fetch anything else. Answers are kept for half an hour. Without internet the app carries on without it.
"""
import http.client
import json
import threading
import time

# One farming area in each state: latitude, longitude
PLACES = {"AP": (16.3, 80.4), "AR": (28.1, 95.3), "AS": (26.3, 92.7), "BR": (25.9, 85.8), "CG": (21.2, 81.6), "GA": (15.4, 74.0), "GJ": (22.3, 70.8), "HR": (29.7, 77.0), "HP": (31.7, 76.9),
          "JH": (23.4, 85.3), "KA": (15.5, 75.0), "KL": (10.5, 76.2), "MP": (23.2, 77.4), "MH": (19.9, 75.3), "MN": (24.8, 93.9), "ML": (25.6, 91.9), "MZ": (23.7, 92.7), "NL": (25.9, 93.7),
          "OD": (20.5, 85.9), "PB": (30.9, 75.9), "RJ": (26.9, 75.8), "SK": (27.3, 88.6), "TN": (10.8, 79.1), "TS": (18.0, 79.6), "TR": (23.8, 91.3), "UP": (26.8, 80.9), "UK": (29.0, 79.5),
          "WB": (23.2, 87.9), "AN": (11.6, 92.7), "CH": (30.7, 76.8), "DD": (20.4, 73.0), "DL": (28.6, 77.1), "JK": (34.0, 74.8), "LA": (34.2, 77.6), "LD": (10.6, 72.6), "PY": (11.9, 79.8)}
HOST = "api.open-meteo.com"
QUERY = "/v1/forecast?latitude={}&longitude={}&hourly=temperature_2m,relative_humidity_2m&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&past_days=14&forecast_days=7&timezone=Asia%2FKolkata"
FRESH, STALE, RETRY = 1800, 6 * 3600, 60  # seconds: serve as is, serve if the service is down, wait after a failure
MAX_BYTES = 300_000


class Unavailable(Exception):
    pass


def fetch(state):
    """The raw reply. Certificates are checked, redirects are not followed and the size is capped."""
    c = http.client.HTTPSConnection(HOST, timeout=5)
    try:
        c.request("GET", QUERY.format(*PLACES[state]), headers={"accept": "application/json", "user-agent": "verdia"})
        r = c.getresponse()
        body = r.read(MAX_BYTES + 1)
        if r.status != 200 or len(body) > MAX_BYTES:
            raise Unavailable
        return body
    finally:
        c.close()


def numbers(values, lo, hi, least):
    """Only real numbers in a believable range count, and there must be enough of them."""
    good = [float(v) for v in values if isinstance(v, (int, float)) and not isinstance(v, bool) and lo <= v <= hi]
    if len(good) < least:
        raise Unavailable
    return good


def read(body):
    data = json.loads(body)
    hourly, daily = data["hourly"], data["daily"]
    days = [numbers([daily[k][-7:][i] for k in ("temperature_2m_min", "temperature_2m_max")], -50, 60, 2) + numbers([daily["precipitation_sum"][-7:][i]], 0, 2000, 1) for i in range(7)]
    mean = {k: sum(v) / len(v) for k, v in {"t": numbers(hourly["temperature_2m"], -50, 60, 200), "h": numbers(hourly["relative_humidity_2m"], 0, 100, 200)}.items()}
    return {
        "temperature": round(min(42, max(5, mean["t"])) * 2) / 2,  # the average over three weeks, on the app's own scale
        "humidity": round(min(100, max(20, mean["h"]))),
        "days": [{"date": str(daily["time"][-7:][i])[:10], "low": round(lo), "high": round(hi), "rain": round(rain, 1)} for i, (lo, hi, rain) in enumerate(days)],
    }


class Weather:
    def __init__(self, fetch=fetch, clock=time.monotonic):
        self.fetch, self.clock = fetch, clock
        self.kept, self.failed, self.locks = {}, {}, {s: threading.Lock() for s in PLACES}

    def get(self, state):
        if state in self.kept and self.clock() - self.kept[state][0] < FRESH:
            return self.kept[state][1]
        if not self.locks[state].acquire(timeout=6):  # one request at a time for each state
            raise Unavailable
        try:
            now = self.clock()
            if state in self.kept and now - self.kept[state][0] < FRESH:
                return self.kept[state][1]
            if now - self.failed.get(state, -RETRY) >= RETRY:
                try:
                    self.kept[state] = (now, read(self.fetch(state)))
                    return self.kept[state][1]
                except (Unavailable, OSError, http.client.HTTPException, ValueError, KeyError, IndexError, TypeError, AttributeError):
                    self.failed[state] = self.clock()
            if state in self.kept and now - self.kept[state][0] < STALE:
                return self.kept[state][1]
            raise Unavailable
        finally:
            self.locks[state].release()
