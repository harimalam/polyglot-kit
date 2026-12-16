from collections.abc import AsyncIterator

from grpc import aio
from grpc_health.v1 import health, health_pb2, health_pb2_grpc

from ai_grpc.generated import ai_pb2, ai_pb2_grpc

SERVICE_NAME = "kit.ai.v1.AiService"


class AiService(ai_pb2_grpc.AiServiceServicer):
    """Placeholder implementation; swap the echo logic for a real model call."""

    async def Generate(
        self, request: ai_pb2.GenerateRequest, context: aio.ServicerContext
    ) -> ai_pb2.GenerateResponse:
        return ai_pb2.GenerateResponse(
            text=f"echo: {request.prompt}", model=request.model or "stub"
        )

    async def GenerateStream(
        self, request: ai_pb2.GenerateStreamRequest, context: aio.ServicerContext
    ) -> AsyncIterator[ai_pb2.GenerateStreamResponse]:
        for word in request.prompt.split():
            yield ai_pb2.GenerateStreamResponse(delta=f"{word} ", done=False)
        yield ai_pb2.GenerateStreamResponse(delta="", done=True)


async def build_server(
    address: str = "[::]:50051",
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
    ai_pb2_grpc.add_AiServiceServicer_to_server(AiService(), server)

    health_servicer = health.aio.HealthServicer()
    health_pb2_grpc.add_HealthServicer_to_server(health_servicer, server)
    await health_servicer.set(SERVICE_NAME, health_pb2.HealthCheckResponse.SERVING)

    port = server.add_insecure_port(address)
    return server, port, health_servicer
