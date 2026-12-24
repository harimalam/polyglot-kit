"""The AI service's own PostgreSQL (AI_DB_*). Without AI_DB_HOST the module stays idle.

database = app.state.database
async with database.sessions() as session: ...
"""

from fastapi import FastAPI

from .connection import Database, database_url


def install(app: FastAPI) -> None:
    database = Database(database_url())
    app.state.database = database
    app.state.checks["database"] = database.status
    app.state.on_shutdown.append(database.close)
