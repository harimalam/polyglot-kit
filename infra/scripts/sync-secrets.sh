#!/usr/bin/env bash
# Copy an app's database password from Infisical into a Swarm secret and print the export line
# for infra/scripts/deploy.sh. Swarm secrets are immutable, so the name carries a content hash:
# a changed value becomes a new secret and the next deploy rolls the service onto it.
#
#   infra/scripts/sync-secrets.sh <api|ai> <dev|staging|prod>
#
# The value comes from the POSTGRES_PASSWORD environment variable when set (CI: the Infisical
# GitHub Action exports it). Otherwise it is read with the Infisical CLI (authenticated, plus
# INFISICAL_PROJECT_ID) from /<app>/POSTGRES_PASSWORD in the matching Infisical environment.
# The secret name carries the environment, so dev, staging and prod never share one.
set -euo pipefail

app="${1:?usage: sync-secrets.sh <api|ai> <dev|staging|prod>}"
env_slug="${2:?usage: sync-secrets.sh <api|ai> <dev|staging|prod>}"
case "$env_slug" in dev|staging|prod) ;; *) echo "unknown environment: $env_slug" >&2; exit 1 ;; esac
if [ -z "${POSTGRES_PASSWORD:-}" ]; then
  : "${INFISICAL_PROJECT_ID:?set INFISICAL_PROJECT_ID}"
  POSTGRES_PASSWORD="$(infisical secrets get POSTGRES_PASSWORD --env "$env_slug" --path "/$app" \
    --projectId "$INFISICAL_PROJECT_ID" --plain --silent)"
fi
value="$POSTGRES_PASSWORD"
[ -n "$value" ] || { echo "POSTGRES_PASSWORD is empty" >&2; exit 1; }

hash="$(printf '%s' "$value" | sha256sum | cut -c1-8)"
name="${app}_${env_slug}_postgres_password_${hash}"

if ! docker secret inspect "$name" >/dev/null 2>&1; then
  printf '%s' "$value" | docker secret create "$name" - >/dev/null
  echo "created secret $name" >&2
fi
echo "export $(echo "$app" | tr '[:lower:]' '[:upper:]')_POSTGRES_PASSWORD_SECRET=$name"
