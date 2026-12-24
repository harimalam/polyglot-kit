from fastapi.testclient import TestClient

from api_app.app import create_app
from api_app.cache import Cache


class FakeRedis:
    def __init__(self) -> None:
        self.data: dict[str, str] = {}
        self.ttl: dict[str, int] = {}
        self.closed = False

    async def get(self, key):
        return self.data.get(key)

    async def set(self, key, value, ex=None):
        self.data[key], self.ttl[key] = value, ex

    async def delete(self, key):
        self.data.pop(key, None)

    async def ping(self):
        return True

    async def aclose(self):
        self.closed = True


async def test_without_a_cache_every_read_is_a_miss():
    cache = Cache(None)
    await cache.set("k", {"a": 1}, 60)
    assert cache.enabled is False
    assert await cache.get("k") is None
    assert await cache.status() == "disabled"


async def test_json_round_trip_with_ttl_and_delete():
    fake = FakeRedis()
    cache = Cache(fake)  # type: ignore[arg-type]
    await cache.set("k", {"a": [1, 2]}, 30)
    assert fake.ttl["k"] == 30
    assert await cache.get("k") == {"a": [1, 2]}
    await cache.delete("k")
    assert await cache.get("k") is None


async def test_remember_computes_once():
    cache = Cache(FakeRedis())  # type: ignore[arg-type]
    calls = 0

    async def compute():
        nonlocal calls
        calls += 1
        return {"n": calls}

    assert await cache.remember("k", 60, compute) == {"n": 1}
    assert await cache.remember("k", 60, compute) == {"n": 1}
    assert calls == 1


async def test_a_failing_server_is_down():
    class Broken(FakeRedis):
        async def ping(self):
            raise ConnectionError("refused")

    assert await Cache(Broken()).status() == "down"  # type: ignore[arg-type]


def test_app_reports_the_cache_as_disabled_without_a_host(monkeypatch):
    monkeypatch.delenv("VALKEY_HOST", raising=False)
    with TestClient(create_app()) as client:
        assert client.get("/readyz").json()["checks"]["cache"] == "disabled"
