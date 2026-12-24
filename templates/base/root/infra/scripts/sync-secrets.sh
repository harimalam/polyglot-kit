#!/usr/bin/env bash
# Copy an app's secrets from Infisical into Swarm secrets and print the export lines for
# infra/scripts/deploy.sh. Swarm secrets are immutable, so each name carries a content hash:
# a changed value becomes a new secret and the next deploy rolls the service onto it.
#
#   infra/scripts/sync-secrets.sh <api|ai> <dev|staging|prod>
#
# A value comes from the environment variable of the same name when set (CI: the Infisical GitHub
# Action exports them). Otherwise it is read with the Infisical CLI (authenticated, plus
# INFISICAL_PROJECT_ID) from /<app>/<NAME> in the matching Infisical environment.
# Optional secrets that are not set become an empty secret, which the apps treat as "not configured".
# The secret name carries the environment, so dev, staging and prod never share one.
set -euo pipefail

app="${1:?usage: sync-secrets.sh <api|ai> <dev|staging|prod>}"
env_slug="${2:?usage: sync-secrets.sh <api|ai> <dev|staging|prod>}"
case "$env_slug" in dev|staging|prod) ;; *) echo "unknown environment: $env_slug" >&2; exit 1 ;; esac
upper() { echo "$1" | tr '[:lower:]' '[:upper:]'; }

# sync <NAME> <required|optional>
sync() {
  local key="$1" value="${!1:-}" hash name
  if [ -z "$value" ] && [ -n "${INFISICAL_PROJECT_ID:-}" ]; then
    # A failed login or network error stops here: it must not deploy an empty secret over a good one.
    value="$(infisical secrets get "$key" --env "$env_slug" --path "/$app" \
      --projectId "$INFISICAL_PROJECT_ID" --plain --silent)" || exit 1
  fi
  if [ -z "$value" ]; then
    [ "$2" = optional ] || { echo "$key is empty (set it, or INFISICAL_PROJECT_ID)" >&2; exit 1; }
    value=$'\n' # Swarm secrets cannot be empty
  fi
  hash="$(printf '%s' "$value" | { sha256sum 2>/dev/null || shasum -a 256; } | cut -c1-8)"
  name="${app}_${env_slug}_$(echo "$key" | tr '[:upper:]' '[:lower:]')_${hash}"
  if ! docker secret inspect "$name" >/dev/null 2>&1; then
    printf '%s' "$value" | docker secret create "$name" - >/dev/null
    echo "created secret $name" >&2
  fi
  echo "export $(upper "$app")_${key}_SECRET=$name"
}

sync POSTGRES_PASSWORD required # kit:database
if [ "$app" = api ]; then
  : # keeps the block valid when every line below is removed
  sync ANTHROPIC_API_KEY optional # kit:api-fastapi # kit:ai
  sync STORAGE_SECRET_ACCESS_KEY optional # kit:storage
  sync SMTP_PASSWORD optional # kit:mail
  sync RESEND_API_KEY optional # kit:mail
fi
# kit:begin ai-service
if [ "$app" = ai ]; then
  sync ANTHROPIC_API_KEY optional
  sync STORAGE_SECRET_ACCESS_KEY optional # kit:ai-storage
fi
# kit:end ai-service
