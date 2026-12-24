# create-polyglot-kit

```sh
npx create-polyglot-kit my-app
```

Downloads the template, lets you choose what to keep, initializes git and installs dependencies. No clone needed. Run it with `--help` for the options. The API is NestJS or FastAPI (`--without api-nest`). GitHub Actions (CI, deploy and release workflows) are left out unless you add `--github`; every project can deploy to one server with `pnpm bootstrap` and `pnpm ship`. Feature list: https://github.com/harimalam/polyglot-kit/blob/main/templates/base/root/docs/cli.md
