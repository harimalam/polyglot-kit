"""Text generation inside the API: the FastAPI stack has no separate AI service.

`POST /ai/generate` and `POST /ai/generate/stream` (NDJSON) use the same bodies as the NestJS stack, so the
web, mobile and desktop demos work unchanged. With `ANTHROPIC_API_KEY` set the Anthropic Messages API answers;
without it a placeholder echoes the prompt, so the demo runs offline. Add a provider by implementing
`Provider` and choosing it in `create_provider`.

shortcut: a failure after the first streamed line cannot change the HTTP status, so the stream just ends;
check the logs. Provider calls are not retried.
"""

import json
import logging
from collections.abc import AsyncIterator
from typing import Annotated, Protocol

import httpx
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from ..config import env, read_secret

log = logging.getLogger("api.ai")

ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
DEFAULT_MODEL = "claude-sonnet-5-5"
DEFAULT_MAX_TOKENS = 1024
TIMEOUT_SECONDS = 60


class GenerateRequest(BaseModel):
    """Same shape as `GenerateRequestSchema` in packages/contracts (camelCase on the wire)."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    prompt: str = Field(min_length=1)
    model: str | None = None
    max_tokens: int | None = Field(default=None, gt=0)


class GenerateResponse(BaseModel):
    text: str
    model: str


class Provider(Protocol):
    async def generate(self, request: GenerateRequest) -> GenerateResponse: ...

    def stream(self, request: GenerateRequest) -> AsyncIterator[str]: ...


class EchoProvider:
    """Placeholder used until a key is set: answers `echo: <prompt>`."""

    async def generate(self, request: GenerateRequest) -> GenerateResponse:
        return GenerateResponse(
            text=f"echo: {request.prompt}", model=request.model or "stub"
        )

    async def stream(self, request: GenerateRequest) -> AsyncIterator[str]:
        for word in request.prompt.split():
            yield f"{word} "


class AnthropicProvider:
    """The Anthropic Messages API over HTTP (no SDK needed)."""

    def __init__(
        self,
        api_key: str,
        default_model: str,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.api_key, self.default_model = api_key, default_model
        self.client = client or httpx.AsyncClient(timeout=TIMEOUT_SECONDS)

    def _body(self, request: GenerateRequest, stream: bool) -> dict[str, object]:
        return {
            "model": request.model or self.default_model,
            "max_tokens": request.max_tokens or DEFAULT_MAX_TOKENS,
            "messages": [{"role": "user", "content": request.prompt}],
            "stream": stream,
        }

    @property
    def _headers(self) -> dict[str, str]:
        return {"x-api-key": self.api_key, "anthropic-version": "2023-06-01"}

    async def generate(self, request: GenerateRequest) -> GenerateResponse:
        response = await self.client.post(
            ANTHROPIC_URL, headers=self._headers, json=self._body(request, False)
        )
        response.raise_for_status()
        data = response.json()
        text = "".join(
            block.get("text", "")
            for block in data.get("content", [])
            if block.get("type") == "text"
        )
        return GenerateResponse(text=text, model=data.get("model", self.default_model))

    async def stream(self, request: GenerateRequest) -> AsyncIterator[str]:
        async with self.client.stream(
            "POST", ANTHROPIC_URL, headers=self._headers, json=self._body(request, True)
        ) as response:
            if response.is_error:
                await response.aread()
                response.raise_for_status()
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                event = json.loads(line.removeprefix("data:").strip())
                delta = event.get("delta") or {}
                if event.get("type") == "content_block_delta" and delta.get("text"):
                    yield delta["text"]


def create_provider() -> Provider:
    key = read_secret(env("ANTHROPIC_API_KEY"), env("ANTHROPIC_API_KEY_FILE"))
    if not key:
        return EchoProvider()
    return AnthropicProvider(key, env("AI_MODEL", DEFAULT_MODEL) or DEFAULT_MODEL)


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
    except httpx.HTTPError as err:
        log.warning("AI provider failed: %s", err)
        raise to_http_error(err) from err


@router.post("/generate/stream")
async def generate_stream(
    body: GenerateRequest, ai: Annotated[Provider, Depends(get_ai)]
) -> StreamingResponse:
    async def lines() -> AsyncIterator[str]:
        try:
            async for delta in ai.stream(body):
                yield (
                    json.dumps({"delta": delta, "done": False}, separators=(",", ":"))
                    + "\n"
                )
        except httpx.HTTPError as err:
            log.warning("AI provider failed mid-stream: %s", err)
            return
        yield json.dumps({"delta": "", "done": True}, separators=(",", ":")) + "\n"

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
    app.include_router(router)
