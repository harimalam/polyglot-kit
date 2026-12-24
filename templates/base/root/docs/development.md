# Development

## Setup

```bash
mise install       # the pinned toolchain: Node and pnpm (plus Python, uv and buf for the AI service)
mise run setup     # pnpm install (plus uv sync and gRPC stubs for the AI service)
pnpm dev           # web, api, the AI service if you kept it, and the contracts watcher
pnpm dev:mobile    # Expo (separate terminal) # kit:mobile
```

`pnpm dev` runs through Turborepo, which builds `@kit/contracts` (and generates the gRPC stubs, with the AI service) first.

## Ports

| Service           | Port  | Notes                                    |
| ----------------- | ----- | ---------------------------------------- |
| Web               | 3000  |                                          | <!-- kit:web -->        |
| API               | 3001  | Chosen so it does not clash with Next.js | <!-- kit:api -->        |
| AI service (HTTP) | 8000  | `/healthz`                               | <!-- kit:ai-service --> |
| AI service (gRPC) | 50051 |                                          | <!-- kit:ai-service --> |

Local infrastructure (`pnpm infra:dev`, see [Infrastructure](infrastructure.md)) adds the backing services for the modules you kept (Postgres, Valkey, Mailpit, S3 storage; ports in the variable table below) and Grafana with OTLP (3030, 4317, 4318). All bind to `127.0.0.1`.

If something else already uses a port, the dev server fails to start. Free the port or set the variable below.

## Environment variables

| Variable                         | Used by      | Default                   | Notes                                                                                                                        |
| -------------------------------- | ------------ | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                           | api          | `3001`                    |                                                                                                                              | <!-- kit:api -->           |
| `CORS_ORIGINS`                   | api          | `http://localhost:3000`   | Comma-separated list of allowed browser origins                                                                              | <!-- kit:api -->           |
| `CORS_EXTRA_ORIGINS`             | api          | _(empty)_                 | Added to `CORS_ORIGINS`; the desktop shells' origins (`tauri://localhost`, `http://tauri.localhost`, `app://bundle`) go here |
| `AI_GRPC_ADDRESS`                | api          | `127.0.0.1:50051`         | Where the AI service listens <!-- kit:ai-service -->                                                                         |
| `AI_GRPC_TIMEOUT_MS`             | api          | `30000`                   | Deadline for unary gRPC calls <!-- kit:ai-service -->                                                                        |
| `AI_GRPC_STREAM_TIMEOUT_MS`      | api          | `120000`                  | Deadline for streaming calls <!-- kit:ai-service -->                                                                         |
| `LOG_LEVEL`                      | api          | `log`                     | `debug`, `log`, `warn` or `error`                                                                                            | <!-- kit:api -->           |
| `TRUSTED_PROXIES`                | api          | none                      | Reverse proxies whose `X-Forwarded-For` is believed; the stack file sets the overlay network                                 | <!-- kit:api -->           |
| `DOCS_ENABLED`                   | api          | _(on, off in production)_ | Serves `/docs` (Swagger UI) and `/openapi.json`; set `true` or `false` to override                                           |                            |
| `THROTTLE_LIMIT`                 | api          | `100`                     | Requests allowed per client per window                                                                                       | <!-- kit:api -->           |
| `THROTTLE_TTL_MS`                | api          | `60000`                   | Rate-limit window, in milliseconds                                                                                           | <!-- kit:api -->           |
| `DB_HOST`                        | api          | none                      | PostgreSQL host. Unset means no database (readiness skips it) <!-- kit:database -->                                          |
| `DB_PORT`                        | api          | `5432`                    | PostgreSQL port (`5441` for the `compose.dev.yaml` database) <!-- kit:database -->                                           |
| `DB_USER`                        | api          | `kit`                     | PostgreSQL user <!-- kit:database -->                                                                                        |
| `DB_NAME`                        | api          | `api`                     | PostgreSQL database <!-- kit:database -->                                                                                    |
| `DB_PASSWORD`                    | api          | none                      | **Secret.** Use `DB_PASSWORD_FILE` in deployments <!-- kit:database -->                                                      |
| `DB_PASSWORD_FILE`               | api          | none                      | **Secret.** Path of a file holding the password (a Swarm secret); wins over `DB_PASSWORD` <!-- kit:database -->              |
| `DB_MIGRATE_ON_START`            | api          | `true`                    | Apply pending migrations at startup, under an advisory lock <!-- kit:database -->                                            |
| `VALKEY_HOST`                    | api          | none                      | Valkey/Redis host. Unset means no cache: reads miss, writes are dropped <!-- kit:cache -->                                   |
| `VALKEY_PORT`                    | api          | `6379`                    | Valkey port (`6381` for the `compose.dev.yaml` one) <!-- kit:cache -->                                                       |
| `VALKEY_PASSWORD`                | api          | none                      | **Secret.** Use `VALKEY_PASSWORD_FILE` in deployments <!-- kit:cache -->                                                     |
| `VALKEY_PASSWORD_FILE`           | api          | none                      | **Secret.** File holding the password; wins over `VALKEY_PASSWORD` <!-- kit:cache -->                                        |
| `MAIL_PROVIDER`                  | api          | `none`                    | `none`, `smtp` or `resend`. `none` makes sending fail with a clear error <!-- kit:mail -->                                   |
| `MAIL_FROM`                      | api          | none                      | Sender, e.g. `App <noreply@example.com>`; required when a provider is set <!-- kit:mail -->                                  |
| `SMTP_HOST`                      | api          | none                      | SMTP server (Mailpit in development) <!-- kit:mail -->                                                                       |
| `SMTP_PORT`                      | api          | `1025`                    | SMTP port <!-- kit:mail -->                                                                                                  |
| `SMTP_SECURE`                    | api          | `false`                   | `true` for implicit TLS (port 465) <!-- kit:mail -->                                                                         |
| `SMTP_USER`                      | api          | none                      | SMTP username <!-- kit:mail -->                                                                                              |
| `SMTP_PASSWORD`                  | api          | none                      | **Secret.** Use `SMTP_PASSWORD_FILE` in deployments <!-- kit:mail -->                                                        |
| `SMTP_PASSWORD_FILE`             | api          | none                      | **Secret.** File holding the SMTP password <!-- kit:mail -->                                                                 |
| `RESEND_API_KEY`                 | api          | none                      | **Secret.** Resend API key; use `RESEND_API_KEY_FILE` in deployments <!-- kit:mail -->                                       |
| `RESEND_API_KEY_FILE`            | api          | none                      | **Secret.** File holding the Resend API key <!-- kit:mail -->                                                                |
| `STORAGE_BUCKET`                 | api          | none                      | S3 bucket. Unset disables storage <!-- kit:storage -->                                                                       |
| `STORAGE_ENDPOINT`               | api          | none                      | S3-compatible endpoint (RustFS `http://127.0.0.1:9000`); unset for AWS S3 <!-- kit:storage -->                               |
| `STORAGE_REGION`                 | api          | `us-east-1`               | S3 region <!-- kit:storage -->                                                                                               |
| `STORAGE_ACCESS_KEY_ID`          | api          | none                      | S3 access key id <!-- kit:storage -->                                                                                        |
| `STORAGE_SECRET_ACCESS_KEY`      | api          | none                      | **Secret.** Use `STORAGE_SECRET_ACCESS_KEY_FILE` in deployments <!-- kit:storage -->                                         |
| `STORAGE_SECRET_ACCESS_KEY_FILE` | api          | none                      | **Secret.** File holding the S3 secret key <!-- kit:storage -->                                                              |
| `STORAGE_FORCE_PATH_STYLE`       | api          | `true`                    | Path-style S3 URLs (needed by most self-hosted S3 servers) <!-- kit:storage -->                                              |
| `QDRANT_URL`                     | api          | none                      | Qdrant base URL, port included; unset means no client <!-- kit:qdrant -->                                                    |
| `QDRANT_API_KEY`                 | api          | none                      | **Secret.** API key of your Qdrant <!-- kit:qdrant -->                                                                       |
| `QDRANT_API_KEY_FILE`            | api          | none                      | The same, read from a file <!-- kit:qdrant -->                                                                               |
| `KEYCLOAK_ISSUER`                | api          | none                      | Realm URL, e.g. `https://auth.example.com/realms/kit`. Unset: protected routes answer 503 <!-- kit:auth -->                  |
| `KEYCLOAK_AUDIENCE`              | api          | none                      | Expected `aud` of access tokens (the API's client id); also selects client roles <!-- kit:auth -->                           |
| `AI_REQUIRE_AUTH`                | api          | `true` in production      | Whether the AI routes need a signed-in user <!-- kit:auth -->                                                                |
| `KEYCLOAK_WEB_CLIENT_ID`         | web          | `kit-web`                 | OpenID Connect client of the web sign-in <!-- kit:auth-ui -->                                                                |
| `VITE_OIDC_ISSUER`               | desktop      | the local realm           | Issuer built into the desktop app <!-- kit:auth-ui -->                                                                       |
| `VITE_OIDC_CLIENT_ID`            | desktop      | `kit-desktop`             | Client built into the desktop app <!-- kit:auth-ui -->                                                                       |
| `API_KEYCLOAK_PORT`              | compose      | `8080`                    | Host port of the dev Keycloak; change `KEYCLOAK_ISSUER` with it <!-- kit:auth-host -->                                       |
| `API_STORAGE_PORT`               | compose      | `9000`                    | Host port of the dev S3 storage in `compose.dev.yaml` <!-- kit:storage-host -->                                              |
| `API_QDRANT_PORT`                | compose      | `6333`                    | Host port of the API's dev Qdrant <!-- kit:qdrant-host -->                                                                   |
| `AI_QDRANT_PORT`                 | compose      | `6335`                    | Host port of the AI service's dev Qdrant <!-- kit:ai-qdrant -->                                                              |
| `HOST`                           | ai-grpc      | `0.0.0.0`                 | HTTP bind address <!-- kit:ai-service -->                                                                                    |
| `PORT`                           | ai-grpc      | `8000`                    | HTTP port                                                                                                                    | <!-- kit:ai-service -->    |
| `GRPC_ADDRESS`                   | ai-grpc      | `[::]:50051`              | gRPC bind address <!-- kit:ai-service -->                                                                                    |
| `API_URL`                        | web          | `http://localhost:3001`   | **Runtime.** Public API base URL; served to the browser by `/runtime-config.js`. Never a secret                              | <!-- kit:web -->           |
| `EXPO_PUBLIC_API_URL`            | mobile       | `http://localhost:3001`   | **Build time.** Android emulator: `http://10.0.2.2:3001`. Physical device: your machine's LAN IP <!-- kit:mobile -->         |
| `VITE_API_URL`                   | desktop      | `http://localhost:3001`   | **Build time**, public. The API the packaged desktop app talks to <!-- kit:desktop -->                                       |
| `AI_DB_HOST`                     | ai-grpc      | none                      | The AI service's own PostgreSQL; same meaning as the API's `DB_HOST` <!-- kit:ai-database -->                                |
| `AI_DB_PORT`                     | ai-grpc      | `5432`                    | The AI service's own PostgreSQL; same meaning as the API's `DB_PORT` <!-- kit:ai-database -->                                |
| `AI_DB_USER`                     | ai-grpc      | `kit`                     | The AI service's own PostgreSQL; same meaning as the API's `DB_USER` <!-- kit:ai-database -->                                |
| `AI_DB_NAME`                     | ai-grpc      | `api`                     | The AI service's own PostgreSQL; same meaning as the API's `DB_NAME` <!-- kit:ai-database -->                                |
| `AI_DB_PASSWORD`                 | ai-grpc      | none                      | The AI service's own PostgreSQL; same meaning as the API's `DB_PASSWORD` <!-- kit:ai-database -->                            |
| `AI_DB_PASSWORD_FILE`            | ai-grpc      | none                      | The AI service's own PostgreSQL; same meaning as the API's `DB_PASSWORD_FILE` <!-- kit:ai-database -->                       |
| `AI_VALKEY_HOST`                 | ai-grpc      | none                      | The AI service's own Valkey; same meaning as the API's `VALKEY_HOST` <!-- kit:ai-cache -->                                   |
| `AI_VALKEY_PORT`                 | ai-grpc      | `6379`                    | The AI service's own Valkey; also the host port of its dev container <!-- kit:ai-cache -->                                   |
| `AI_VALKEY_PASSWORD`             | ai-grpc      | none                      | The AI service's own Valkey; same meaning as the API's `VALKEY_PASSWORD` <!-- kit:ai-cache -->                               |
| `AI_VALKEY_PASSWORD_FILE`        | ai-grpc      | none                      | The AI service's own Valkey; same meaning as the API's `VALKEY_PASSWORD_FILE` <!-- kit:ai-cache -->                          |
| `AI_QDRANT_URL`                  | ai-grpc      | none                      | The AI service's own Qdrant; same meaning as `QDRANT_URL` <!-- kit:ai-qdrant -->                                             |
| `AI_QDRANT_API_KEY`              | ai-grpc      | none                      | The AI service's own Qdrant; same meaning as `QDRANT_API_KEY` <!-- kit:ai-qdrant -->                                         |
| `AI_QDRANT_API_KEY_FILE`         | ai-grpc      | none                      | The AI service's own Qdrant; same meaning as `QDRANT_API_KEY_FILE` <!-- kit:ai-qdrant -->                                    |
| `ANTHROPIC_API_KEY`              | api, ai-grpc | none                      | **Secret.** AI calls Anthropic with it; without it an echo placeholder answers. Server-side only <!-- kit:ai -->             |
| `AI_MODEL`                       | api, ai-grpc | `claude-sonnet-5-5`       | The default model for `/ai/generate` <!-- kit:ai -->                                                                         |
| `AI_ALLOWED_MODELS`              | api, ai-grpc | _(empty)_                 | Other models a caller may ask for, comma-separated; any other name is refused <!-- kit:ai -->                                |
| `API_VALKEY_PORT`                | compose      | `6381`                    | Host port of the API's Valkey (`pnpm infra:dev`). Read by Docker Compose, not by the apps                                    | <!-- kit:cache-host -->    |
| `API_POSTGRES_PORT`              | compose      | `5441`                    | Host port of the API's Postgres. Read by Docker Compose, not by the apps                                                     | <!-- kit:database-host --> |
| `AI_POSTGRES_PORT`               | compose      | `5442`                    | Host port of the AI service's Postgres. Read by Docker Compose, not by the apps                                              | <!-- kit:ai-service -->    |
| `MAILPIT_SMTP_PORT`              | compose      | `1025`                    | Mailpit SMTP. Read by Docker Compose, not by the apps                                                                        | <!-- kit:mail-host -->     |
| `MAILPIT_UI_PORT`                | compose      | `8025`                    | Mailpit web UI. Read by Docker Compose, not by the apps                                                                      | <!-- kit:mail-host -->     |
| `GRAFANA_PORT`                   | compose      | `3030`                    | Grafana (dev telemetry). Read by Docker Compose, not by the apps                                                             | <!-- kit:monitoring -->    |
| `OTLP_GRPC_PORT`                 | compose      | `4317`                    | OTLP gRPC receiver. Read by Docker Compose, not by the apps                                                                  | <!-- kit:monitoring -->    |
| `OTLP_HTTP_PORT`                 | compose      | `4318`                    | OTLP HTTP receiver. Read by Docker Compose, not by the apps                                                                  | <!-- kit:monitoring -->    |

### Using a `.env` file

```bash
cp .env.example .env    # gitignored; every default already works locally
```

`mise` loads the root `.env` for every command run under it, and `turbo.json` lists the variables in `globalPassThroughEnv` so Turborepo's strict mode does not strip them. `pnpm dev` therefore picks them up with no extra setup. Without mise, export the variables in your shell.

- `PORT` and `HOST` are deliberately **not** in `.env.example`: each app and service has its own default, and one shared variable would collide. Set them per process or per container.
- When you add a variable, add it to `.env.example`, to the table above, and (if it must survive Turborepo strict mode) to `globalPassThroughEnv` in `turbo.json`. `pnpm docs:check` fails if `.env.example` lists a variable this document does not mention.
- `NEXT_PUBLIC_*` and `EXPO_PUBLIC_*` are part of the `build` task's cache key (`turbo.json`), so changing them invalidates cached builds.
- Next.js and Expo also load `.env*` files from their own app folder, per their own conventions. Never commit secrets: `.env*` is gitignored, except `.env.example`.

## Team secrets with Infisical (optional)

Solo developers and small projects can ignore this and use `.env`. Once several people need the same secrets, stop sharing a `.env` over chat and use [Infisical](https://infisical.com) instead: access is per person, revocable, versioned and audited. Nothing in the code changes, because every service already reads only the process environment.

**What goes where**

| Kind                       | Examples                                                              | Lives in                    |
| -------------------------- | --------------------------------------------------------------------- | --------------------------- |
| Public / non-secret config | `CORS_ORIGINS`, addresses, timeouts, `NEXT_PUBLIC_*`, `EXPO_PUBLIC_*` | `.env.example` / `.env`     |
| Secrets                    | `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, anything you add later         | Infisical `dev` environment |

Client-side variables (`NEXT_PUBLIC_*`, and `EXPO_PUBLIC_*` or `VITE_*` in the mobile and desktop apps) are inlined into client bundles, so they are public by design and must never hold a secret. Secrets belong to the server side only (`apps/api`, and the AI service if you kept it).

**Setup (once per developer)**

```bash
mise use -g infisical            # or install the CLI as per Infisical's docs
infisical login                  # EU Cloud or self-hosted: add --domain https://your-instance, or set INFISICAL_DOMAIN
infisical init                   # run in the repo root; links the repo to your Infisical project
pnpm dev:secrets                 # same as `pnpm dev`, with the `dev` environment's secrets injected
```

`infisical init` writes a small project config file (`.infisical.yaml`; older CLIs wrote `.infisical.json`). It identifies the project and holds no secret values, so commit it. It is excluded from the Docker build context.

**Rules of thumb for a team**

- Put **dev-only** keys with low spend limits in the `dev` environment. Production keys should not be readable by any human.
- Give everyone `dev`, leads `staging`, and let only machine identities (CI, Kubernetes, your platform) read `prod`.
- Do not define a secret in both `.env` and Infisical. Which one wins is not specified here, so keep each secret in one place (the secret lines in `.env.example` are commented out for this reason).
- When someone leaves, remove their access **and rotate the dev keys** they could read.
- In CI and production, let the platform inject the environment (a machine identity plus your platform's Infisical integration, or the Kubernetes operator). Do not run the CLI inside the images: the Node images are distroless, and secrets must never be baked in at build time.
- Adding a secret: add its name to `.env.example` (commented), to the table above and to `globalPassThroughEnv` in `turbo.json`; `pnpm docs:check` enforces all three.

**Not verified in this repo:** the live `infisical login` and `infisical run` flow (it needs an Infisical account). The commands and flags above were checked against the CLI's own help output (v0.45.21), not against a real project.

## Add a feature end to end

A feature travels the same path through the shared packages: contracts, a route in the BFF, a client method, a hook, then the UI, and finally `pnpm check`.

<!-- kit:begin ai-service -->
Use the **generate** feature as the worked example. To add a new capability (say `summarize`):

1. **Proto.** Add the RPC and messages to `packages/proto/kit/ai/v1/ai.proto`. Use a unique request and response message per RPC (buf lint requires it). Run `pnpm lint:proto`, then `pnpm proto:gen`.
2. **AI service.** Implement the method in `services/ai-grpc/src/ai_grpc/server.py` (async). Add a test in `services/ai-grpc/tests/`.
3. **Contracts.** Add the matching Zod schemas to `packages/contracts/src` and export them from `index.ts`.
4. **BFF.** Add a method to `apps/api/src/ai/ai.service.ts` (gRPC call, deadline, error mapping) and a route in `ai.controller.ts` using `@Body({ schema })`. Add a controller test.
5. **Client.** Add the method to `packages/api-client/src/index.ts` and a test.
6. **Hook.** Add a hook in `packages/features/src` and export it.
7. **UI.** Use the hook from `apps/web` and `apps/mobile`. Keep rendering in the app; share only logic.
8. Run `pnpm check`.
<!-- kit:end ai-service -->

## API docs and logs <!-- kit:api-nest -->

- `http://localhost:3001/docs` is Swagger UI and `/openapi.json` is the spec. The schemas come from `packages/contracts`; the route list is in `apps/api/src/docs/openapi.ts`, and a unit test fails when a controller route is missing from it. Both are off in production unless `DOCS_ENABLED=true`. <!-- kit:api-nest -->
- `http://localhost:3001/docs` is Swagger UI and `/openapi.json` is the spec, both built by FastAPI from the routes. Both are off in production unless `DOCS_ENABLED=true`. <!-- kit:api-fastapi -->
- Every request is logged as one line (`GET /items 200 12ms id=<request id>`; health probes are skipped). Production logs are JSON.
- An unexpected error answers `500` with the shared error body and nothing from the error itself; the details are in the log.

## Testing

| Where                                      | Tool                                             | Run                                         |
| ------------------------------------------ | ------------------------------------------------ | ------------------------------------------- |
| `apps/api`                                 | Vitest (`*.spec.ts` beside code, e2e in `test/`) | `pnpm test` or `pnpm --filter api test:e2e` |
| `packages/api-client`, `packages/features` | Vitest (+ jsdom for hooks)                       | `pnpm test`                                 |
| `services/ai-grpc`                         | pytest (includes a real gRPC round trip)         | `pnpm test`                                 | <!-- kit:ai-service --> |

## Linting

- **JS/TS/JSON/CSS/Markdown/YAML:** Biome only (`pnpm lint`, `pnpm lint:fix`). Config in `biome.json`, with per-app overrides (NestJS decorators, React Native).
- **Python:** Ruff (`pnpm lint:py`). <!-- kit:ai-service -->
- **Proto:** buf (`pnpm lint:proto`). Run through `mise exec`, so buf is found without a global install. <!-- kit:ai-service -->
- **Docs:** `pnpm docs:check` (referenced scripts exist, links resolve, no orphan docs).

## Troubleshooting

- **`ModuleNotFoundError: ai_grpc.generated`** or missing stubs: run `pnpm proto:gen`. <!-- kit:ai-service -->
- **`buf: command not found`** in a plain shell: use `pnpm lint:proto`, or `mise exec -- buf …`. <!-- kit:ai-service -->
- **Mobile `tsc` cannot find CSS modules:** `expo-env.d.ts` is generated; `pnpm --filter mobile typecheck` creates it if missing. <!-- kit:mobile -->
- **Mobile cannot reach the API on a device or emulator:** `localhost` is the device itself. Set `EXPO_PUBLIC_API_URL` (see the table above).
- **pnpm reports ignored build scripts:** decide per package with `pnpm approve-builds` (or `!pkg` to deny); it records the choice in `pnpm-workspace.yaml`.
- **Known warning:** `pnpm peers check` reports a `@react-native/metro-config` version mismatch inside the Expo/React Native toolchain. It is not caused by this repo's code.
