from types import SimpleNamespace

from api_app import pgvector


async def test_does_nothing_without_a_database():
    database = SimpleNamespace(engine=None)
    state = SimpleNamespace(database=database, checks={}, on_startup=[])
    pgvector.install(SimpleNamespace(state=state))

    await state.on_startup[0]()
    assert await state.checks["pgvector"]() == "disabled"
