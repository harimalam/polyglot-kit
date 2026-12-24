import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Response, status

from ai_grpc.server import build_server

GRPC_SHUTDOWN_GRACE_SECONDS = 5


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """One process: FastAPI serves HTTP (health), the same event loop serves gRPC."""
    for hook in app.state.on_startup:
        await hook()
    server, _, health_servicer = await build_server(
        os.environ.get("GRPC_ADDRESS", "[::]:50051")
    )
    await server.start()
    app.state.ready = True
    try:
        yield
    finally:
        # Tell load balancers to stop routing here before the server drains.
        app.state.ready = False
        await health_servicer.enter_graceful_shutdown()
        await server.stop(GRPC_SHUTDOWN_GRACE_SECONDS)
        for hook in reversed(app.state.on_shutdown):
            await hook()


app = FastAPI(title="ai-grpc", lifespan=lifespan)
# A module registers a readiness check here, and hooks that run once at startup / shutdown.
app.state.checks = {}
app.state.on_startup = []
app.state.on_shutdown = []
# Optional modules: use them from your own code through app.state.
from ai_grpc import database  # kit:ai-database

database.install(app)  # kit:ai-database
from ai_grpc import cache  # kit:ai-cache

cache.install(app)  # kit:ai-cache
from ai_grpc import storage  # kit:ai-storage

storage.install(app)  # kit:ai-storage
from ai_grpc import pgvector  # kit:ai-pgvector

pgvector.install(app)  # kit:ai-pgvector
from ai_grpc import qdrant  # kit:ai-qdrant

qdrant.install(app)  # kit:ai-qdrant


@app.get("/healthz")
def healthz() -> dict[str, str]:
    """Liveness: the process is up and serving HTTP. Use for Docker HEALTHCHECK."""
    return {"status": "ok"}


@app.get("/readyz")
async def readyz(response: Response) -> dict[str, object]:
    """Readiness: gRPC is serving and every configured module is reachable."""
    checks: dict[str, str] = {}
    for name, check in app.state.checks.items():
        try:
            checks[name] = await check()
        except Exception:  # noqa: BLE001 - any failure of a dependency means "down"
            checks[name] = "down"
    if not getattr(app.state, "ready", False) or "down" in checks.values():
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"status": "unavailable", "checks": checks}
    return {"status": "ok", "checks": checks}
