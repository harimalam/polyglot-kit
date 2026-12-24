from types import SimpleNamespace

import httpx
import pytest
from fastapi import HTTPException

from api_app.vector import VectorService


def service(monkeypatch, handler, url="http://embeddings.test/v1/"):
    monkeypatch.setenv("EMBEDDINGS_DIMENSIONS", "2")
    if url:
        monkeypatch.setenv("EMBEDDINGS_URL", url)
    else:
        monkeypatch.delenv("EMBEDDINGS_URL", raising=False)
    database = SimpleNamespace(engine=object())
    app = SimpleNamespace(state=SimpleNamespace(database=database))
    return VectorService(app, httpx.AsyncClient(transport=httpx.MockTransport(handler)))


async def test_asks_the_openai_compatible_endpoint_for_the_embedding(monkeypatch):
    seen = []

    def handler(request):
        seen.append(str(request.url))
        return httpx.Response(200, json={"data": [{"embedding": [1, 2]}]})

    assert await service(monkeypatch, handler).embed("hi") == "[1, 2]"
    assert seen == ["http://embeddings.test/v1/embeddings"]


async def test_refuses_a_wrong_size_and_says_when_it_is_not_configured(monkeypatch):
    def wrong(_):
        return httpx.Response(200, json={"data": [{"embedding": [1]}]})

    with pytest.raises(HTTPException) as failed:
        await service(monkeypatch, wrong).embed("hi")
    assert failed.value.status_code == 502
    with pytest.raises(HTTPException) as off:
        await service(monkeypatch, wrong, url=None).search("u", "q")
    assert off.value.status_code == 503
