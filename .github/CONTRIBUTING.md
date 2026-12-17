# Contributing

Thanks for helping. The template is meant to stay small, tested and boring.

## Set up

```sh
mise install && pnpm install
pnpm check          # lint, docs, tests, typecheck, Python and proto lint: must pass before a pull request
```

`AGENTS.md` lists the conventions (they apply to people as much as to coding agents). Docs are part of the change: update `docs/` in the same pull request.

## Changing the kit CLI or a feature

Features are tagged in source with `kit:` markers and removed by `pnpm kit` (see `docs/cli.md`). A change that touches a tagged file must keep every generated combination healthy:

```sh
tools/kit/matrix.sh mobile        # generates a project without that feature and runs its checks
```

CI runs seven combinations on every pull request.

## Pull requests

- Keep each one focused, with a short description of the why.
- New behaviour comes with a test; new environment variables go in `.env.example`, `docs/development.md` and `turbo.json`.
- Be kind. Harassment and personal attacks are not tolerated; maintainers may remove comments and block accounts.
