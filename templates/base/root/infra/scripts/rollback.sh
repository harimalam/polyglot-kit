#!/usr/bin/env bash
# Roll an app's main service back to its previous spec (used by CI when the smoke test fails).
#   infra/scripts/rollback.sh <api|web|ai> <dev|staging|prod>
set -euo pipefail
app="${1:?usage: rollback.sh <api|web|ai> <dev|staging|prod>}"
env="${2:?usage: rollback.sh <api|web|ai> <dev|staging|prod>}"
case "$app" in
  api) svc=api ;; # kit:api
  web) svc=web ;; # kit:web
  ai) svc=ai-grpc ;; # kit:ai-service
  *) echo "unknown app: $app" >&2; exit 1 ;;
esac
docker service rollback "kit-${app}-${env}_${svc}"
