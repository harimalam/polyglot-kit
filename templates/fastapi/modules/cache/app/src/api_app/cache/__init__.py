"""A small JSON cache on Valkey (Redis protocol). Without VALKEY_HOST it degrades to "always a miss",
so code written against it works unchanged with no cache running. Never cache anything per user
without the user id in the key."""

import json
import logging
from collections.abc import Awaitable, Callable
from typing import Any

from fastapi import FastAPI, Request
from redis.asyncio import Redis

from ..config import env, env_int, read_secret

log = logging.getLogger("api.cache")


class Cache:
    def __init__(self, client: Redis | None) -> None:
        self.client = client

    @property
    def enabled(self) -> bool:
        return self.client is not None

    async def get(self, key: str) -> Any | None:
        if self.client is None:
            return None
        raw = await self.client.get(key)
        return None if raw is None else json.loads(raw)

    async def set(self, key: str, value: Any, ttl_seconds: int) -> None:
        if self.client is not None:
            await self.client.set(key, json.dumps(value), ex=ttl_seconds)

    async def delete(self, key: str) -> None:
        if self.client is not None:
            await self.client.delete(key)

    async def remember(
        self, key: str, ttl_seconds: int, compute: Callable[[], Awaitable[Any]]
    ) -> Any:
        """The cached value, or compute, store and return it."""
        hit = await self.get(key)
        if hit is not None:
            return hit
        value = await compute()
        await self.set(key, value, ttl_seconds)
        return value

    async def status(self) -> str:
        if self.client is None:
            return "disabled"
        try:
            return "up" if await self.client.ping() else "down"
        except Exception:
            log.warning("Cache check failed", exc_info=True)
            return "down"

    async def close(self) -> None:
        if self.client is not None:
            await self.client.aclose()


def create_cache() -> Cache:
    host = env("VALKEY_HOST")
    if not host:
        return Cache(None)
    return Cache(
        Redis(
            host=host,
            port=env_int("VALKEY_PORT", 6379),
            password=read_secret(env("VALKEY_PASSWORD"), env("VALKEY_PASSWORD_FILE")),
            socket_connect_timeout=2,
        )
    )


def install(app: FastAPI) -> None:
    cache = create_cache()
    app.state.cache = cache

    app.state.checks["cache"] = cache.status
    app.state.on_shutdown.append(cache.close)


def get_cache(request: Request) -> Cache:
    return request.app.state.cache
