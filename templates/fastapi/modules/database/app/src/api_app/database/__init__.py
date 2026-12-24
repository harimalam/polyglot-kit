"""PostgreSQL through SQLAlchemy (async, asyncpg) with Alembic migrations.

Without DB_HOST the module stays idle: the app boots, readiness reports "disabled". Inject a session
with `Depends(get_session)`. Tables live in models.py; create a migration with
`uv run alembic revision --autogenerate -m "what changed"` and commit it. Migrations run at startup
under an advisory lock, so keep them backwards compatible (expand, then contract).
"""

import asyncio
import logging
from collections.abc import AsyncIterator
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi import FastAPI, Request
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import env_bool
from .connection import Database, database_url

__all__ = ["Database", "database_url", "get_session", "install", "migrate"]

log = logging.getLogger("api.database")

MIGRATIONS = Path(__file__).parent / "migrations"


def migrate() -> None:
    """Apply pending migrations (blocking; env.py takes the advisory lock)."""
    config = Config()
    config.set_main_option("script_location", str(MIGRATIONS))
    command.upgrade(config, "head")


def install(app: FastAPI) -> None:
    database = Database(database_url())
    app.state.database = database

    app.state.checks["database"] = database.status

    async def startup() -> None:
        if database.enabled and env_bool("DB_MIGRATE_ON_START", True):
            await asyncio.to_thread(migrate)
            log.info("Database migrations are up to date")

    app.state.on_startup.append(startup)
    app.state.on_shutdown.append(database.close)


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """A session for one request. Commit explicitly; it is rolled back otherwise."""
    database: Database = request.app.state.database
    if database.sessions is None:
        from fastapi import HTTPException

        raise HTTPException(503, "Database is not configured (set DB_HOST)")
    async with database.sessions() as session:
        yield session
