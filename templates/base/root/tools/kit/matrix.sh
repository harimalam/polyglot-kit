#!/usr/bin/env bash
# Prove a feature combination works: copy this repo, remove the given features with the CLI,
# then run that project's own checks.  Usage: tools/kit/matrix.sh [feature ...]  (none = everything kept)
set -euo pipefail
src="$(cd "$(dirname "$0")/../.." && pwd)"
dst="$(mktemp -d)"
trap 'echo "generated project kept at $dst"' ERR
rsync -a --exclude node_modules --exclude .git --exclude .next --exclude .turbo --exclude dist \
  --exclude .venv --exclude .expo --exclude target "$src/" "$dst/"
cd "$dst"
git init -q && git add -A && git -c user.email=ci@example.test -c user.name=ci commit -qm base
if [ "$#" -gt 0 ]; then node tools/kit/cli.ts init --without "$(IFS=,; echo "$*")" --yes; else pnpm install --frozen-lockfile; fi
node tools/kit/cli.ts doctor
# Removing a feature must never take the secret exclusions out of the Docker build context.
grep -qxF '**/.env' .dockerignore || { echo ".dockerignore no longer excludes .env files" >&2; exit 1; }
pnpm check
pnpm infra:check
rm -rf "$dst"
echo "OK: project without [$*] passes every check"
