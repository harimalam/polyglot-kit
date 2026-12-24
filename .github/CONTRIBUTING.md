# Contributing

Thanks for helping. The template is meant to stay small, tested and boring.

## Set up

```sh
pnpm dev:template                 # assembles the whole project in out/
cd out && mise install && mise run setup
pnpm check                        # lint, docs, tests, typecheck: must pass before a pull request
```

Copy your edits back into `templates/`: `out/` is rebuilt every time. See the [README](../README.md) for the layout.

`templates/base/root/AGENTS.md` lists the conventions (they apply to people as much as to coding agents). Docs are part of the change: update `templates/base/root/docs/` in the same pull request.

## Changing the kit CLI or a feature

Features are tagged in source with `kit:` markers and removed by `pnpm kit` (see `templates/base/root/docs/cli.md`). A change that touches a tagged file must keep every generated combination healthy:

```sh
cd out && tools/kit/matrix.sh mobile   # generates a project without that feature and runs its checks
```

CI creates every supported combination on every pull request.

## Pull requests

- Keep each one focused, with a short description of the why.
- New behaviour comes with a test; new environment variables go in `.env.example`, `docs/development.md` and `turbo.json`.
- Be kind. Harassment and personal attacks are not tolerated; maintainers may remove comments and block accounts.
