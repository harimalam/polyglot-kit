# {{name}}

Created with [create-polyglot-kit](https://github.com/harimalam/polyglot-kit) ({{source}}). This page lists only what your project contains.

## Start

You need [mise](https://mise.jdx.dev) (it installs Node, pnpm and every other tool at the pinned version) and Docker for the local services.

Run these in order:

| Command                | What it does                                                        |
| ---------------------- | ------------------------------------------------------------------- |
| `mise install`         | The pinned toolchain, once                                          |
| `mise run setup`       | Install all dependencies                                            |
| `cp .env.example .env` | Local settings; the defaults work as they are                       |
| `pnpm infra:dev`       | Start the local services (Docker). `pnpm infra:dev:down` stops them | <!-- kit:api --> |
| `mise run dev`         | Run the apps with the settings from `.env`                          |

A port already in use? Change it in `.env` (the list is at the bottom of `.env.example`), along with the setting that points at it.

## Open

| What                                              | Where                                                 |
| ------------------------------------------------- | ----------------------------------------------------- |
| Web app                                           | http://localhost:3000                                 | <!-- kit:web -->         |
| AI demo (web)                                     | http://localhost:3000/demo                            | <!-- kit:ai -->          | <!-- kit:web --> |
| API                                               | http://localhost:3001                                 | <!-- kit:api -->         |
| API health: every dependency and whether it is up | http://localhost:3001/readyz                          | <!-- kit:api -->         |
| API docs                                          | http://localhost:3001/docs                            | <!-- kit:api -->         |
| AI service health                                 | http://localhost:8000/readyz                          | <!-- kit:ai-service -->  |
| Desktop (Electron)                                | `mise exec -- pnpm dev:electron` in a second terminal | <!-- kit:electron -->    |
| Desktop (Tauri)                                   | `mise exec -- pnpm dev:tauri` in a second terminal    | <!-- kit:tauri -->       |
| Mobile                                            | `mise exec -- pnpm dev:mobile` in a second terminal   | <!-- kit:mobile -->      |
| Mails sent in development (Mailpit)               | http://localhost:8025                                 | <!-- kit:mail-host -->   |
| Qdrant dashboard                                  | http://localhost:6333/dashboard                       | <!-- kit:qdrant-host --> |
| Keycloak admin (admin / admin)                    | http://localhost:8080                                 | <!-- kit:auth-host -->   |
| Logs, traces and metrics (Grafana)                | http://localhost:3030                                 | <!-- kit:monitoring -->  |

<!-- kit:begin auth -->
## Sign in

The API checks OpenID Connect access tokens. `GET /auth/me` returns the signed-in user.

- The local Keycloak already has a `kit` realm and the user **developer** / **developer** (role `admin`). It takes about half a minute to start. <!-- kit:auth-host -->
- Set `KEYCLOAK_ISSUER` and `KEYCLOAK_AUDIENCE` in `.env` to your identity provider. <!-- kit:auth -->
- Web: press **Sign in** at the top of any page. Screens: `apps/web/src/components/auth-status.tsx`, logic: `apps/web/src/lib/auth.ts`. <!-- kit:auth-ui --> <!-- kit:web -->
- Desktop (Electron): press **Sign in**; your browser opens and returns to the app. Logic: `apps/desktop/electron/auth.ts`. <!-- kit:auth-ui --> <!-- kit:electron -->
- A signed-in user gets a row in the `users` table on their first request. <!-- kit:users -->
<!-- kit:end auth -->

<!-- kit:begin api -->
## What is set up in the API

Module code is in `apps/api/src/`, one folder each. <!-- kit:api-nest -->
Module code is in `apps/api/src/api_app/`, one folder each. <!-- kit:api-fastapi -->
Every setting is described in [docs/development.md](docs/development.md).

| Piece    | What you have                                                                                                       | Settings                        |
| -------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Config   | All settings read from the environment and checked at start                                                         | `.env`                          | <!-- kit:api -->         |
| API docs | OpenAPI at `/docs`, off in production                                                                               | `DOCS_ENABLED`                  | <!-- kit:api -->         |
| Database | PostgreSQL with migrations                                                                                          | `DB_*`                          | <!-- kit:database -->    |
| ORM      | Drizzle: schema in `apps/api/src/database/schema.ts`, `pnpm --filter api db:generate` for a migration               | `DB_*`                          | <!-- kit:api-nest -->    | <!-- kit:database --> |
| ORM      | SQLAlchemy with Alembic: models in `apps/api/src/api_app/database/models.py`                                        | `DB_*`                          | <!-- kit:api-fastapi --> | <!-- kit:database --> |
| Cache    | Valkey (Redis-compatible) JSON cache                                                                                | `VALKEY_*`                      | <!-- kit:cache -->       |
| Mail     | SMTP or Resend                                                                                                      | `MAIL_*`, `SMTP_*`              | <!-- kit:mail -->        |
| Storage  | S3-compatible files with presigned uploads and downloads                                                            | `STORAGE_*`                     | <!-- kit:storage -->     |
| pgvector | Vector columns in the same Postgres                                                                                 | `DB_*`                          | <!-- kit:pgvector -->    |
| Qdrant   | Vector database client                                                                                              | `QDRANT_*`                      | <!-- kit:qdrant -->      |
| Auth     | Token checks and roles                                                                                              | `KEYCLOAK_*`                    | <!-- kit:auth -->        |
| AI       | `POST /ai/generate` and `/ai/generate/stream`. Set `ANTHROPIC_API_KEY` for real answers; without it you get an echo | `ANTHROPIC_API_KEY`, `AI_MODEL` | <!-- kit:ai -->          |
<!-- kit:end api -->

## Everyday commands

| Command            | What it does                                                                      |
| ------------------ | --------------------------------------------------------------------------------- |
| `pnpm check`       | Lint, typecheck and tests. Run it before every push                               |
| `pnpm build`       | Build everything                                                                  |
| `pnpm versions`    | Framework versions in use                                                         |
| `pnpm bootstrap`   | Prepare a server once: Docker, HTTPS and sign-in ([hackathon](docs/hackathon.md)) |
| `pnpm ship`        | Deploy to that server                                                             |
| `pnpm infra:check` | Validate the deployment files                                                     |
| `pnpm kit list`    | Optional features; `pnpm kit add <name> --yes` or `pnpm kit remove <name> --yes`  |

## Documentation

- [architecture](docs/architecture.md): how the pieces fit.
- [development](docs/development.md): settings, ports, adding a feature end to end.
- [API modules](docs/api-modules.md): how each module works. <!-- kit:api-nest -->
- [deployment](docs/deployment.md): Docker images, health checks, scaling.
- [hackathon](docs/hackathon.md): deploy to one VM with `pnpm bootstrap` and `pnpm ship`.
- [infrastructure](docs/infrastructure.md): the self-hosted platform.
- [desktop](docs/desktop.md): develop, release and sign the desktop app. <!-- kit:desktop -->
- [security](docs/security.md): threat model, rotation, leaks.
- [cli](docs/cli.md): add or remove features.
- [AGENTS.md](AGENTS.md): rules for AI coding agents.

## License

[MIT](LICENSE). Replace the copyright holder with your own.
