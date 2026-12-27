"""Verdia server: the crop API and the app itself, from one address."""
import json
import logging
import mimetypes
import math
import os
import time
from collections import OrderedDict, deque
from functools import lru_cache
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from starlette.exceptions import HTTPException
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .model import also_grown, load
from .plan import load_planner
from .weather import Unavailable, Weather

# some computers do not know these file types, and browsers refuse pictures and scripts with the wrong label
for kind, ending in (("image/webp", ".webp"), ("font/woff2", ".woff2"), ("text/javascript", ".js"), ("image/svg+xml", ".svg")):
    mimetypes.add_type(kind, ending)
FRONTEND = Path(__file__).resolve().parent.parent / "frontend"
MAX_BODY = 2048  # bytes; a real request is about 150
RATE, WINDOW = int(os.getenv("VERDIA_RATE", "90")), 60.0  # recommendations per address per minute
MAX_CLIENTS = 5000
ON_VERCEL = os.getenv("VERCEL") == "1"  # set by Vercel itself
OWN = "*.vercel.app," + os.getenv("VERCEL_PROJECT_PRODUCTION_URL", "") if ON_VERCEL else "localhost,127.0.0.1,[::1]"
HOSTS = [h.strip() for h in os.getenv("VERDIA_HOSTS", OWN).split(",") if h.strip()]
log = logging.getLogger("verdia")

model, states = load()
planner, weather = load_planner(model, states), Weather()
CROP_NAMES = {"kidneybeans": "Kidney beans", "pigeonpeas": "Pigeon pea", "mothbeans": "Moth bean", "mungbean": "Green gram", "blackgram": "Black gram"}

State = Literal["AP", "AR", "AS", "BR", "CG", "GA", "GJ", "HR", "HP", "JH", "KA", "KL", "MP", "MH", "MN", "ML", "MZ", "NL", "OD", "PB", "RJ", "SK", "TN", "TS", "TR", "UP", "UK", "WB",
                "AN", "CH", "DD", "DL", "JK", "LA", "LD", "PY"]


class Soil(BaseModel):
    """Numbers only: text, blanks, NaN, infinity and unknown fields are all refused."""
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)
    n: float = Field(ge=0, le=140)
    p: float = Field(ge=0, le=145)
    k: float = Field(ge=0, le=205)
    ph: float = Field(ge=3.5, le=9.5)
    state: State


class Farm(Soil):
    temperature: float = Field(ge=5, le=42)
    humidity: float = Field(ge=14, le=100)
    rainfall: float = Field(ge=0, le=300)


class CropOnFarm(Soil):
    crop: Literal[tuple(planner.crops)]


class Limiter:
    """Sliding one-minute window per address, with a cap on how many addresses are remembered."""

    def __init__(self, limit, window, clients):
        self.limit, self.window, self.clients, self.hits = limit, window, clients, OrderedDict()

    def wait(self, key, now=None):
        """Seconds until the next request is allowed, or 0."""
        now = time.monotonic() if now is None else now
        q = self.hits.setdefault(key, deque())
        self.hits.move_to_end(key)
        while q and q[0] <= now - self.window:
            q.popleft()
        if len(q) >= self.limit:
            return max(1, math.ceil(q[0] + self.window - now))
        q.append(now)
        while len(self.hits) > self.clients:
            self.hits.popitem(last=False)
        return 0


limiter = Limiter(RATE, WINDOW, MAX_CLIENTS)
HEADERS = [(k.encode(), v.encode()) for k, v in {
    "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer", "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin", "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()"}.items()]


class Guard:
    """Security headers on every response, and a hard limit on request size that also covers bodies sent without a length."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def reply(message):
            if message["type"] == "http.response.start":
                cache = b"no-store" if scope["path"].startswith("/api/") else b"no-cache"
                have = {k for k, _ in message["headers"]}
                message["headers"] = [*message["headers"], *HEADERS, *([] if b"cache-control" in have else [(b"cache-control", cache)])]
            await send(message)

        if scope["method"] not in ("GET", "HEAD"):
            body = b""
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return None
                body += message.get("body", b"")
                if len(body) > MAX_BODY:
                    return await JSONResponse({"error": "request too large"}, 413)(scope, receive, reply)
                if not message.get("more_body"):
                    break
            sent = False

            async def replay():
                nonlocal sent
                if sent:
                    return await receive()
                sent = True
                return {"type": "http.request", "body": body, "more_body": False}

            return await self.app(scope, replay, reply)
        return await self.app(scope, receive, reply)


app = FastAPI(title="Verdia", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=HOSTS)
app.add_middleware(Guard)


@app.exception_handler(RequestValidationError)
async def invalid(_: Request, e: RequestValidationError):
    # names the fields only: never repeats what was sent
    fields = sorted({str(x["loc"][-1])[:40] for x in e.errors() if len(x["loc"]) > 1 and x["type"] not in ("extra_forbidden", "json_invalid")})
    return JSONResponse({"error": "invalid input", "fields": fields}, 422)


@app.exception_handler(HTTPException)
async def http_error(_: Request, e: HTTPException):
    return JSONResponse({"error": {404: "not found", 405: "method not allowed", 429: "too many requests", 503: "not available right now"}.get(e.status_code, "request refused")}, e.status_code, headers=e.headers)


@app.exception_handler(Exception)
async def crash(request: Request, e: Exception):
    log.error("unhandled %s on %s", type(e).__name__, request.url.path)
    return JSONResponse({"error": "something went wrong"}, 500)


@lru_cache(maxsize=4096)
def answer(x, state):
    best = [{**r, "sow": planner.sowing(r["crop_id"], state)} for r in model.recommend(x, state, states)]
    return json.dumps({"recommendations": best, "also_grown": also_grown(states, model, state)})


@app.get("/api/health")
def health():
    return {"status": "ok", "crops": len(model.classes)}


@app.get("/api/crops")
def crops():
    return {"crops": [{"id": c, "name": CROP_NAMES.get(c, c.capitalize())} for c in model.classes]}


@app.get("/api/model")
def about():
    return {"accuracy": model.metrics, "ranges": model.ranges}


def visitor(request: Request):
    """The visitor's address. Vercel sits in between and writes it in this header itself, replacing anything the visitor sent.
    Everywhere else the header could be made up, so it is ignored."""
    real = request.headers.get("x-vercel-forwarded-for") if ON_VERCEL else None
    return real or (request.client.host if request.client else "unknown")


def not_too_often(request: Request):
    """Runs before the input is checked, so floods of bad requests are limited too."""
    wait = limiter.wait(visitor(request))
    if wait:
        raise HTTPException(429, headers={"retry-after": str(wait)})


@app.post("/api/recommend", dependencies=[Depends(not_too_often)])
def recommend(farm: Farm):
    x = (farm.n, farm.p, farm.k, farm.temperature, farm.humidity, farm.ph, farm.rainfall)
    return JSONResponse(json.loads(answer(x, farm.state)))


@app.post("/api/plan", dependencies=[Depends(not_too_often)])
def plan(q: CropOnFarm):
    return planner.plan(q.crop, q.state, {"n": q.n, "p": q.p, "k": q.k, "ph": q.ph})


@app.get("/api/weather/{state}", dependencies=[Depends(not_too_often)])
def live_weather(state: State):
    try:
        return weather.get(state)
    except Unavailable:
        raise HTTPException(503) from None


@app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
def unknown(path: str):
    raise HTTPException(404)


app.mount("/", StaticFiles(directory=FRONTEND, html=True), name="app")
