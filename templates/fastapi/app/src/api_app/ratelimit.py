"""A fixed-window rate limit per client address (THROTTLE_LIMIT requests per THROTTLE_TTL_MS).

shortcut: counters live in this process, so with N replicas the real limit is up to N times higher.
Use the cache module (a shared counter) when you need an exact limit across replicas.
Behind a reverse proxy run uvicorn with --proxy-headers and --forwarded-allow-ips so the address
is the client's, not the proxy's.
"""

import time

from .config import env_int

EXEMPT = ("/healthz", "/readyz")


class RateLimiter:
    def __init__(self, limit: int, window_seconds: float) -> None:
        self.limit, self.window = limit, window_seconds
        self.hits: dict[str, tuple[float, int]] = {}

    def allow(self, key: str, now: float | None = None) -> bool:
        now = time.monotonic() if now is None else now
        if (
            len(self.hits) > 10_000
        ):  # drop expired windows so the table cannot grow forever
            self.hits = {k: v for k, v in self.hits.items() if now - v[0] < self.window}
        start, count = self.hits.get(key, (now, 0))
        if now - start >= self.window:
            start, count = now, 0
        self.hits[key] = (start, count + 1)
        return count + 1 <= self.limit


def from_env() -> RateLimiter:
    return RateLimiter(
        env_int("THROTTLE_LIMIT", 100), env_int("THROTTLE_TTL_MS", 60_000) / 1000
    )
