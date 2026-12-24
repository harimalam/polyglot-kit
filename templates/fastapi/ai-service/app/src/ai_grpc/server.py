import logging
from collections.abc import AsyncIterator

import grpc
import httpx
from grpc import aio
from grpc_health.v1 import health, health_pb2, health_pb2_grpc
from pydantic import ValidationError

from ai_grpc.generated import ai_pb2, ai_pb2_grpc
from ai_grpc.providers import (
    GenerateRequest,
    ModelNotAllowed,
    Provider,
    create_provider,
)

SERVICE_NAME = "kit.ai.v1.AiService"

log = logging.getLogger("ai_grpc")


def to_status(err: httpx.HTTPError) -> grpc.StatusCode:
    """What the BFF turns into 503, 504 or 502. The provider's own text stays in the log."""
    if isinstance(err, httpx.TimeoutException):
        return grpc.StatusCode.DEADLINE_EXCEEDED
    if isinstance(err, httpx.HTTPStatusError) and err.response.status_code == 429:
        return grpc.StatusCode.UNAVAILABLE
    if isinstance(err, httpx.ConnectError):
        return grpc.StatusCode.UNAVAILABLE
    return grpc.StatusCode.INTERNAL


async def to_request(message, context: aio.ServicerContext) -> GenerateRequest:
    try:
        return GenerateRequest(
            prompt=message.prompt,
            model=message.model or None,
            max_tokens=message.max_tokens or None,
        )
    except ValidationError:
        await context.abort(grpc.StatusCode.INVALID_ARGUMENT, "Invalid request")


class AiService(ai_pb2_grpc.AiServiceServicer):
    """gRPC in front of the model in `providers.py`."""

    def __init__(self, provider: Provider) -> None:
        self.provider = provider

    async def Generate(
        self, request: ai_pb2.GenerateRequest, context: aio.ServicerContext
    ) -> ai_pb2.GenerateResponse:
        body = await to_request(request, context)
        try:
            result = await self.provider.generate(body)
        except ModelNotAllowed as err:
            await context.abort(grpc.StatusCode.INVALID_ARGUMENT, str(err))
        except httpx.HTTPError as err:
            log.warning("AI provider failed: %s", err)
            await context.abort(to_status(err), "AI provider error")
        return ai_pb2.GenerateResponse(text=result.text, model=result.model)

    async def GenerateStream(
        self, request: ai_pb2.GenerateStreamRequest, context: aio.ServicerContext
    ) -> AsyncIterator[ai_pb2.GenerateStreamResponse]:
        body = await to_request(request, context)
        try:
            async for delta in self.provider.stream(body):
                yield ai_pb2.GenerateStreamResponse(delta=delta, done=False)
        except ModelNotAllowed as err:
            await context.abort(grpc.StatusCode.INVALID_ARGUMENT, str(err))
        except httpx.HTTPError as err:
            log.warning("AI provider failed mid-stream: %s", err)
            await context.abort(to_status(err), "AI provider error")
        yield ai_pb2.GenerateStreamResponse(delta="", done=True)


async def build_server(
    address: str = "[::]:50051",
    provider: Provider | None = None,
) -> tuple[aio.Server, int, health.aio.HealthServicer]:
    """Build the gRPC server with the AI service and the standard grpc.health.v1 service."""
    server = aio.server(
        options=[
            # Ask clients to reconnect every ~5 minutes (with a grace period for in-flight calls).
            # A client re-resolves DNS when it reconnects, so replicas added by scaling out start
            # receiving traffic from long-lived clients instead of staying idle.
            ("grpc.max_connection_age_ms", 300_000),
            ("grpc.max_connection_age_grace_ms", 30_000),
        ]
    )
    ai_pb2_grpc.add_AiServiceServicer_to_server(
        AiService(provider or create_provider()), server
    )

    health_servicer = health.aio.HealthServicer()
    health_pb2_grpc.add_HealthServicer_to_server(health_servicer, server)
    await health_servicer.set(SERVICE_NAME, health_pb2.HealthCheckResponse.SERVING)

    port = server.add_insecure_port(address)
    return server, port, health_servicer
