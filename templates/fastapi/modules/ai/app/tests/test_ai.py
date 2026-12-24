import json

import httpx
import pytest
from fastapi.testclient import TestClient

from api_app.ai import AnthropicProvider, GenerateRequest
from api_app.app import create_app


def client():
    return TestClient(create_app())


def test_echo_answers_without_a_key(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    c = client()
    res = c.post("/ai/generate", json={"prompt": "hi there"})
    assert res.status_code == 200
    assert res.json() == {"text": "echo: hi there", "model": "stub"}
    assert c.get("/readyz").json()["checks"]["ai"] == "disabled"


def test_stream_is_ndjson_ending_with_done(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    res = client().post("/ai/generate/stream", json={"prompt": "a b"})
    assert res.headers["content-type"].startswith("application/x-ndjson")
    lines = [json.loads(line) for line in res.text.splitlines()]
    assert lines == [
        {"delta": "a ", "done": False},
        {"delta": "b ", "done": False},
        {"delta": "", "done": True},
    ]


def test_bad_bodies_use_the_shared_error_shape(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    c = client()
    for body in ({}, {"prompt": ""}, {"prompt": "x", "maxTokens": 0}):
        res = c.post("/ai/generate", json=body)
        assert res.status_code == 400
        assert res.json()["statusCode"] == 400


def provider(handler) -> AnthropicProvider:
    return AnthropicProvider(
        "k", "default-model", httpx.AsyncClient(transport=httpx.MockTransport(handler))
    )


async def test_anthropic_request_and_response_shape():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["headers"], seen["body"] = request.headers, json.loads(request.content)
        return httpx.Response(
            200,
            json={"model": "m1", "content": [{"type": "text", "text": "hello"}]},
        )

    out = await provider(handler).generate(GenerateRequest(prompt="hi", maxTokens=50))
    assert out.model_dump() == {"text": "hello", "model": "m1"}
    assert seen["headers"]["x-api-key"] == "k"
    assert seen["body"] == {
        "model": "default-model",
        "max_tokens": 50,
        "messages": [{"role": "user", "content": "hi"}],
        "stream": False,
    }


async def test_anthropic_stream_yields_text_deltas():
    sse = (
        "event: content_block_delta\n"
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"He"}}\n\n'
        'data: {"type":"ping"}\n\n'
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"llo"}}\n\n'
        'data: {"type":"message_stop"}\n\n'
    )
    p = provider(lambda _: httpx.Response(200, text=sse))
    assert [d async for d in p.stream(GenerateRequest(prompt="hi"))] == ["He", "llo"]


@pytest.mark.parametrize(
    ("upstream", "expected"),
    [(500, 502), (429, 503), (401, 502)],
)
def test_provider_errors_become_5xx(monkeypatch, upstream, expected):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "k")
    c = client()
    c.app.state.ai = provider(lambda _: httpx.Response(upstream, json={}))
    res = c.post("/ai/generate", json={"prompt": "hi"})
    assert res.status_code == expected
    assert res.json()["statusCode"] == expected


def test_a_timeout_is_a_504(monkeypatch):
    def handler(_: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow")

    c = client()
    c.app.state.ai = provider(handler)
    assert c.post("/ai/generate", json={"prompt": "hi"}).status_code == 504


def test_the_key_selects_the_provider(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "k")
    c = client()
    assert isinstance(c.app.state.ai, AnthropicProvider)
    assert c.get("/readyz").json()["checks"]["ai"] == "up"


def test_an_unlisted_model_and_oversized_requests_are_refused():
    c = client()
    c.app.state.ai = provider(lambda _: httpx.Response(500))
    for path in ("/ai/generate", "/ai/generate/stream"):
        assert c.post(path, json={"prompt": "x", "model": "other"}).status_code == 400
    assert c.post("/ai/generate", json={"prompt": "x" * 32_001}).status_code == 400
    assert c.post("/ai/generate", json={"prompt": "x", "maxTokens": 4097}).status_code == 400


def test_a_stream_that_fails_is_not_reported_as_complete():
    c = client()
    c.app.state.ai = provider(lambda _: httpx.Response(429))
    assert c.post("/ai/generate/stream", json={"prompt": "x"}).status_code == 503

    cut = (
        'data: {"type":"content_block_delta","delta":{"text":"He"}}\n\n'
        'data: {"type":"error","error":{"type":"overloaded_error"}}\n\n'
    )
    c.app.state.ai = provider(lambda _: httpx.Response(200, text=cut))
    res = c.post("/ai/generate/stream", json={"prompt": "x"})
    assert res.text == '{"delta":"He","done":false}\n'


def test_a_provider_answer_that_is_not_json_is_a_502():
    c = client()
    c.app.state.ai = provider(lambda _: httpx.Response(200, text="<html>"))
    assert c.post("/ai/generate", json={"prompt": "x"}).status_code == 502
