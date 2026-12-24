from types import SimpleNamespace

from api_app import qdrant


def install():
    state = SimpleNamespace(checks={}, on_shutdown=[])
    qdrant.install(SimpleNamespace(state=state))
    return state


async def test_is_left_out_of_readiness_without_a_url(monkeypatch):
    monkeypatch.delenv("QDRANT_URL", raising=False)
    state = install()

    assert state.qdrant is None
    assert await state.checks["qdrant"]() == "disabled"


def test_builds_a_client_from_the_url(monkeypatch):
    monkeypatch.setenv("QDRANT_URL", "http://127.0.0.1:6333")

    assert install().qdrant is not None
