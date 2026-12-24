"""pgvector on the app's Postgres: turns the `vector` extension on at startup and reports it in
/readyz. Query it through the database connection. Without a database it does nothing."""

from fastapi import FastAPI
from sqlalchemy import text

# Arbitrary constant shared by every replica: only one creates the extension at a time.
LOCK_ID = 727_427_002


def install(app: FastAPI) -> None:
    async def setup() -> None:
        engine = app.state.database.engine
        if engine is None:
            return
        async with engine.begin() as connection:
            await connection.execute(text(f"select pg_advisory_xact_lock({LOCK_ID})"))
            await connection.execute(text("create extension if not exists vector"))

    async def status() -> str:
        engine = app.state.database.engine
        if engine is None:
            return "disabled"
        async with engine.connect() as connection:
            found = await connection.execute(
                text("select 1 from pg_extension where extname = 'vector'")
            )
            return "up" if found.first() else "down"

    app.state.on_startup.append(setup)
    app.state.checks["pgvector"] = status
