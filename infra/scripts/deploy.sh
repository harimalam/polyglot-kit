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
case "$image" in *@sha256:*) ;; *) echo "refusing to deploy a mutable tag; pass image@sha256:..." >&2; exit 1 ;; esac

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
  api) file=apps/api/stack.yaml;          export API_IMAGE="$image" ;; # kit:api
  web) file=apps/web/stack.yaml;          export WEB_IMAGE="$image" ;; # kit:web
  ai)  file=services/ai-grpc/stack.yaml;  export AI_IMAGE="$image" ;; # kit:ai-service
  *) echo "unknown app: $app" >&2; exit 1 ;;
esac

docker network inspect kit-platform >/dev/null 2>&1 \
  || { echo "kit-platform network missing: deploy the traefik stack first (infra/scripts/up.sh traefik)" >&2; exit 1; }

docker stack deploy --detach=false --with-registry-auth --prune -c "$file" "kit-${app}-${env}"
