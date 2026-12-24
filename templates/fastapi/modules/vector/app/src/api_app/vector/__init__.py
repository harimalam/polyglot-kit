"""Text and its embedding in pgvector, searched per owner. Embeddings come from any OpenAI-compatible
`POST {EMBEDDINGS_URL}/embeddings`. Unset EMBEDDINGS_URL (or no database) leaves the module idle.

    async def ask(vector: Annotated[VectorService, Depends(get_vector)], ...):
        await vector.add(user.id, text)
        matches = await vector.search(user.id, question)

shortcut: the table is created at startup, outside the migrations; changing EMBEDDINGS_DIMENSIONS means
dropping the `embeddings` table and adding the text again.
"""

import json
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException, Request
from sqlalchemy import text

from ..config import env, env_int, read_secret

# Arbitrary constant shared by every replica: only one creates the table at a time.
LOCK_ID = 727_427_002


class VectorService:
    def __init__(
        self, app: FastAPI, client: httpx.AsyncClient | None = None
    ) -> None:
        self.app = app
        self.url = env("EMBEDDINGS_URL")
        self.key = read_secret(
            env("EMBEDDINGS_API_KEY"), env("EMBEDDINGS_API_KEY_FILE")
        )
        self.model = env("EMBEDDINGS_MODEL", "text-embedding-3-small")
        self.dimensions = env_int("EMBEDDINGS_DIMENSIONS", 1536)
        if self.dimensions > 2000:
            raise ValueError("EMBEDDINGS_DIMENSIONS must be at most 2000")
        self.client = client or httpx.AsyncClient(timeout=30)

    @property
    def engine(self):
        return self.app.state.database.engine

    @property
    def enabled(self) -> bool:
        return bool(self.url and self.engine is not None)

    def assert_enabled(self) -> None:
        if not self.enabled:
            raise HTTPException(
                503, "Vector search is not configured (set DB_HOST and EMBEDDINGS_URL)"
            )

    async def setup(self) -> None:
        if not self.enabled:
            return
        async with self.engine.begin() as connection:
            for statement in (
                f"select pg_advisory_xact_lock({LOCK_ID})",
                "create extension if not exists vector",
                f"""create table if not exists embeddings (
                    id uuid primary key default gen_random_uuid(),
                    owner_id text not null,
                    content text not null,
                    metadata jsonb not null default '{{}}',
                    embedding vector({self.dimensions}) not null,
                    created_at timestamptz not null default now()
                )""",
                "create index if not exists embeddings_owner on embeddings (owner_id)",
                (
                    "create index if not exists embeddings_vector on embeddings"
                    " using hnsw (embedding vector_cosine_ops)"
                ),
            ):
                await connection.execute(text(statement))

    async def embed(self, content: str) -> str:
        """The embedding of `content`, written the way pgvector reads it."""
        self.assert_enabled()
        headers = {"authorization": f"Bearer {self.key}"} if self.key else {}
        try:
            response = await self.client.post(
                f"{self.url.rstrip('/')}/embeddings",
                headers=headers,
                json={"model": self.model, "input": content},
            )
            response.raise_for_status()
            embedding = response.json()["data"][0]["embedding"]
        except (httpx.HTTPError, KeyError, IndexError, ValueError):
            raise HTTPException(502, "The embeddings service failed") from None
        if len(embedding) != self.dimensions:
            raise HTTPException(502, "The embeddings service failed")
        return json.dumps(embedding)

    async def add(
        self, owner_id: str, content: str, metadata: dict[str, Any] | None = None
    ) -> str:
        """Store a piece of text for an owner (a user id, a tenant id). Returns its id."""
        values = {
            "owner": owner_id,
            "content": content,
            "metadata": json.dumps(metadata or {}),
            "vector": await self.embed(content),
        }
        async with self.engine.begin() as connection:
            result = await connection.execute(
                text(
                    "insert into embeddings (owner_id, content, metadata, embedding) values"
                    " (:owner, :content, cast(:metadata as jsonb), cast(:vector as vector))"
                    " returning id"
                ),
                values,
            )
            return str(result.scalar_one())

    async def search(
        self, owner_id: str, query: str, limit: int = 5
    ) -> list[dict[str, Any]]:
        """The owner's closest texts. Another owner's rows are filtered out in the query itself."""
        values = {
            "owner": owner_id,
            "vector": await self.embed(query),
            "limit": limit,
        }
        async with self.engine.connect() as connection:
            result = await connection.execute(
                text(
                    "select id, content, metadata,"
                    " 1 - (embedding <=> cast(:vector as vector)) as score"
                    " from embeddings where owner_id = :owner"
                    " order by embedding <=> cast(:vector as vector) limit :limit"
                ),
                values,
            )
            return [dict(row) for row in result.mappings()]

    async def remove(self, owner_id: str, item_id: str) -> None:
        self.assert_enabled()
        async with self.engine.begin() as connection:
            await connection.execute(
                text("delete from embeddings where id = :id and owner_id = :owner"),
                {"id": item_id, "owner": owner_id},
            )


def get_vector(request: Request) -> VectorService:
    return request.app.state.vector


def install(app: FastAPI) -> None:
    vector = VectorService(app)
    app.state.vector = vector
    app.state.on_startup.append(vector.setup)
    app.state.on_shutdown.append(vector.client.aclose)
