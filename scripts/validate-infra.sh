#!/usr/bin/env bash
# Offline validation of every compose and stack file (no Swarm needed). Uses placeholder values
# for required variables. Run via `pnpm infra:check`; requires Docker.
set -euo pipefail
cd "$(dirname "$0")/.."

export BASE_DOMAIN=example.test ACME_EMAIL=ops@example.test
export API_IMAGE=r.test/kit-api@sha256:0 WEB_IMAGE=r.test/kit-web@sha256:0 AI_IMAGE=r.test/kit-ai-grpc@sha256:0
export API_POSTGRES_PASSWORD_SECRET=api_pw AI_POSTGRES_PASSWORD_SECRET=ai_pw
export INFISICAL_DB_PASSWORD=x INFISICAL_ENCRYPTION_KEY=0123456789abcdef0123456789abcdef INFISICAL_AUTH_SECRET=x
export KEYCLOAK_DB_PASSWORD=x KEYCLOAK_ADMIN_PASSWORD=x GRAFANA_ADMIN_PASSWORD=x
export GITHUB_REPOSITORY=owner/repo RUNNER_ACCESS_TOKEN=x

echo "compose.dev.yaml"
docker compose -f compose.dev.yaml config -q

for f in apps/api/stack.yaml apps/web/stack.yaml services/ai-grpc/stack.yaml infra/*/stack.yaml; do
  echo "$f"
  docker stack config -c "$f" >/dev/null
done

# Private-CA overlays: validate merged with a throwaway CA (removed afterwards).
if command -v openssl >/dev/null 2>&1 && [ ! -d infra/tls ]; then
  trap 'rm -rf infra/tls' EXIT
  BASE_DOMAIN=example.test bash infra/scripts/make-internal-ca.sh >/dev/null 2>&1
  for s in traefik runners; do
    echo "infra/$s/stack.yaml + internal-tls overlay"
    docker stack config -c "infra/$s/stack.yaml" -c "infra/$s/stack.internal-tls.yaml" >/dev/null
  done
fi

# The rendered image must be exactly what was passed in (an error message inside ${VAR:?...} once
# silently replaced it, because Swarm's parser treats "-" in the message as a default separator).
for pair in "apps/api/stack.yaml:$API_IMAGE" "apps/web/stack.yaml:$WEB_IMAGE" "services/ai-grpc/stack.yaml:$AI_IMAGE"; do
  f="${pair%%:*}"; want="${pair#*:}"
  docker stack config -c "$f" | grep -qE "^\s+image: ${want}$" \
    || { echo "error: $f does not render image $want" >&2; exit 1; }
done

# Every image must be pinned by digest.
if grep -nE '^\s*image:' compose.dev.yaml apps/*/compose.dev.yaml apps/*/stack.yaml \
     services/*/compose.dev.yaml services/*/stack.yaml infra/*/stack.yaml | grep -vE '@sha256:|\$\{[A-Z_]+_IMAGE'; then
  echo "error: image above is not pinned by digest" >&2
  exit 1
fi
echo "infra files valid"
