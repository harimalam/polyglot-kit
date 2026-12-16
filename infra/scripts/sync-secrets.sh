#!/usr/bin/env bash
# Copy an app's database password from Infisical into a Swarm secret and print the export line
# for infra/scripts/deploy.sh. Swarm secrets are immutable, so the name carries a content hash:
# a changed value becomes a new secret and the next deploy rolls the service onto it.
#
#   infra/scripts/sync-secrets.sh <api|ai> [staging|prod]
#
# The value comes from the POSTGRES_PASSWORD environment variable when set (CI: the Infisical
# GitHub Action exports it). Otherwise, with the second argument, it is read with the Infisical
# CLI (authenticated, plus INFISICAL_PROJECT_ID) from /<app>/POSTGRES_PASSWORD.
set -euo pipefail

app="${1:?usage: sync-secrets.sh <api|ai> [staging|prod]}"
if [ -z "${POSTGRES_PASSWORD:-}" ]; then
  env_slug="${2:?set POSTGRES_PASSWORD, or pass an environment to read it from Infisical}"
  : "${INFISICAL_PROJECT_ID:?set INFISICAL_PROJECT_ID}"
  POSTGRES_PASSWORD="$(infisical secrets get POSTGRES_PASSWORD --env "$env_slug" --path "/$app" \
    --projectId "$INFISICAL_PROJECT_ID" --plain --silent)"
fi
value="$POSTGRES_PASSWORD"
[ -n "$value" ] || { echo "POSTGRES_PASSWORD is empty" >&2; exit 1; }

hash="$(printf '%s' "$value" | sha256sum | cut -c1-8)"
name="${app}_postgres_password_${hash}"

if ! docker secret inspect "$name" >/dev/null 2>&1; then
  printf '%s' "$value" | docker secret create "$name" - >/dev/null
  echo "created secret $name" >&2
fi
echo "export $(echo "$app" | tr '[:lower:]' '[:upper:]')_POSTGRES_PASSWORD_SECRET=$name"
