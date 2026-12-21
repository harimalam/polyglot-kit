"""The API. Same contract as the NestJS stack: /healthz, /readyz, one error body shape."""

import http
import logging
import uuid
from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse, Response
from starlette.exceptions import HTTPException as StarletteHTTPException

from .config import cors_origins

log = logging.getLogger("api")

Check = Callable[[], Awaitable[bool]]


def error_body(status: int, message: str | list[str]) -> dict[str, object]:
    """The JSON every error returns (packages/contracts ErrorBodySchema)."""
    return {
        "statusCode": status,
        "message": message,
        "error": http.HTTPStatus(status).phrase,
    }


def create_app() -> FastAPI:
    app = FastAPI(title="API", docs_url=None, redoc_url=None)
    # Dependencies register a check here (database, cache...). Readiness is the AND of all of them.
    app.state.checks = {}

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins(),
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def request_id_and_headers(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        rid = request.headers.get("x-request-id") or str(uuid.uuid4())
        response = await call_next(request)
        response.headers["x-request-id"] = rid
        response.headers["x-content-type-options"] = "nosniff"
        response.headers["referrer-policy"] = "no-referrer"
        return response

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

    @app.exception_handler(Exception)
    async def unexpected(_: Request, exc: Exception) -> JSONResponse:
        log.exception("unhandled error", exc_info=exc)
        return JSONResponse(error_body(500, "Internal Server Error"), status_code=500)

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
        checks: dict[str, str] = {}
        for name, check in app.state.checks.items():
            try:
                checks[name] = "up" if await check() else "down"
            except Exception:  # noqa: BLE001 - any failure of a dependency means "down"
                checks[name] = "down"
        if "down" in checks.values():
            return JSONResponse(
                {"status": "unavailable", "checks": checks}, status_code=503
            )
        return JSONResponse({"status": "ok", "checks": checks})

    return app


app = create_app()
