#!/usr/bin/env bash
# Offline validation of every compose and stack file (no Swarm needed). Uses placeholder values
# for required variables. Run via `pnpm infra:check`; requires Docker.
set -euo pipefail
cd "$(dirname "$0")/.."

export BASE_DOMAIN=example.test ACME_EMAIL=ops@example.test
export API_IMAGE=r.test/kit-api@sha256:0 WEB_IMAGE=r.test/kit-web@sha256:0 # placeholders; unused ones are harmless
export AI_IMAGE=r.test/kit-ai-grpc@sha256:0 # kit:ai-service
export API_POSTGRES_PASSWORD_SECRET=api_pw AI_POSTGRES_PASSWORD_SECRET=ai_pw
export API_ANTHROPIC_API_KEY_SECRET=k AI_ANTHROPIC_API_KEY_SECRET=k
export API_STORAGE_SECRET_ACCESS_KEY_SECRET=s AI_STORAGE_SECRET_ACCESS_KEY_SECRET=s
export API_SMTP_PASSWORD_SECRET=m API_RESEND_API_KEY_SECRET=r
export INFISICAL_DB_PASSWORD=x INFISICAL_ENCRYPTION_KEY=0123456789abcdef0123456789abcdef INFISICAL_AUTH_SECRET=x
export KEYCLOAK_DB_PASSWORD=x KEYCLOAK_ADMIN_PASSWORD=x # kit:auth-host
export GRAFANA_ADMIN_PASSWORD=x # kit:monitoring
export GITHUB_REPOSITORY=owner/repo RUNNER_ACCESS_TOKEN=x
# Required only when the database, cache, Qdrant or sign-in provider is external (the bundled service was removed).
export DB_HOST=db.example.test VALKEY_HOST=cache.example.test QDRANT_URL=http://qdrant.example.test:6333 KEYCLOAK_ISSUER=https://id.example.test/realms/kit

# Secrets must never reach the Docker build context.
grep -qxF '**/.env' .dockerignore || { echo "error: .dockerignore does not exclude .env files" >&2; exit 1; }
grep -qxF 'infra/.deploy' .dockerignore || { echo "error: .dockerignore does not exclude infra/.deploy" >&2; exit 1; }

echo "compose.dev.yaml"
# With every backing service removed there is nothing left to start.
if grep -q '^services:' compose.dev.yaml; then
  docker compose -f compose.dev.yaml config -q
fi

# App stacks are discovered, not listed: whichever features the project kept are validated.
app_stacks=()
app_stacks+=(apps/api/stack.yaml) # kit:api
app_stacks+=(apps/web/stack.yaml) # kit:web
for f in services/*/stack.yaml; do [ -f "$f" ] && app_stacks+=("$f"); done

for f in "${app_stacks[@]}" infra/*/stack.yaml; do
  echo "$f"
  # Swarm does not expand a variable nested in another one's default: it deploys the literal text.
  if docker stack config -c "$f" | grep -n '\${'; then
    echo "error: $f leaves the variable above unexpanded" >&2
    exit 1
  fi
done

# Private-CA overlays: validate merged with a throwaway CA (removed afterwards).
if command -v openssl >/dev/null 2>&1 && [ ! -d infra/tls ]; then
  trap 'rm -rf infra/tls' EXIT
  BASE_DOMAIN=example.test bash infra/scripts/make-internal-ca.sh >/dev/null 2>&1
  for s in traefik runners; do
    [ -d "infra/$s" ] || continue
    echo "infra/$s/stack.yaml + internal-tls overlay"
    docker stack config -c "infra/$s/stack.yaml" -c "infra/$s/stack.internal-tls.yaml" >/dev/null
  done
fi

# The rendered image must be exactly what was passed in (an error message inside ${VAR:?...} once
# silently replaced it, because Swarm's parser treats "-" in the message as a default separator).
for f in "${app_stacks[@]}"; do
  case "$f" in apps/api/*) want="$API_IMAGE" ;; apps/web/*) want="$WEB_IMAGE" ;; *) want="$AI_IMAGE" ;; esac
  docker stack config -c "$f" | grep -qE "^\s+image: ${want}$" \
    || { echo "error: $f does not render image $want" >&2; exit 1; }
done

# Environments must not collide on a shared Swarm: with ENV_SUFFIX set, every hostname, Traefik
# router/service name and gRPC alias changes, and the prod render must not contain the suffix.
for f in "${app_stacks[@]}"; do
  prod="$(ENV_SUFFIX= docker stack config -c "$f")"
  dev="$(ENV_SUFFIX=-dev docker stack config -c "$f")"
  echo "$prod" | grep -q -- '-dev' && { echo "error: $f prod render contains -dev" >&2; exit 1; }
  [ "$prod" != "$dev" ] || { echo "error: $f ignores ENV_SUFFIX, so environments would collide" >&2; exit 1; }
done
# kit:begin api
ENV_SUFFIX=-dev docker stack config -c apps/api/stack.yaml | grep -q 'Host(`api-dev.example.test`)' \
  || { echo "error: api stack does not use the environment hostname" >&2; exit 1; }
# kit:end api
# kit:begin ai-service
if [ -f services/ai-grpc/stack.yaml ]; then
  ENV_SUFFIX=-dev docker stack config -c services/ai-grpc/stack.yaml | grep -q 'ai-grpc-dev' \
    || { echo "error: ai stack does not use the environment alias" >&2; exit 1; }
fi
# kit:end ai-service
for s in infra/scripts/*.sh infra/lite/*.sh scripts/bootstrap.sh; do bash -n "$s"; done

# The lite tier runs Traefik without Harbor's route: the override file must be picked up.
TRAEFIK_DYNAMIC=./dynamic/none.yml docker stack config -c infra/traefik/stack.yaml | grep -q 'none.yml' \
  || { echo "error: TRAEFIK_DYNAMIC is ignored by the traefik stack" >&2; exit 1; }

# Every image must be pinned by digest.
image_files="$(find compose.dev.yaml apps infra $([ -d services ] && echo services) -maxdepth 3 \( -name 'compose.dev*.yaml' -o -name 'stack.yaml' \) -not -path '*/node_modules/*' 2>/dev/null)"
# shellcheck disable=SC2086
if grep -nE '^\s*image:' $image_files | grep -vE '@sha256:|\$\{[A-Z_]+_IMAGE'; then
  echo "error: image above is not pinned by digest" >&2
  exit 1
fi
echo "infra files valid"
