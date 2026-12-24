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
from urllib.parse import quote

from alembic import command
from alembic.config import Config
from fastapi import FastAPI, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from ..config import env, env_bool, env_int, read_secret

log = logging.getLogger("api.database")

MIGRATIONS = Path(__file__).parent / "migrations"


def database_url() -> str | None:
    host = env("DB_HOST")
    if not host:
        return None
    user = quote(env("DB_USER", "kit") or "kit")
    password = read_secret(env("DB_PASSWORD"), env("DB_PASSWORD_FILE"))
    auth = f"{user}:{quote(password, safe='')}" if password else user
    port = env_int("DB_PORT", 5432)
    return f"postgresql+asyncpg://{auth}@{host}:{port}/{env('DB_NAME', 'api')}"


def migrate() -> None:
    """Apply pending migrations (blocking; env.py takes the advisory lock)."""
    config = Config()
    config.set_main_option("script_location", str(MIGRATIONS))
    command.upgrade(config, "head")


class Database:
    def __init__(self, url: str | None) -> None:
        self.engine: AsyncEngine | None = create_async_engine(url) if url else None
        self.sessions = (
            async_sessionmaker(self.engine, expire_on_commit=False)
            if self.engine
            else None
        )

    @property
    def enabled(self) -> bool:
        return self.engine is not None

    async def status(self) -> str:
        """Readiness: "disabled" without a database, otherwise whether `select 1` works."""
        if self.engine is None:
            return "disabled"
        try:
            async with self.engine.connect() as connection:
                await connection.execute(text("select 1"))
            return "up"
        except Exception:
            log.warning("Database check failed", exc_info=True)
            return "down"

    async def close(self) -> None:
        if self.engine:
            await self.engine.dispose()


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
