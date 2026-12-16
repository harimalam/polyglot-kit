#!/usr/bin/env bash
# Install Harbor (container registry) with its official installer. Harbor ships no compose file:
# the installer generates one, so it runs beside Swarm as a plain Compose project on one node.
# Traefik reaches it through infra/traefik/dynamic/harbor.yml (http://harbor:8080 on kit-platform).
#
#   infra/harbor/install.sh            # run once, on the node that will host the registry
#
# Requires: docker, curl, tar, infra/.env (BASE_DOMAIN, HARBOR_ADMIN_PASSWORD).
set -euo pipefail
cd "$(dirname "$0")"

HARBOR_VERSION="v2.16.0"
set -a; . ../.env; set +a
: "${BASE_DOMAIN:?}" "${HARBOR_ADMIN_PASSWORD:?}"

dest="${HARBOR_DIR:-/opt/harbor}"
sudo mkdir -p "$dest" && sudo chown "$USER" "$dest"
cd "$dest"

if [ ! -d installer ]; then
  curl -fsSL -o harbor.tgz "https://github.com/goharbor/harbor/releases/download/${HARBOR_VERSION}/harbor-online-installer-${HARBOR_VERSION}.tgz"
  mkdir installer && tar -xzf harbor.tgz -C installer --strip-components=1
fi
cd installer

# TLS and routing are Traefik's job: Harbor listens on plain HTTP behind it.
cat > harbor.yml <<YML
hostname: registry.${BASE_DOMAIN}
http:
  port: 8080
external_url: https://registry.${BASE_DOMAIN}
harbor_admin_password: ${HARBOR_ADMIN_PASSWORD}
database:
  password: $(openssl rand -hex 16)
data_volume: ${dest}/data
log:
  level: info
  local:
    location: /var/log/harbor
YML
chmod 600 harbor.yml

sudo ./install.sh --with-trivy

# Attach Harbor's proxy to the shared network so Traefik can reach it as "harbor".
docker network inspect kit-platform >/dev/null 2>&1 \
  || docker network create --driver overlay --attachable kit-platform >/dev/null
docker network connect --alias harbor kit-platform nginx 2>/dev/null || true
echo "Harbor is up at https://registry.${BASE_DOMAIN} (log in as admin). Create a project named 'kit' and a robot account for CI."
