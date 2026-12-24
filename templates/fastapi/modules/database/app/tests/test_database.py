import os
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from api_app.app import create_app
from api_app.database import Database, database_url, migrate
from api_app.database.models import Item


def test_url_needs_a_host(monkeypatch):
    monkeypatch.delenv("DB_HOST", raising=False)
    assert database_url() is None


def test_url_from_environment(monkeypatch):
    monkeypatch.setenv("DB_HOST", "db.internal")
    monkeypatch.setenv("DB_PORT", "5441")
    monkeypatch.setenv("DB_USER", "app")
    monkeypatch.setenv("DB_NAME", "main")
    monkeypatch.setenv("DB_PASSWORD", "p@ss/word")
    assert (
        database_url() == "postgresql+asyncpg://app:p%40ss%2Fword@db.internal:5441/main"
    )


def test_password_file_wins(monkeypatch, tmp_path):
    secret = tmp_path / "pw"
    secret.write_text("from-file\n")
    monkeypatch.setenv("DB_HOST", "h")
    monkeypatch.setenv("DB_PASSWORD", "from-env")
    monkeypatch.setenv("DB_PASSWORD_FILE", str(secret))
    assert ":from-file@" in (database_url() or "")


def test_without_a_database_the_app_boots_and_reports_disabled(monkeypatch):
    monkeypatch.delenv("DB_HOST", raising=False)
    with TestClient(create_app()) as client:
        body = client.get("/readyz").json()
    assert body["checks"]["database"] == "disabled"


async def test_unreachable_database_is_down():
    assert await Database("postgresql+asyncpg://kit@127.0.0.1:1/api").status() == "down"


@pytest.mark.skipif(os.environ.get("INTEGRATION") != "1", reason="needs Postgres")
async def test_migrates_and_stores_an_item(monkeypatch):
    """Against the dev database: `pnpm infra:dev`, then INTEGRATION=1 (see docs/api-modules.md)."""
    monkeypatch.setenv("DB_HOST", os.environ.get("DB_HOST", "127.0.0.1"))
    monkeypatch.setenv("DB_PORT", os.environ.get("DB_PORT", "5441"))
    monkeypatch.setenv("DB_PASSWORD", os.environ.get("DB_PASSWORD", "kit"))
    import asyncio

    await asyncio.to_thread(migrate)
    await asyncio.to_thread(migrate)  # idempotent
    database = Database(database_url())
    assert database.sessions is not None
    title = f"item {uuid.uuid4()}"
    async with database.sessions() as session:
        session.add(Item(title=title))
        await session.commit()
        found = (
            await session.execute(select(Item).where(Item.title == title))
        ).scalar_one()
        assert found.created_at is not None
        await session.delete(found)
        await session.commit()
    assert await database.status() == "up"
    await database.close()
