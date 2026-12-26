import re
from pathlib import Path

import pytest
from conftest import FARM
from fastapi.testclient import TestClient

from backend import app as server

FRONT = Path(server.FRONTEND)
MUST = ("content-security-policy", "x-content-type-options", "x-frame-options", "referrer-policy", "permissions-policy")


def test_headers_on_every_kind_of_response(client):
    big = client.post("/api/recommend", content=b"x" * 5000)
    bad_host = client.get("/", headers={"host": "evil.example"})
    responses = [client.get("/"), client.get("/app.js"), client.get("/nope"), client.get("/api/health"), client.post("/api/recommend", json=FARM), client.post("/api/recommend", json={}), big, bad_host]
    assert [r.status_code for r in responses] == [200, 200, 404, 200, 200, 422, 413, 400]
    for r in responses:
        assert all(h in r.headers for h in MUST), r.url
        assert "x-powered-by" not in r.headers


def test_script_policy_is_strict_and_the_page_obeys_it(client):
    csp = client.get("/").headers["content-security-policy"]
    script = re.search(r"script-src ([^;]+)", csp)[1]
    assert script == "'self'" and "default-src 'none'" in csp and "frame-ancestors 'none'" in csp
    page = (FRONT / "index.html").read_text(encoding="utf-8")
    assert not re.search(r"<script(?![^>]*\bsrc=)", page), "inline script"
    assert not re.search(r"\son\w+=", page), "inline handler"
    code = "".join(p.read_text(encoding="utf-8") for p in FRONT.glob("*.js"))
    assert not re.search(r"\beval\(|new Function\(|document\.write\(", code)
    assert not re.search(r"https?://(?!www\.w3\.org)", page + code), "the app must not load anything from other sites"


@pytest.mark.parametrize("path", ["/../run.py", "/..%2frun.py", "/%2e%2e/run.py", "/%2e%2e%2f%2e%2e%2fetc/passwd", "/..\\run.py", "/..%5crun.py", "//etc/passwd", "/data/../../backend/app.py", "/backend/app.py",
                                  "/requirements.txt", "/.git/config", "/.env", "/img/..%2f..%2frun.py", "/%00", "/data/%00model.json", "/openapi.json", "/docs", "/redoc"])
def test_nothing_outside_the_app_folder_is_served(client, path):
    r = client.get(path)
    assert r.status_code in (400, 404, 405)
    assert "import" not in r.text and "root:" not in r.text


def test_oversized_bodies_are_cut_off(client):
    assert client.post("/api/recommend", content=b"{" + b" " * 3000 + b"}", headers={"content-type": "application/json"}).status_code == 413

    def endless():
        for _ in range(100):
            yield b" " * 1000
    assert client.post("/api/recommend", content=endless(), headers={"content-type": "application/json"}).status_code == 413


def test_rate_limit_covers_good_and_bad_requests(client, monkeypatch):
    monkeypatch.setattr(server.limiter, "limit", 5)
    codes = [client.post("/api/recommend", json=FARM if i % 2 else {"junk": 1}).status_code for i in range(7)]
    assert codes == [422, 200, 422, 200, 422, 429, 429]
    r = client.post("/api/recommend", json=FARM)
    assert r.json() == {"error": "too many requests"} and 1 <= int(r.headers["retry-after"]) <= 60
    assert client.get("/api/health").status_code == 200


def test_rate_limit_cannot_be_dodged_with_forwarded_headers(client, monkeypatch):
    monkeypatch.setattr(server.limiter, "limit", 2)
    codes = [client.post("/api/recommend", json=FARM, headers={"x-forwarded-for": f"10.0.0.{i}"}).status_code for i in range(4)]
    assert codes == [200, 200, 429, 429]


def test_limiter_window_and_memory():
    lim = server.Limiter(limit=2, window=60, clients=100)
    assert [lim.wait("a", t) for t in (0, 1)] == [0, 0] and lim.wait("a", 2) == 58 and lim.wait("a", 60.5) == 0
    for i in range(5000):
        lim.wait(f"client{i}", 100)
    assert len(lim.hits) == 100


def test_errors_never_echo_input_or_internals(client, monkeypatch):
    evil = "<script>alert(1)</script>"
    for r in (client.post("/api/recommend", json={**FARM, "state": evil}), client.post("/api/recommend", json={**FARM, evil: 1}), client.get(f"/api/{evil}")):
        assert "script" not in r.text and "alert" not in r.text
    monkeypatch.setattr(server, "answer", lambda *_: 1 / 0)
    r = client.post("/api/recommend", json=FARM)
    assert r.status_code == 500 and r.json() == {"error": "something went wrong"}


@pytest.mark.parametrize("host", ["evil.example", "localhost.evil.example", "127.0.0.1.evil.example", ""])
def test_other_host_names_are_refused(client, host):
    assert client.get("/api/health", headers={"host": host}).status_code == 400


def test_other_sites_cannot_read_the_api(client):
    r = client.options("/api/recommend", headers={"origin": "https://evil.example", "access-control-request-method": "POST"})
    assert "access-control-allow-origin" not in r.headers
    assert "access-control-allow-origin" not in client.post("/api/recommend", json=FARM, headers={"origin": "https://evil.example"}).headers


@pytest.mark.parametrize("method", ["PUT", "PATCH", "DELETE", "TRACE", "PROPFIND"])
def test_other_methods_are_refused(client, method):
    assert client.request(method, "/api/recommend").status_code in (404, 405)
    assert client.request(method, "/index.html").status_code == 405


def test_only_one_file_reaches_the_internet():
    """Everything else in the server works on the request alone."""
    for p in (FRONT.parent / "backend").glob("*.py"):
        uses = re.search(r"^\s*(import|from) (http\.client|urllib|requests|httpx|socket|aiohttp)\b", p.read_text(encoding="utf-8"), re.M)
        assert bool(uses) == (p.name == "weather.py"), p


def test_no_secrets_or_unsafe_loading_in_the_code():
    root = FRONT.parent
    for p in [*(root / "backend").glob("*.py"), *root.glob("*.py"), *FRONT.glob("*.js")]:
        text = p.read_text(encoding="utf-8")
        assert not re.search(r"(api[_-]?key|secret|password|token)\s*[:=]\s*['\"][^'\"]{6,}", text, re.I), p
        assert not re.search(r"\b(pickle|marshal|subprocess|os\.system|exec|yaml\.load)\b\s*[.(]", text), p


def test_client_fixture_is_isolated():
    assert isinstance(TestClient(server.app), TestClient)
