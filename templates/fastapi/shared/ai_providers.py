"""The models behind `generate`, shared by the FastAPI API and the AI service.

With `ANTHROPIC_API_KEY` set the Anthropic Messages API answers; without it a placeholder echoes the prompt,
so the demo runs offline. Add a provider by implementing `Provider` and choosing it in `create_provider`.

shortcut: provider calls are not retried.
"""

import json
import os
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Protocol

import httpx
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
DEFAULT_MODEL = "claude-sonnet-5-5"
DEFAULT_MAX_TOKENS = 1024
TIMEOUT_SECONDS = 60
# The limits bound what one request can cost. packages/contracts has the same two.
MAX_PROMPT_CHARS = 32_000
MAX_OUTPUT_TOKENS = 4096


class ProviderError(httpx.HTTPError):
    """An answer that arrived but cannot be used. Handled like any other provider failure."""


class ModelNotAllowed(ValueError):
    """The caller asked for a model this deployment does not offer."""


class GenerateRequest(BaseModel):
    """Same shape as `GenerateRequestSchema` in packages/contracts (camelCase on the wire)."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    prompt: str = Field(min_length=1, max_length=MAX_PROMPT_CHARS)
    model: str | None = None
    max_tokens: int | None = Field(default=None, gt=0, le=MAX_OUTPUT_TOKENS)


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
        allowed_models: tuple[str, ...] = (),
    ) -> None:
        self.api_key, self.default_model = api_key, default_model
        self.allowed_models = {default_model, *allowed_models}
        self.client = client or httpx.AsyncClient(timeout=TIMEOUT_SECONDS)

    def _body(self, request: GenerateRequest, stream: bool) -> dict[str, object]:
        if request.model and request.model not in self.allowed_models:
            raise ModelNotAllowed("This model is not available")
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
        data = _json(response.text)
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
                event = _json(line.removeprefix("data:").strip())
                delta = event.get("delta") or {}
                if event.get("type") == "content_block_delta" and delta.get("text"):
                    yield delta["text"]
                elif event.get("type") == "error":
                    raise ProviderError(f"provider error: {event.get('error')}")
                elif event.get("type") == "message_stop":
                    return
            raise ProviderError("the provider's stream ended early")


def _json(text: str) -> dict:
    try:
        return json.loads(text)
    except ValueError as err:
        raise ProviderError("the provider sent something that is not JSON") from err


def create_provider() -> Provider:
    """The key comes from `ANTHROPIC_API_KEY_FILE` (preferred) or `ANTHROPIC_API_KEY`."""
    file = os.environ.get("ANTHROPIC_API_KEY_FILE")
    key = (
        Path(file).read_text().strip() if file else os.environ.get("ANTHROPIC_API_KEY")
    )
    if not key:
        return EchoProvider()
    allowed = os.environ.get("AI_ALLOWED_MODELS") or ""
    return AnthropicProvider(
        key,
        os.environ.get("AI_MODEL") or DEFAULT_MODEL,
        allowed_models=tuple(m.strip() for m in allowed.split(",") if m.strip()),
    )
