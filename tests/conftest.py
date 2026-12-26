import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from backend import app as server  # noqa: E402

FARM = {"n": 75, "p": 40, "k": 40, "ph": 7.0, "temperature": 27, "humidity": 83, "rainfall": 235, "state": "WB"}


@pytest.fixture
def client():
    server.limiter.hits.clear()
    return TestClient(server.app, base_url="http://localhost", raise_server_exceptions=False)
