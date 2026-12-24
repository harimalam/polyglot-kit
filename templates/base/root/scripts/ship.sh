#!/usr/bin/env bash
# Deploy your working copy to the VM, without GitHub or a registry: the images are built on the VM.
#   pnpm ship              every app
#   pnpm ship api web      only these
# Run `pnpm bootstrap` once first. The app's settings and secrets are in infra/.deploy/env (gitignored).
set -euo pipefail
cd "$(dirname "$0")/.."

state="$PWD/infra/.deploy"
[ -f "$state/target" ] || { echo "no VM yet: run pnpm bootstrap <user@host> --email <you> (docs/hackathon.md)" >&2; exit 1; }
set -a; . "$state/target"; . "$state/env"; set +a

apps=("$@")
if [ $# = 0 ]; then
  apps+=(ai) # first: the API needs it to become ready # kit:ai-service
  apps+=(api) # kit:api
  apps+=(web) # kit:web
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# Docker runs `ssh` from PATH: a wrapper names the deploy key and the VM's known host key.
real_ssh="$(command -v ssh)"
printf '#!/bin/sh\nexec "%s" -i "%s/key" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="%s/known_hosts" "$@"\n' \
  "$real_ssh" "$state" "$state" > "$work/ssh"
chmod +x "$work/ssh"
export PATH="$work:$PATH" DOCKER_HOST="$DEPLOY_HOST"

version="$(date -u +%Y%m%d%H%M%S)"
for app in "${apps[@]}"; do
  password=""
  case "$app" in
    ai) dockerfile=services/ai-grpc/Dockerfile; password="${AI_POSTGRES_PASSWORD:-}" ;; # kit:ai-service
    api) dockerfile=apps/api/Dockerfile; password="${API_POSTGRES_PASSWORD:-}" ;; # kit:api
    web) dockerfile=apps/web/Dockerfile ;; # kit:web
    *) echo "unknown app: $app" >&2; exit 1 ;;
  esac
  echo "== $app: building on the VM"
  docker build -q -f "$dockerfile" -t "kit-$app:$version" . >/dev/null
  echo "== $app: deploying (nothing for five minutes? see Troubleshooting in docs/hackathon.md)"
  if [ "$app" != web ]; then
    secrets="$(POSTGRES_PASSWORD="$password" infra/scripts/sync-secrets.sh "$app" prod)"
    eval "$secrets"
  fi
  infra/scripts/deploy.sh "$app" "kit-$app:$version" prod >/dev/null
  if ! infra/scripts/smoke.sh "$app" prod; then
    echo "== $app: smoke test failed, going back to the previous version" >&2
    infra/scripts/rollback.sh "$app" prod >/dev/null || echo "there is no previous version" >&2
    exit 1
  fi
  # Keep the last three versions; the rest would fill the disk.
  docker images "kit-$app" --format '{{.Repository}}:{{.Tag}}' | sort -r | tail -n +4 \
    | while read -r old; do docker rmi "$old" >/dev/null 2>&1 || true; done
done
echo "live: https://app.$BASE_DOMAIN  https://api.$BASE_DOMAIN"
