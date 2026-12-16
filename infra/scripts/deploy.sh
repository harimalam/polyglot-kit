#!/usr/bin/env bash
# Deploy one app stack by pinned image digest.
#   infra/scripts/deploy.sh <api|web|ai> <image@sha256:...>
# Environment: BASE_DOMAIN, plus API_/AI_POSTGRES_PASSWORD_SECRET from sync-secrets.sh.
# Run on a Swarm manager (CI does this on the kit-deploy runner).
set -euo pipefail
cd "$(dirname "$0")/../.."

app="${1:?usage: deploy.sh <api|web|ai> <image@sha256:...>}"
image="${2:?usage: deploy.sh <api|web|ai> <image@sha256:...>}"
case "$image" in *@sha256:*) ;; *) echo "refusing to deploy a mutable tag; pass image@sha256:..." >&2; exit 1 ;; esac

case "$app" in
  api) file=apps/api/stack.yaml;          export API_IMAGE="$image" ;;
  web) file=apps/web/stack.yaml;          export WEB_IMAGE="$image" ;;
  ai)  file=services/ai-grpc/stack.yaml;  export AI_IMAGE="$image" ;;
  *) echo "unknown app: $app" >&2; exit 1 ;;
esac

docker network inspect kit-platform >/dev/null 2>&1 \
  || { echo "kit-platform network missing: deploy the traefik stack first (infra/scripts/up.sh traefik)" >&2; exit 1; }

docker stack deploy --detach=false --with-registry-auth --prune -c "$file" "kit-${app}"
