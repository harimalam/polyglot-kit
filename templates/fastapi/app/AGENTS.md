# API (FastAPI)

The API is a FastAPI app managed with `uv` (`uv add`, `uv sync`, never `pip`). Lint and format with Ruff. Tests are pytest (`pytest-asyncio`, `asyncio_mode = "auto"`).

- Same contract as the NestJS stack: `GET /healthz` (liveness, no downstream calls), `GET /readyz` (readiness), one error body `{ statusCode, message, error }` (see `packages/contracts`), the same environment variable names and ports.
- A module registers a readiness check in `app.state.checks` (it returns `"up"`, `"down"` or `"disabled"`) and hooks in `app.state.on_startup` / `on_shutdown`. Do not call a dependency from `/healthz`.
- Use `env_int` / `env_bool` for numbers and flags so a bad value stops startup. FastAPI builds `/docs` and `/openapi.json` from the routes; they are off in production unless `DOCS_ENABLED=true`. Read configuration from environment variables with the names in `.env.example`, through `api_app/config.py`. Secrets use the `*_FILE` convention and are server-side only.
- Rate limiting (`THROTTLE_LIMIT`, `THROTTLE_TTL_MS`) is per process: see `ratelimit.py` for the limit.
- Run `pnpm check` before finishing: it runs Ruff and the tests for this app.

## Modules

Each module is one folder in `src/api_app/`, installed in `app.py`, idle until its variables are set, and removable with `pnpm kit remove <module> --yes`.

- **database**: SQLAlchemy 2 (async, asyncpg) and Alembic. Tables go in `database/models.py`; `uv run alembic revision --autogenerate -m "what changed"` creates a migration, which you review and commit. Migrations run at startup under an advisory lock (`DB_MIGRATE_ON_START`), so keep them backwards compatible. Use `Depends(get_session)`. Integration test: `pnpm infra:dev`, then `INTEGRATION=1 uv run pytest tests/test_database.py`. <!-- kit:database -->
- **cache**: `Depends(get_cache)` gives a JSON cache on Valkey (`get`, `set`, `delete`, `remember`). Without `VALKEY_HOST` every read is a miss. Never cache per user without the user id in the key. <!-- kit:cache -->
- **mail**: `Depends(get_mail)`; `await mail.send(MailMessage(...))`. `MAIL_PROVIDER` is `smtp` (Mailpit in dev) or `resend`; unset answers 503. <!-- kit:mail -->
- **storage**: `Depends(get_storage)`; `presign_upload` and `presign_download` return short-lived URLs, files never pass through the API. Namespace keys by owner and check ownership before signing. <!-- kit:storage -->
- **users**: a `users` table (`database/models.py`) filled from the token on a user's first authenticated request; the key is the Keycloak `sub`, so reference it from your own tables. <!-- kit:users -->
- **pgvector**: the `vector` extension is turned on in the app's database at startup. Add a column with `embedding: Mapped[list[float]] = mapped_column(Vector(1536))` (`from pgvector.sqlalchemy import Vector`) and order by `Model.embedding.cosine_distance(query)`. <!-- kit:pgvector -->
- **qdrant**: `Depends(get_qdrant)` gives the Qdrant client, or `None` without `QDRANT_URL`. Filter by the user's or tenant's id in every query. <!-- kit:qdrant -->
- **auth**: `Depends(authenticated("role"))` verifies a Keycloak access token against the realm's keys and returns an `AuthUser`. Unset `KEYCLOAK_ISSUER` fails closed (503). `GET /auth/me` is the quickest end-to-end check. <!-- kit:auth -->
- **ai**: `Depends(get_ai)`; `POST /ai/generate` and `/ai/generate/stream` (NDJSON) with the bodies in `packages/contracts`, so the web, mobile and desktop demos work unchanged. `ANTHROPIC_API_KEY` (or `_FILE`) selects Anthropic (`AI_MODEL`); without it a placeholder echoes the prompt. Add a provider in `create_provider`. Readiness never calls the provider. <!-- kit:ai -->
