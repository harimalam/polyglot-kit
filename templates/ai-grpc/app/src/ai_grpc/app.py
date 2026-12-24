import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Response, status

from ai_grpc.server import build_server

GRPC_SHUTDOWN_GRACE_SECONDS = 5


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """One process: FastAPI serves HTTP (health), the same event loop serves gRPC."""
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


app = FastAPI(title="ai-grpc", lifespan=lifespan)


@app.get("/healthz")
def healthz() -> dict[str, str]:
    """Liveness: the process is up and serving HTTP. Use for Docker HEALTHCHECK."""
    return {"status": "ok"}


@app.get("/readyz")
def readyz(response: Response) -> dict[str, str]:
    """Readiness: the gRPC server is started and not draining."""
    if not getattr(app.state, "ready", False):
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"status": "unavailable"}
    return {"status": "ok"}
