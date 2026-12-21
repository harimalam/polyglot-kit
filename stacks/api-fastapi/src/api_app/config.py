import os


def origins(*values: str | None) -> list[str]:
    """Comma-separated origin lists (CORS_ORIGINS, CORS_EXTRA_ORIGINS) merged, blanks dropped."""
    return [
        o.strip() for value in values for o in (value or "").split(",") if o.strip()
    ]


def cors_origins() -> list[str]:
    return origins(
        os.environ.get("CORS_ORIGINS", "http://localhost:3000"),
        os.environ.get("CORS_EXTRA_ORIGINS"),
    )
