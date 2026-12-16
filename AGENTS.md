# AGENTS.md

Instructions for AI coding agents. Humans: start at [README.md](README.md).

## Definition of done

Run `pnpm check` and make it pass before finishing any change. It runs Biome, the docs check, `tsc`, all tests, Ruff and buf.

## Layout and boundaries

- `apps/web` (Next.js), `apps/mobile` (Expo), `apps/api` (NestJS BFF), `services/ai-grpc` (Python), `packages/*` (shared). See [docs/architecture.md](docs/architecture.md).
- **Share logic, not UI.** `packages/api-client`, `packages/features` and `packages/tokens` must not import `react-dom`, `react-native`, `next/*` or `expo*`. Biome enforces this.
- Shared packages export TypeScript **source** (no build step) and use **erasable syntax only**: no `enum`, no parameter properties, no namespaces. Imports inside them are extensionless.
- `packages/contracts` is the exception: it is **built** (`dist/`), because the Node API consumes it. Imports in it end in `.js`.
- Clients talk **only** to the BFF (`apps/api`). Never call `services/ai-grpc` from web or mobile.
- Service-to-service contracts live in `packages/proto`. Generated Python stubs (`services/ai-grpc/src/ai_grpc/generated/`) are gitignored; never edit or commit them. Run `pnpm proto:gen`.
- The same shape is declared in `packages/proto` (gRPC) and `packages/contracts` (HTTP). Change both together.

## Health checks

Every deployable service exposes `GET /healthz` (liveness, no downstream calls) and, where it has dependencies, `GET /readyz` (readiness). Every Dockerfile `HEALTHCHECK` must probe `/healthz`, never an application route. When you add a service, add both endpoints and the `HEALTHCHECK`. Details in [docs/deployment.md](docs/deployment.md#health-checks).

## Conventions

- **API (`apps/api`)**: ESM; relative imports end in `.js`; validate bodies with the shared Zod schemas via `@Body({ schema })`; tests are Vitest (`vi.fn()`, not `jest.fn()`); the HTTP adapter is `NodeAdapter`, do not switch to Express or Fastify. Framework guidance is in `apps/api/AGENTS.md` and the skills under `apps/api/.claude/skills`.
- **Web**: Next.js has breaking changes versus your training data. Read `apps/web/AGENTS.md` and the docs in `node_modules/next/dist/docs/` first.
- **Mobile**: Expo changes every SDK. Read `apps/mobile/AGENTS.md`, and install packages with `pnpm --filter mobile exec expo install <pkg>` so versions match the SDK.
- **Python**: managed with `uv` (`uv add`, `uv sync`), never `pip`. Lint and format with Ruff.
- **JS/TS (and Markdown/YAML) lint and format**: Biome only. Do not add ESLint or Prettier.
- **TypeScript version** is pinned once in the pnpm `catalog` (`pnpm-workspace.yaml`); use `"typescript": "catalog:"`.
- Docker builds use `pnpm deploy --legacy`. Do not enable `inject-workspace-packages`; see [docs/deployment.md](docs/deployment.md).

## Docs are part of the change

If you change a script, port, environment variable, package or the request flow, update the matching file in `docs/` (or the README) in the same change. `pnpm docs:check` fails on references to scripts that do not exist, broken links and orphaned docs. Do not add new `.md` files outside `docs/`, `README.md` and `AGENTS.md`.

## Files you must not hand-edit

`pnpm-lock.yaml`, `services/ai-grpc/uv.lock`, the generated stubs above, and the framework-managed `AGENTS.md` files inside `apps/*` (Next rewrites its own).
