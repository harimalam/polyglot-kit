# The kit CLI

`pnpm kit` removes the parts of this template you do not need. Every app and add-on is a **feature** you can drop. Keep at least one of `web` and `api`: the CLI refuses to remove both.

```sh
pnpm kit list                       # features and whether each is still present
pnpm kit init --preset hackathon    # or: minimal | solo | enterprise (interactive without flags)
pnpm kit init --without mobile,mail # pick features yourself
pnpm kit remove cache --yes         # remove one later (a dry run without --yes)
pnpm kit add cache --yes            # bring a removed feature back (a dry run without --yes)
pnpm kit doctor                     # check the project is consistent
pnpm kit env dev,prod --apply       # choose environments (sets the ENVIRONMENTS repo variable)
```

Flags: `--yes` applies instead of previewing, `--force` allows a dirty git tree, `--no-install` skips `pnpm install`, `--commit` commits the result.

## Create a project (no clone)

```sh
npx create-polyglot-kit my-app                       # asks what to keep
npx create-polyglot-kit my-app --preset hackathon    # or --without mobile,mail
```

Without options it asks where to create the project, what you are building (a preset or Custom), and for Custom the apps (AI, mobile, desktop and its shell), the add-ons (database, cache, mail, storage, auth, monitoring, image scanning), where each service runs (bundled, or your own) and the deployment environments. It downloads the template tarball from GitHub, removes itself and its publish workflow from the result, runs `git init`, makes a first commit of the untouched template, then runs `kit init` and commits your choices separately. Options: `-y` / `--yes` (accept the defaults, the `solo` preset), `--ref` (branch, tag or commit), `--repo owner/name` (a fork), `--no-git`, `--from <path>` (a local checkout, for testing). `GITHUB_TOKEN` is used to download a private repository.

### Versions

**Already have a repository?** Clone or `git init` it, then run `npx create-polyglot-kit .` inside it. The folder may hold only what a new repository starts with: `.git`, `README.md`, `LICENSE`, `.gitignore`. The scaffolder keeps your history, branch, remote and license, adds your `.gitignore` rules after its own, and adds two commits on top. The README becomes one that describes the project; if yours had more than a few lines, it is kept below it. Anything else in the folder and it stops without writing.

You do not pick framework versions: every template release ships one set (NestJS, Next.js, Expo, TypeScript, Node, Postgres and so on) that CI proved works together, and `npx create-polyglot-kit` downloads the **latest release** by default. It prints the versions you got; `pnpm versions` prints them again later and only lists what you still have. `--ref v1.2.0` pins an older release, `--ref main` takes the unreleased tip.

How the set stays current: Renovate opens upgrade pull requests, merges minor and patch updates when CI is green, and holds majors and the Expo SDK group for review. A weekly canary (`canary-latest.yml`) tries the newest of everything and opens an issue if `pnpm check` breaks. In the template repository, pushing a tag `v1.3.0` runs `pnpm check`, then publishes a release whose notes list the versions.

Maintainers publish it from `cli/` in the template repository: bump `version` there, then push a tag `create-v<version>`. The `publish-create.yml` workflow checks the tag against the version and publishes with provenance; it needs the repository secret `NPM_TOKEN`. The template repository must be public for anonymous users to download it.

## Features

| Feature                                                             | What goes                                                                                         |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `web`                                                               | `apps/web` (Next.js), its image, stack and deploy workflow                                        |
| `api`                                                               | `apps/api` and everything in it: database, cache, mail, storage, auth, AI service                 |
| `api-nest`                                                          | The NestJS API. Remove it to use FastAPI instead (see below)                                      |
| `api-fastapi`                                                       | The FastAPI API (Python, uv). Kept in `stacks/api-fastapi` by the template; removed unless chosen |
| `ai`                                                                | The generate demo in the clients, its contracts and hooks, and on FastAPI the API's own AI module |
| `ai-service`                                                        | The separate Python gRPC service and `packages/proto` (NestJS stack only; part of `ai`)           |
| `frontend-skills`                                                   | Rules and a skill for coding agents on the web and desktop apps; removed with both of those apps  |
| `ai-database`, `ai-cache`, `ai-storage`, `ai-pgvector`, `ai-qdrant` | Optional modules of the AI service; its database and cache containers come with them              |
| `mobile`                                                            | `apps/mobile` (Expo)                                                                              |
| `desktop`                                                           | `apps/desktop`: removing it removes both shells below                                             |
| `tauri`                                                             | Tauri shell (Rust), its CI job and release workflow                                               |
| `electron`                                                          | Electron shell, its CI job and release workflow                                                   |
| `database`                                                          | Postgres module (Drizzle on NestJS, SQLAlchemy on FastAPI), migrations, dev Postgres              |
| `cache`                                                             | Valkey module and dev Valkey                                                                      |
| `mail`                                                              | SMTP / Resend module and Mailpit                                                                  |
| `storage`                                                           | S3-compatible module and RustFS                                                                   |
| `auth`                                                              | Keycloak token verification                                                                       |
| `users`                                                             | A users table filled from the Keycloak token; removed with `auth` or `database`                   |
| `auth-ui`                                                           | Sign-in in the web app and the Electron app; removed with `auth`                                  |
| `pgvector`                                                          | The vector extension in the API's Postgres; removed with `database`                               |
| `qdrant`, `qdrant-host`                                             | Qdrant client and its container; `-host` keeps the client for your own Qdrant                     |
| `monitoring`                                                        | Grafana, Loki, Tempo, Prometheus (OpenTelemetry)                                                  |
| `github`                                                            | GitHub Actions: CI, deploy and release workflows. Off unless asked for (see below)                |
| `scan`                                                              | Trivy scan of every image in CI (part of `github`)                                                |

### Choosing the API stack

The template carries two API stacks, and a project keeps one at `apps/api`. NestJS is the default. For FastAPI run `pnpm kit init --without api-nest` (or, in an existing project, `pnpm kit add api-fastapi --yes`; `pnpm kit add api-nest --yes` switches back). The two share `apps/api/stack.yaml`, the Docker image name, the ports and the contract: `/healthz`, `/readyz` and one error body.

The FastAPI stack has the same modules as NestJS: database (SQLAlchemy and Alembic), cache, mail, storage and auth, each removable and each with the bundled-or-your-own service choice. It also has health, readiness, CORS, request ids, rate limiting and the shared error body. AI is a module in the API too (`ai`): `POST /ai/generate` and `/ai/generate/stream` with the same bodies, so the web, mobile and desktop demos work unchanged. With `ANTHROPIC_API_KEY` set it calls Anthropic (`AI_MODEL`); without one a placeholder echoes the prompt. The separate gRPC AI service (`ai-service`) belongs to the NestJS stack and is not offered with FastAPI. A switch replaces everything the stack owns, so commit first and expect to port code you wrote against the other stack.

### Your own service instead of the bundled one

`database`, `cache`, `mail`, `storage` and `auth` each have a bundled service (a container in dev and the deploy stack) that you can drop while keeping the module: `database-host`, `cache-host`, `mail-host`, `storage-host`, `auth-host`. Removing it leaves the code and points `.env.example` at placeholders for your own server (RDS, Upstash, Resend, S3, an OIDC issuer). In the deploy stack the API then requires `DB_HOST` / `VALKEY_HOST` from the environment. Switch later with `pnpm kit remove database-host --yes` or `pnpm kit add database-host --yes`. Removing `database` removes its bundled service too.

Presets: `minimal` (web and api only), `hackathon` (web, api, database, AI; one environment), `solo` (everything but desktop, Keycloak and a vector database), `enterprise` (everything with pgvector rather than Qdrant, three environments).

## How it works

A removal deletes the feature's paths, edits JSON (dependencies, scripts, env passthrough) and strips tagged source. Source is tagged with markers in comments:

- `// kit:<id>` (or `# kit:<id>`, `<!-- kit:<id> -->`) at the end of a line removes that line.
- `kit:begin <id>` ... `kit:end <id>` removes the block, markers included.

Then it runs `pnpm install` and `pnpm lint:fix`, and `doctor` verifies the result. Removed features are recorded in `.kit.json`.

## GitHub Actions

New projects have none, because not every project lives on GitHub: `pnpm check` is the check and `pnpm ship` the deploy ([hackathon](hackathon.md)). To have CI, deploy and desktop release workflows, create the project with `--github`, or add them later with `pnpm kit add github --yes`.

## Adding a feature back

`pnpm kit add database --yes` restores the files, dependencies, scripts and tagged code of a removed feature, then runs `pnpm install` and `pnpm lint:fix`. Adding `tauri` or `electron` also brings back `desktop`; adding `desktop` alone brings both shells. It needs network access to GitHub, and a clean git tree (or `--force`).

## Limits

- **Adding back** (`kit add`) downloads the template release your project came from (recorded in `.kit.json` by `create-polyglot-kit`; a project cloned by hand needs `--from <path to a template checkout>`). It builds that template twice, as your project was and as it should be, and merges the difference into your files like a git three-way merge: files you did not touch are replaced, files you edited are merged, and clashes get conflict markers to resolve. `README.md`, lockfiles and `.kit.json` are not merged.
- Prose in the docs is not rewritten: lines that name a removed script or file are removed, but paragraphs that still mention the AI service or mobile app are yours to edit.
- The template's own CI creates every supported combination on each push and runs its checks. Remove `tauri` or `electron` to choose a desktop shell; removing both removes `desktop`.
- The working tree must be clean (or pass `--force`), so each removal is one reviewable diff.
- `pnpm test:kit` unit-tests the engine. `tools/kit/matrix.sh <features...>` generates a project without those features in a temp copy and runs `pnpm check` and `pnpm infra:check` on it; run it after tagging new code.

## Tagging new code

When you add code that belongs to a feature, tag it the same way and add anything else it owns (files, dependencies, env variables) to `tools/kit/features.ts`. Then run `tools/kit/matrix.sh <feature>`.
