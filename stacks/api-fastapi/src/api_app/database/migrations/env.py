"""Alembic environment: async engine, one transaction, and an advisory lock so that several replicas
starting together migrate one at a time (the others wait, then find nothing left to do)."""

import asyncio

from alembic import context
from sqlalchemy import text
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import create_async_engine

from api_app.database import database_url
from api_app.database.models import Base

# Arbitrary constant shared by every replica.
MIGRATION_LOCK_ID = 727_427_001


def run(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        connection.execute(text(f"select pg_advisory_xact_lock({MIGRATION_LOCK_ID})"))
        context.run_migrations()


async def run_async() -> None:
    url = database_url()
    if url is None:
        raise RuntimeError("Set DB_HOST (and the other DB_* variables) to migrate")
    engine = create_async_engine(url)
    async with engine.connect() as connection:
        await connection.run_sync(run)
    await engine.dispose()


asyncio.run(run_async())
