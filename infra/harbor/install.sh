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
  case "$(uname -m)" in x86_64) arch=amd64 ;; aarch64|arm64) arch=arm64 ;; *) echo "unsupported architecture: $(uname -m)" >&2; exit 1 ;; esac
  curl -fsSL -o harbor.tgz "https://github.com/goharbor/harbor/releases/download/${HARBOR_VERSION}/harbor-online-installer-${HARBOR_VERSION}-${arch}.tgz"
  mkdir installer && tar -xzf harbor.tgz -C installer --strip-components=1
fi
cd installer

# Start from the installer's own template (it lists every required key) and patch only what we need.
# TLS and routing are Traefik's job: Harbor listens on plain HTTP behind it.
db_password="$(openssl rand -hex 16)"
awk '/^https:/ {skip=1; print "#" $0; next} skip && /^[ ]+/ {print "#" $0; next} {skip=0; print}' harbor.yml.tmpl \
  | sed \
    -e "s|^hostname: .*|hostname: registry.${BASE_DOMAIN}|" \
    -e '/^http:/,/^[a-z]/ s|^  port: 80$|  port: 8080|' \
    -e "s|^# external_url: .*|external_url: https://registry.${BASE_DOMAIN}|" \
    -e "s|^harbor_admin_password: .*|harbor_admin_password: ${HARBOR_ADMIN_PASSWORD}|" \
    -e "/^database:/,/^[a-z]/ s|^  password: .*|  password: ${db_password}|" \
    -e "s|^data_volume: .*|data_volume: ${dest}/data|" \
  > harbor.yml
chmod 600 harbor.yml

# Trivy scanning in Harbor is optional (about 500 MB RAM); CI already scans with Trivy before the push.
sudo ./install.sh ${HARBOR_WITH_TRIVY:+--with-trivy}

# Attach Harbor's proxy to the shared network so Traefik can reach it as "harbor".
docker network inspect kit-platform >/dev/null 2>&1 \
  || docker network create --driver overlay --attachable kit-platform >/dev/null
docker network connect --alias harbor kit-platform nginx 2>/dev/null || true
echo "Harbor is up at https://registry.${BASE_DOMAIN} (log in as admin). Create a project named 'kit' and a robot account for CI."
