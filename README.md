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

Add `templates/<name>/` as above. Two files writing the same path is an error. To make it a choice in
the CLI, also list its paths in `templates/base/root/tools/kit/features.ts`.

## Lockfile

`templates/base/root/pnpm-lock.yaml` covers package.json files spread over `templates/`. After changing
a dependency, run `pnpm install` in `out/` and copy `out/pnpm-lock.yaml` back.
