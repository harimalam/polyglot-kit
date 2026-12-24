#!/usr/bin/env bash
# Deploy one app into one environment, by pinned image digest.
#   infra/scripts/deploy.sh <api|web|ai> <image@sha256:...> <dev|staging|prod>
# Environment: BASE_DOMAIN, plus API_/AI_POSTGRES_PASSWORD_SECRET from sync-secrets.sh.
# Run on a Swarm manager (CI does this on the kit-deploy runner).
#
# Environments share one Swarm without touching each other: stack kit-<app>-<env>, hostnames
# app/api[-dev|-staging].<BASE_DOMAIN> (prod has no suffix), its own databases, secrets and gRPC alias.
# dev runs one replica per app by default; override with API_REPLICAS, WEB_REPLICAS, AI_REPLICAS.
set -euo pipefail
cd "$(dirname "$0")/../.."

usage="usage: deploy.sh <api|web|ai> <image@sha256:...> <dev|staging|prod>"
app="${1:?$usage}"; image="${2:?$usage}"; env="${3:?$usage}"
registry=(--with-registry-auth)
case "$image" in
  *@sha256:*) ;;
  # Built on this one-node Swarm by scripts/ship.sh: the tag is a timestamp, never reused, and in no registry.
  kit-*:[0-9]*) registry=(--resolve-image never) ;;
  *) echo "refusing to deploy a mutable tag; pass image@sha256:..." >&2; exit 1 ;;
esac

case "$env" in
  prod)         export ENV_SUFFIX="" ;;
  dev|staging)  export ENV_SUFFIX="-$env" ;;
  *) echo "unknown environment: $env (use dev, staging or prod)" >&2; exit 1 ;;
esac
export APP_ENV="$env"
if [ "$env" = dev ]; then
  export API_REPLICAS="${API_REPLICAS:-1}" WEB_REPLICAS="${WEB_REPLICAS:-1}" AI_REPLICAS="${AI_REPLICAS:-1}"
fi

case "$app" in
  api) svc=api; file=apps/api/stack.yaml;             export API_IMAGE="$image" ;; # kit:api
  web) svc=web; file=apps/web/stack.yaml;             export WEB_IMAGE="$image" ;; # kit:web
  ai)  svc=ai-grpc; file=services/ai-grpc/stack.yaml; export AI_IMAGE="$image" ;; # kit:ai-service
  *) echo "unknown app: $app" >&2; exit 1 ;;
esac

# The bundled Keycloak, unless you named another provider. (Stack files cannot nest one variable in another.)
export KEYCLOAK_ISSUER="${KEYCLOAK_ISSUER:-https://auth.${BASE_DOMAIN:?BASE_DOMAIN is required}/realms/kit}" # kit:auth-host

docker network inspect kit-platform >/dev/null 2>&1 \
  || { echo "kit-platform network missing: deploy the traefik stack first (infra/scripts/up.sh traefik)" >&2; exit 1; }

docker stack deploy --detach=false "${registry[@]}" --prune -c "$file" "kit-${app}-${env}"

# Swarm goes back to the previous version when the new one does not start, and still reports success.
running="$(docker service inspect --format '{{.Spec.TaskTemplate.ContainerSpec.Image}}' "kit-${app}-${env}_${svc}")"
if [ "$running" != "$image" ]; then
  echo "error: the new version did not start, so Swarm kept the previous one ($running). Its log:" >&2
  docker service logs --raw --tail 40 "kit-${app}-${env}_${svc}" >&2 || true
  exit 1
fi
