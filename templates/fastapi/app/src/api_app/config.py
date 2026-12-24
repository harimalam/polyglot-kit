"""Environment helpers. Each module reads its own variables (names match .env.example), so removing a
module removes its configuration too. Secrets use the *_FILE convention: Swarm/Docker secrets are files."""

import os
from pathlib import Path


def env(name: str, default: str | None = None) -> str | None:
    # The AI service has its own data stores, so there these are AI_DB_*, AI_VALKEY_* and AI_QDRANT_*.
    if __package__ == "ai_grpc" and name.startswith(("DB_", "VALKEY_", "QDRANT_")):
        name = f"AI_{name}"
    value = os.environ.get(name)
    return value if value else default


def env_int(name: str, default: int) -> int:
    """A positive whole number. A bad value stops the process at startup, naming the variable."""
    value = env(name)
    if value is None:
        return default
    if not value.isdigit() or int(value) < 1:
        raise ValueError(f"{name} must be a positive whole number, not {value!r}")
    return int(value)


def env_bool(name: str, default: bool) -> bool:
    value = env(name)
    if value is None:
        return default
    if value not in ("true", "false"):
        raise ValueError(f'{name} must be "true" or "false", not {value!r}')
    return value == "true"


def docs_enabled() -> bool:
    """/docs and /openapi.json: on outside production, off in it, unless DOCS_ENABLED says."""
    return env_bool("DOCS_ENABLED", env("NODE_ENV") != "production")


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
