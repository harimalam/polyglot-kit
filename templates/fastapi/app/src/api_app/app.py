"""The API. Same contract as the NestJS stack: /healthz, /readyz, one error body shape."""

import http
import logging
import re
import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse, Response
from starlette.exceptions import HTTPException as StarletteHTTPException

from .config import cors_origins, docs_enabled, env
from .ratelimit import EXEMPT, from_env

log = logging.getLogger("api")
SAFE_REQUEST_ID = re.compile(r"[A-Za-z0-9._-]{1,64}")
LOG_LEVELS = {
    "debug": logging.DEBUG,
    "log": logging.INFO,
    "warn": logging.WARNING,
    "error": logging.ERROR,
}


def error_body(status: int, message: str | list[str]) -> dict[str, object]:
    """The JSON every error returns (packages/contracts ErrorBodySchema)."""
    return {
        "statusCode": status,
        "message": message,
        "error": http.HTTPStatus(status).phrase,
    }


def create_app() -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        for hook in app.state.on_startup:
            await hook()
        yield
        for hook in reversed(app.state.on_shutdown):
            await hook()

    docs = docs_enabled()
    app = FastAPI(
        title="API",
        docs_url="/docs" if docs else None,
        openapi_url="/openapi.json" if docs else None,
        redoc_url=None,
        lifespan=lifespan,
    )
    # A module registers a readiness check here, and hooks that run once at startup / shutdown.
    app.state.checks = {}
    app.state.on_startup = []
    app.state.on_shutdown = []

    limiter = from_env()
    # A no-op when the server or a test runner already set up logging.
    logging.basicConfig(format="%(asctime)s %(levelname)s %(name)s %(message)s")
    log.setLevel(LOG_LEVELS.get(env("LOG_LEVEL", "log"), logging.INFO))

    @app.middleware("http")
    async def request_id_and_headers(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        incoming = request.headers.get("x-request-id", "")
        rid = incoming if SAFE_REQUEST_ID.fullmatch(incoming) else str(uuid.uuid4())
        started = time.perf_counter()
        client = request.client.host if request.client else "unknown"
        if request.url.path not in EXEMPT and not limiter.allow(client):
            response: Response = JSONResponse(
                error_body(429, "Too Many Requests"), status_code=429
            )
        else:
            try:
                response = await call_next(request)
            except Exception:  # answered here so it keeps CORS and the request id
                log.exception("unhandled error, request %s", rid)
                response = JSONResponse(
                    error_body(500, "Internal Server Error"), status_code=500
                )
        if request.url.path not in EXEMPT:
            log.info(
                "%s %s %s %.0fms %s",
                request.method,
                request.url.path,
                response.status_code,
                (time.perf_counter() - started) * 1000,
                rid,
            )
        response.headers["x-request-id"] = rid
        response.headers["x-content-type-options"] = "nosniff"
        response.headers["referrer-policy"] = "no-referrer"
        return response

    # Added last, so it is outermost: even a 429 carries the CORS headers a browser needs to read it.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins(),
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        return JSONResponse(
            error_body(exc.status_code, str(exc.detail)), status_code=exc.status_code
        )

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
        messages = [
            f"{'.'.join(str(p) for p in e['loc'])}: {e['msg']}" for e in exc.errors()
        ]
        return JSONResponse(error_body(400, messages), status_code=400)

    # Modules: each one installs itself (the import sits beside its call so a removed module leaves no gap).
    from . import database  # kit:database

    database.install(app)  # kit:database
    from . import cache  # kit:cache

    cache.install(app)  # kit:cache
    from . import mail  # kit:mail

    mail.install(app)  # kit:mail
    from . import storage  # kit:storage

    storage.install(app)  # kit:storage
    from . import pgvector  # kit:pgvector

    pgvector.install(app)  # kit:pgvector
    from . import qdrant  # kit:qdrant

    qdrant.install(app)  # kit:qdrant
    from . import auth  # kit:auth

    auth.install(app)  # kit:auth
    from . import users  # kit:users

    users.install(app)  # kit:users
    from . import ai  # kit:ai

    ai.install(app)  # kit:ai

    @app.get("/", response_class=PlainTextResponse)
    async def hello() -> str:
        return "Hello World!"

    @app.get("/healthz")
    async def live() -> dict[str, str]:
        """Liveness: the process is up. Never calls a dependency (Docker HEALTHCHECK probes this)."""
        return {"status": "ok"}

    @app.get("/readyz")
    async def ready() -> JSONResponse:
        """Readiness: every registered dependency is reachable. For load balancer routing."""
        # A check returns "up", "down" or "disabled" (the dependency is not configured).
        checks: dict[str, str] = {}
        for name, check in app.state.checks.items():
            try:
                checks[name] = await check()
            except Exception:  # noqa: BLE001 - any failure of a dependency means "down"
                checks[name] = "down"
        if "down" in checks.values():
            return JSONResponse(
                {"status": "unavailable", "checks": checks}, status_code=503
            )
        return JSONResponse({"status": "ok", "checks": checks})

    return app


app = create_app()
