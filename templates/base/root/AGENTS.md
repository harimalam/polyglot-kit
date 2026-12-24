# AGENTS.md

Instructions for AI coding agents. Humans: start at [README.md](README.md).

## Definition of done

Run `pnpm check` and make it pass before finishing any change. It runs Biome, the docs check, `tsc`, all tests, and the linters of any Python or protobuf code.

## Layout and boundaries

- `packages/*` (shared). See [docs/architecture.md](docs/architecture.md).
- `apps/web` (Next.js). <!-- kit:web -->
- `apps/api` (NestJS BFF). <!-- kit:api-nest -->
- `apps/api` (FastAPI BFF). <!-- kit:api-fastapi -->
- `apps/mobile` (Expo). <!-- kit:mobile -->
- `apps/desktop` (Vite + React in a Tauri or Electron shell). <!-- kit:desktop -->
- `services/ai-grpc` (Python). <!-- kit:ai-service -->
- **Share logic, not UI.** `packages/api-client`, `packages/features` and `packages/tokens` must not import `react-dom`, `react-native`, `next/*` or `expo*`. Biome enforces this.
- Shared packages export TypeScript **source** (no build step) and use **erasable syntax only**: no `enum`, no parameter properties, no namespaces. Imports inside them are extensionless.
- `packages/contracts` is the exception: it is **built** (`dist/`), because Node imports it. Imports in it end in `.js`.
- Clients talk **only** to the BFF (`apps/api`). Never call a backing service (such as the AI service) directly from a client. <!-- kit:api -->
- Service-to-service contracts live in `packages/proto`. Generated Python stubs (`services/ai-grpc/src/ai_grpc/generated/`) are gitignored; never edit or commit them. Run `pnpm proto:gen`. <!-- kit:ai-service -->
- The same shape is declared in `packages/proto` (gRPC) and `packages/contracts` (HTTP). Change both together. <!-- kit:ai-service -->

<!-- kit:begin frontend-skills -->
## Frontend

Before changing the web or desktop app or `packages/features`, read `.claude/rules/frontend.md`. To add a feature, follow `.agents/skills/add-frontend-feature/SKILL.md`.
<!-- kit:end frontend-skills -->

## Health checks

Every deployable service exposes `GET /healthz` (liveness, no downstream calls) and, where it has dependencies, `GET /readyz` (readiness). Every Dockerfile `HEALTHCHECK` must probe `/healthz`, never an application route. When you add a service, add both endpoints and the `HEALTHCHECK`. Details in [docs/deployment.md](docs/deployment.md#health-checks).

## Conventions

- **API (`apps/api`, FastAPI)**: see `apps/api/AGENTS.md`. Same contract as the NestJS stack: `/healthz`, `/readyz`, one error body. <!-- kit:api-fastapi -->
- **API (`apps/api`)**: ESM; relative imports end in `.js`; validate bodies with the shared Zod schemas via `@Body({ schema })`; tests are Vitest (`vi.fn()`, not `jest.fn()`); the HTTP adapter is `NodeAdapter`, do not switch to Express or Fastify. Framework guidance is in `apps/api/AGENTS.md` and the skills under `apps/api/.claude/skills`. <!-- kit:api-nest -->
- **Web**: Next.js has breaking changes versus your training data. Read `apps/web/AGENTS.md` and the docs in `node_modules/next/dist/docs/` first. <!-- kit:web -->
- **Mobile**: Expo changes every SDK. Read `apps/mobile/AGENTS.md`, and install packages with `pnpm --filter mobile exec expo install <pkg>` so versions match the SDK. <!-- kit:mobile -->
- **Python**: managed with `uv` (`uv add`, `uv sync`), never `pip`. Lint and format with Ruff. <!-- kit:ai-service -->
- **JS/TS (and Markdown/YAML) lint and format**: Biome only. Do not add ESLint or Prettier.
- **TypeScript version** is pinned once: packages use `"typescript": "catalog:"` (the 6.x JS API for tools); `tsc` is TypeScript 7 from the root `package.json`.
- Docker builds use `pnpm deploy --legacy`. Do not enable `inject-workspace-packages`; see [docs/deployment.md](docs/deployment.md).

## Secrets

- A secret (API key, token, password) is read **only server-side** (`apps/api`, or the AI service if you kept it). Never in `NEXT_PUBLIC_*`, `EXPO_PUBLIC_*` or `VITE_*` variables, never in client app code: those values ship to users.
- Never commit `.env`, and never put secrets in a Dockerfile `ARG`/`ENV` or in the build context.
- A new env variable goes in `.env.example`, in the table in `docs/development.md`, and in `globalPassThroughEnv` in `turbo.json` (Turborepo strips unlisted variables). `pnpm docs:check` enforces this.
- Teams may supply secrets through Infisical (`pnpm dev:secrets`); the code only ever reads the process environment, so nothing else changes.

## Infrastructure

- Compose and Swarm files live beside what they run (`apps/*/stack.yaml`, `compose.dev.yaml`) or in `infra/`. Details in [docs/infrastructure.md](docs/infrastructure.md).
- Every image is pinned by digest (`image:tag@sha256:...`); `pnpm infra:check` fails otherwise. Data stores belong to one app and are never shared between apps.
- Apps are released independently by tag (`api-v1.2.3`, `web-v...`, `ai-v...`) and deployed by image digest. Never deploy a mutable tag. <!-- kit:github -->
- Secrets reach containers as Swarm secrets, never as `environment:` values. `infra/.env` holds only platform bootstrap secrets and is never committed.

## Docs are part of the change

If you change a script, port, environment variable, package or the request flow, update the matching file in `docs/` (or the README) in the same change. `pnpm docs:check` fails on references to scripts that do not exist, broken links and orphaned docs. Do not add new `.md` files outside `docs/`, `README.md`, `AGENTS.md` and the GitHub community files in `.github/`.

## Files you must not hand-edit

`pnpm-lock.yaml`, any `uv.lock`, generated stubs, and the framework-managed `AGENTS.md` files inside `apps/*` (Next rewrites its own).
