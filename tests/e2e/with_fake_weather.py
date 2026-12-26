"""The real server with a stand-in for the weather service, so browser tests give the same result with or without internet."""
import json

from backend import app as server
from backend.weather import Weather

DAYS = [f"2026-12-{d:02d}" for d in range(12, 32)] + ["2027-01-01"]
RAIN = [0] * 14 + [0, 4.2, 48, 12, 0.4, 0, 0]


def fetch(_):
    return json.dumps({"hourly": {"temperature_2m": [14, 19] * 252, "relative_humidity_2m": [55, 72] * 252},
                       "daily": {"time": DAYS, "temperature_2m_max": [22] * 21, "temperature_2m_min": [8] * 21, "precipitation_sum": RAIN}})


server.weather = Weather(fetch)
app = server.app
