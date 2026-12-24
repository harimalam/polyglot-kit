# polyglot-kit templates

The source of the projects `npx create-polyglot-kit` generates.

```
templates/<name>/          (api-common = shared by nestjs and fastapi)
  template.json          { "target": "apps/api" }
  app/                   copied into the target
  root/                  copied to the project root (workflows, docs)
  modules/<module>/      an optional part, with its own app/ and root/
templates/compose.mjs    joins templates/ into one project
cli/                     the published create-polyglot-kit package
```

`templates/base` holds what every project has, including its README and the `pnpm kit` CLI.

## Working on a template

`pnpm dev:template` assembles the whole project in `out/`. Run and test it there, then copy your edits
back into `templates/`: `out/` is deleted on the next run.

To check a change: `pnpm dev:template && cd out && mise run setup && pnpm check`.

## Adding a template

Add `templates/<name>/` as above. Two files writing the same path is an error.

`feature.json` (in a template or a module) says what can be removed: an array of `{ "id", "paths", "json",
"edits", ... }`. Folders that use the same id add to one feature. `compose.mjs` collects them into
`tools/kit/features.json`.

### A new API stack

`templates/go/` with this `template.json`, and a `feature.json` that gives `api-go` a title, a
description and an `order` after the other stacks:

```json
{ "target": "apps/api", "stack": { "slot": "api", "feature": "api-go", "label": "Go", "hint": "..." } }
```

```json
[{ "id": "api-go", "order": 235, "title": "API stack: Go", "description": "The Go API" }]
```

The CLI then offers it, and `pnpm kit` can switch to it. Its modules go in `modules/<name>/`, each with a
`feature.json` naming its files under `optionalPaths`. Still by hand: a tool it needs in
`templates/base/root/mise.toml`, its variables in `.env.example`, and a line in the CI matrix.

### FastAPI

`templates/fastapi/` is the one Python template. `app/` and `modules/` are the API; `ai-service/` is the
gRPC service the NestJS API calls. The model code is written once in `shared/ai_providers.py`, and each
`template.json` copies it in with `"include"`. A project gets one of the two: AI inside the FastAPI API, or
the AI service next to NestJS.

The AI service's optional modules are the same code: `ai-service/template.json` includes the API's
`database`, `cache`, `storage`, `pgvector` and `qdrant` files. There `env("DB_…")` and `env("VALKEY_…")` read
`AI_DB_…` and `AI_VALKEY_…`, so edit a module once and check both sides.

## Lockfile

`templates/base/root/pnpm-lock.yaml` covers package.json files spread over `templates/`. After changing
a dependency, run `pnpm install` in `out/` and copy `out/pnpm-lock.yaml` back.
