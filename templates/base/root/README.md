# polyglot-kit

A monorepo template for AI products: a **Next.js** web app, an **Expo** mobile app, a **NestJS** backend-for-frontend and a **Python (FastAPI + gRPC)** AI service, wired together end to end with shared, typed contracts.

One working feature ships as a reference: **generate** (one-shot and streaming). It runs web/mobile → NestJS → gRPC → Python, so you can copy the pattern for your own features.

## What's inside

| Path                  | What                                                                | Runs on                                                      |
| --------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------ |
| `apps/web`            | Next.js (App Router)                                                | http://localhost:3000 (demo at `/demo`)                      | <!-- kit:web -->         |
| `apps/mobile`         | Expo + Expo Router (iOS, Android, web)                              | Expo dev server (demo in the **AI** tab) <!-- kit:mobile --> |
| `apps/desktop`        | Vite + React in a Tauri 2 or Electron shell (macOS, Windows, Linux) | Desktop window (commands below) <!-- kit:desktop -->         |
| `apps/api`            | NestJS 12 BFF on the Node adapter                                   | http://localhost:3001                                        | <!-- kit:api-nest -->    |
| `apps/api`            | FastAPI backend-for-frontend (Python, uv)                           | http://localhost:3001                                        | <!-- kit:api-fastapi --> |
| `services/ai-grpc`    | FastAPI + gRPC AI service (placeholder echo model)                  | HTTP `:8000`, gRPC `:50051`                                  |
| `packages/contracts`  | Zod schemas shared by clients and the BFF                           | —                                                            |
| `packages/proto`      | `.proto` files, the source of truth for gRPC                        | —                                                            |
| `packages/api-client` | Typed BFF client (unary + streaming)                                | —                                                            |
| `packages/features`   | Platform-agnostic React hooks                                       | —                                                            |
| `packages/tokens`     | Design tokens (colors, spacing, …)                                  | —                                                            |

Tooling: pnpm workspaces + Turborepo, Biome (JS/TS), Ruff + pytest (Python), buf (proto), uv, mise.

## Quickstart

Prerequisite: [mise](https://mise.jdx.dev) (installs Node, pnpm, Python, uv and buf at the pinned versions). Docker is only needed for the container images.

```bash
mise install          # toolchain
mise run setup        # install JS + Python deps, generate gRPC stubs
cp .env.example .env  # optional: every default already works locally
pnpm dev              # web + api + ai-grpc
```

Then open http://localhost:3000/demo and press **Generate** or **Stream**. <!-- kit:ai -->
For mobile, run `pnpm dev:mobile` in a second terminal. <!-- kit:mobile -->

## Start your own project with the CLI

No clone needed. Like `create-next-app`, one command downloads the template, asks what you want to keep, sets up git and installs everything. NestJS and Next.js always stay; the AI service, mobile, desktop and the data modules are your choice.

```bash
npx create-polyglot-kit my-app            # asks what to keep
npx create-polyglot-kit my-app --preset hackathon
npx create-polyglot-kit my-app --without mobile,mail,auth
pnpm dlx create-polyglot-kit my-app       # same thing with pnpm
```

With no options it asks three things with arrow-key menus: where to create the project, what you are building (Hackathon / MVP, Product, Enterprise, Minimal or Custom), and, for Custom, which apps you need (AI service, mobile, desktop and its shell), which add-ons (database, cache, mail, storage, auth, monitoring, image scanning) and which deployment environments. Add `-y` to accept the defaults. Requires Node 22+, git and [pnpm](https://pnpm.io) (or [mise](https://mise.jdx.dev), which installs the pinned toolchain). Then:

```bash
cd my-app
mise install        # pinned Node, pnpm, Python, uv, buf (once)
pnpm check          # everything passes
pnpm dev            # web :3000, api :3001
```

Versions are not a choice: you get the latest tested release and the scaffolder prints what you are on (`pnpm versions` later). Other options: `--yes`, `--ref <tag|branch>` picks a template version, `--no-git` skips `git init`, `--repo owner/name` uses a fork, and `GITHUB_TOKEN` lets it download a private repository. You get two commits: the untouched template, then your feature choices, so `git show HEAD` is exactly what was removed.

| Preset       | Keeps                                  | Environments       |
| ------------ | -------------------------------------- | ------------------ |
| `minimal`    | NestJS + Next.js only                  | dev, prod          |
| `hackathon`  | web, api, database, AI service         | dev                |
| `solo`       | everything except desktop and Keycloak | dev, prod          |
| `enterprise` | everything                             | dev, staging, prod |

The questions map to these features (all optional): `ai`, `mobile`, `desktop`, `database`, `cache`, `mail`, `storage`, `auth`, `monitoring`, `scan`. For the desktop app, keep one shell: `pnpm kit remove tauri --yes` keeps Electron, `pnpm kit remove electron --yes` keeps Tauri.

Change your mind later inside the project: `pnpm kit list`, `pnpm kit remove cache --yes` removes one more feature, `pnpm kit env dev,prod --apply` changes the environments, `--commit` commits the result. Removal is one-way (to get a feature back, restore it from git history). The CLI does not rewrite prose in `docs/`, so skim them for mentions of what you removed. Full reference: [docs/cli.md](docs/cli.md). To ship it: [docs/hackathon.md](docs/hackathon.md).

## Commands

| Command                       | What it does                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| `pnpm dev`                    | Web, API, AI service and the contracts watcher (not mobile)                           |
| `pnpm dev:tauri`              | Tauri desktop window with hot reload <!-- kit:tauri -->                               |
| `pnpm dev:electron`           | Electron desktop window with hot reload <!-- kit:electron -->                         |
| `pnpm dev:mobile`             | Expo dev server <!-- kit:mobile -->                                                   |
| `pnpm check`                  | Everything CI should run: lint, docs check, typecheck, tests, Python lint, proto lint |
| `pnpm lint` / `pnpm lint:fix` | Biome across all JS/TS/JSON/CSS                                                       |
| `pnpm format`                 | Biome formatter                                                                       |
| `pnpm typecheck`              | `tsc` in every package                                                                |
| `pnpm test`                   | Vitest (API, shared packages) and pytest (AI service)                                 |
| `pnpm build`                  | Build everything                                                                      |
| `pnpm proto:gen`              | Regenerate Python gRPC stubs from `packages/proto` <!-- kit:ai-service -->            |
| `pnpm docs:check`             | Verify docs reference real scripts and valid links                                    |
| `pnpm docker:build`           | Build the three container images                                                      |
| `pnpm infra:dev`              | Start local Valkey, Postgres+pgvector, Mailpit and Grafana (`infra:dev:down` stops)   |
| `pnpm infra:check`            | Validate every compose/stack file offline (needs Docker)                              |

`pnpm check` is the definition of done for any change.

## Documentation

- [Architecture](docs/architecture.md): how the pieces fit, what is shared and what isn't, and why.
- [Development](docs/development.md): environment variables, ports, adding a feature end to end, troubleshooting.
- [Deployment](docs/deployment.md): Docker images, runtime configuration, scaling and security notes.
- [API modules](docs/api-modules.md): config, database, cache, mail, storage and auth: how each works, how to turn it on and how to remove it.
- [Hackathon quick start](docs/hackathon.md): from a bare VM to a deployed app in about 15 minutes (the lite tier).
- [The kit CLI](docs/cli.md): choose what to keep (`pnpm kit init`), remove a feature later, and how features are tagged in the source.
- [Desktop app](docs/desktop.md): Tauri or Electron shell for macOS, Windows and Linux: which to pick, how to develop, release and sign. <!-- kit:desktop -->
- [Security](docs/security.md): threat model, what is and is not covered, secret rotation and what to do after a leak.
- [Infrastructure](docs/infrastructure.md): local dependencies, self-hosted Swarm platform (Traefik, Infisical, Keycloak, Harbor, observability), per-app scaling and the CI/CD pipeline.
- [AGENTS.md](AGENTS.md): rules for AI coding agents working in this repo.

## Not included yet

Authentication, application code that uses the database/cache, and OpenTelemetry instrumentation of the apps (the infrastructure for all three is provisioned). The repo is structured so each can be added without reshaping it.

## License

[MIT](LICENSE). Replace the copyright holder in `LICENSE` with your own when you start a project from this template.
