"""The engine and its URL, shared by the API and the AI service."""

import logging
from urllib.parse import quote

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine

from ..config import env, env_int, read_secret

log = logging.getLogger("api.database")


def database_url() -> str | None:
    host = env("DB_HOST")
    if not host:
        return None
    user = quote(env("DB_USER", "kit") or "kit")
    password = read_secret(env("DB_PASSWORD"), env("DB_PASSWORD_FILE"))
    auth = f"{user}:{quote(password, safe='')}" if password else user
    port = env_int("DB_PORT", 5432)
    return f"postgresql+asyncpg://{auth}@{host}:{port}/{env('DB_NAME', 'api')}"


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
