import grpc
import httpx
import pytest
from grpc import aio
from grpc_health.v1 import health_pb2, health_pb2_grpc

from ai_grpc.generated import ai_pb2, ai_pb2_grpc
from ai_grpc.providers import EchoProvider
from ai_grpc.server import SERVICE_NAME, build_server


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.mark.anyio
async def test_unary_and_streaming_over_real_grpc(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    server, port, _ = await build_server("127.0.0.1:0")
    await server.start()
    try:
        async with aio.insecure_channel(f"127.0.0.1:{port}") as channel:
            stub = ai_pb2_grpc.AiServiceStub(channel)

            health = health_pb2_grpc.HealthStub(channel)
            for service in ("", SERVICE_NAME):
                check = await health.Check(
                    health_pb2.HealthCheckRequest(service=service)
                )
                assert check.status == health_pb2.HealthCheckResponse.SERVING

            res = await stub.Generate(ai_pb2.GenerateRequest(prompt="hello"))
            assert res.text == "echo: hello"
            assert res.model == "stub"

            chunks = [
                c
                async for c in stub.GenerateStream(
                    ai_pb2.GenerateStreamRequest(prompt="a b")
                )
            ]
            assert [c.delta for c in chunks] == ["a ", "b ", ""]
            assert chunks[-1].done
    finally:
        await server.stop(None)


class FailingProvider(EchoProvider):
    async def generate(self, request):
        raise httpx.ReadTimeout("slow")


@pytest.mark.anyio
async def test_provider_and_request_errors_become_grpc_statuses():
    server, port, _ = await build_server("127.0.0.1:0", FailingProvider())
    await server.start()
    try:
        async with aio.insecure_channel(f"127.0.0.1:{port}") as channel:
            stub = ai_pb2_grpc.AiServiceStub(channel)
            for prompt, expected in (
                ("hi", grpc.StatusCode.DEADLINE_EXCEEDED),
                ("", grpc.StatusCode.INVALID_ARGUMENT),
            ):
                with pytest.raises(aio.AioRpcError) as error:
                    await stub.Generate(ai_pb2.GenerateRequest(prompt=prompt))
                assert error.value.code() == expected
    finally:
        await server.stop(None)
