"""Environment helpers. Each module reads its own variables (names match .env.example), so removing a
module removes its configuration too. Secrets use the *_FILE convention: Swarm/Docker secrets are files."""

import os
from pathlib import Path


def env(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name)
    return value if value else default


def env_int(name: str, default: int) -> int:
    return int(env(name) or default)


def env_bool(name: str, default: bool) -> bool:
    return (env(name) or str(default)).lower() == "true"


def read_secret(value: str | None, file: str | None) -> str | None:
    """A secret from `NAME_FILE` (preferred) or `NAME`."""
    if file:
        return Path(file).read_text().strip()
    return value


def origins(*values: str | None) -> list[str]:
    """Comma-separated origin lists (CORS_ORIGINS, CORS_EXTRA_ORIGINS) merged, blanks dropped."""
    return [
        o.strip() for value in values for o in (value or "").split(",") if o.strip()
    ]


def cors_origins() -> list[str]:
    return origins(
        env("CORS_ORIGINS", "http://localhost:3000"), env("CORS_EXTRA_ORIGINS")
    )
