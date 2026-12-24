"""Text generation inside the API: the FastAPI stack has no separate AI service.

`POST /ai/generate` and `POST /ai/generate/stream` (NDJSON) use the same bodies as the NestJS stack, so the
web, mobile and desktop demos work unchanged. Which model answers is decided in `providers.py`.

A failure after the first streamed line cannot change the HTTP status, so the stream ends without its
`done` line, which clients treat as an error.
"""

import json
import logging
from collections.abc import AsyncIterator
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse

from .providers import (
    AnthropicProvider,
    EchoProvider,
    GenerateRequest,
    GenerateResponse,
    ModelNotAllowed,
    Provider,
    create_provider,
)

__all__ = ["AnthropicProvider", "GenerateRequest", "install"]

log = logging.getLogger("api.ai")


def get_ai(request: Request) -> Provider:
    return request.app.state.ai


def to_http_error(err: Exception) -> HTTPException:
    """A provider failure becomes a 5xx in the shared error body; the provider's own text stays in the log."""
    if isinstance(err, httpx.TimeoutException):
        return HTTPException(504, "AI provider timed out")
    if isinstance(err, httpx.HTTPStatusError) and err.response.status_code == 429:
        return HTTPException(503, "AI provider is busy, try again shortly")
    if isinstance(err, httpx.ConnectError):
        return HTTPException(503, "AI provider unavailable")
    return HTTPException(502, "AI provider error")


router = APIRouter(prefix="/ai")


@router.post("/generate")
async def generate(
    body: GenerateRequest, ai: Annotated[Provider, Depends(get_ai)]
) -> GenerateResponse:
    try:
        return await ai.generate(body)
    except ModelNotAllowed as err:
        raise HTTPException(400, str(err)) from err
    except httpx.HTTPError as err:
        log.warning("AI provider failed: %s", err)
        raise to_http_error(err) from err


@router.post("/generate/stream")
async def generate_stream(
    body: GenerateRequest, ai: Annotated[Provider, Depends(get_ai)]
) -> StreamingResponse:
    deltas = aiter(ai.stream(body))
    # Wait for the first piece before answering, so an immediate failure keeps its status code.
    try:
        first = await anext(deltas, None)
    except ModelNotAllowed as err:
        raise HTTPException(400, str(err)) from err
    except httpx.HTTPError as err:
        log.warning("AI provider failed: %s", err)
        raise to_http_error(err) from err

    def line(delta: str, done: bool) -> str:
        return (
            json.dumps({"delta": delta, "done": done}, separators=(",", ":")) + "\n"
        )

    async def lines() -> AsyncIterator[str]:
        if first is not None:
            yield line(first, False)
            try:
                async for delta in deltas:
                    yield line(delta, False)
            except httpx.HTTPError as err:
                log.warning("AI provider failed mid-stream: %s", err)
                return
        yield line("", True)

    return StreamingResponse(
        lines(),
        media_type="application/x-ndjson",
        headers={"cache-control": "no-cache"},
    )


def install(app: FastAPI) -> None:
    provider = create_provider()
    app.state.ai = provider

    async def check() -> str:
        # Readiness never calls the provider (an outage there must not take the API out of rotation).
        return "disabled" if isinstance(provider, EchoProvider) else "up"

    app.state.checks["ai"] = check
    guards = []
    from ..auth import paid_route  # kit:auth

    guards.append(Depends(paid_route))  # kit:auth
    app.include_router(router, dependencies=guards)
