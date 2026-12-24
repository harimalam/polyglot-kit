#!/usr/bin/env bash
# Deploy one platform stack:  infra/scripts/up.sh <traefik|infisical|keycloak|observability|runners>
# Reads infra/.env. Run on a Swarm manager.
set -euo pipefail
cd "$(dirname "$0")/../.."

stack="${1:?usage: up.sh <traefik|infisical|keycloak|observability|runners>}"
file="infra/${stack}/stack.yaml"
[ -f "$file" ] || { echo "no such stack: $stack" >&2; exit 1; }
[ -f infra/.env ] || { echo "infra/.env is missing (cp infra/.env.example infra/.env)" >&2; exit 1; }

set -a; . infra/.env; set +a

# The shared overlay network every routed service joins. Idempotent.
docker network inspect kit-platform >/dev/null 2>&1 \
  || docker network create --driver overlay --attachable kit-platform >/dev/null

files=(-c "$file")
# Private-CA mode: stacks may ship a stack.internal-tls.yaml overlay (see make-internal-ca.sh).
if [ -f infra/tls/ca.pem ] && [ -f "infra/${stack}/stack.internal-tls.yaml" ]; then
  files+=(-c "infra/${stack}/stack.internal-tls.yaml")
fi

docker stack deploy --detach=false --with-registry-auth --prune "${files[@]}" "kit-${stack}"
