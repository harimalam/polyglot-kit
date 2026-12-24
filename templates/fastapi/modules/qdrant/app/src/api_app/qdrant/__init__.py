"""A Qdrant client. Without QDRANT_URL there is no client and /readyz leaves it out. Put the port
in the URL (the client assumes 6333). Filter by the user's or tenant's id in every query.

    async def ask(qdrant: Annotated[AsyncQdrantClient | None, Depends(get_qdrant)]):
        collections = await qdrant.get_collections()
"""

from fastapi import FastAPI, Request
from qdrant_client import AsyncQdrantClient

from ..config import env, read_secret


def create_qdrant() -> AsyncQdrantClient | None:
    url = env("QDRANT_URL")
    if not url:
        return None
    return AsyncQdrantClient(
        url=url,
        api_key=read_secret(env("QDRANT_API_KEY"), env("QDRANT_API_KEY_FILE")),
        timeout=5,
        check_compatibility=False,
    )


def install(app: FastAPI) -> None:
    client = create_qdrant()
    app.state.qdrant = client

    async def status() -> str:
        if client is None:
            return "disabled"
        await client.get_collections()
        return "up"

    app.state.checks["qdrant"] = status
    if client is not None:
        app.state.on_shutdown.append(client.close)


def get_qdrant(request: Request) -> AsyncQdrantClient | None:
    return request.app.state.qdrant
