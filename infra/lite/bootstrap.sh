#!/usr/bin/env bash
# Runs ON the VM, as root, via `pnpm bootstrap` (scripts/bootstrap.sh). Idempotent.
#   - installs Docker if it is missing and makes the VM a one-node Swarm labelled ingress=true and data=true
#   - creates the shared overlay network the edge proxy and apps join
#   - creates the user CI deploys as, whose key can do exactly one thing: talk to Docker
# Environment: DEPLOY_PUBKEY (required). Set SKIP_DOCKER_INSTALL=1 to refuse installing Docker.
set -euo pipefail

: "${DEPLOY_PUBKEY:?DEPLOY_PUBKEY is required}"
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }

if ! command -v docker >/dev/null 2>&1; then
  [ "${SKIP_DOCKER_INSTALL:-}" != 1 ] || { echo "docker is not installed" >&2; exit 1; }
  echo "installing Docker (get.docker.com)..." >&2
  curl -fsSL https://get.docker.com | sh >&2
fi
systemctl enable --now docker >/dev/null 2>&1 || true

if [ "$(docker info --format '{{.Swarm.LocalNodeState}}')" != active ]; then
  addr="$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n1)"
  docker swarm init --advertise-addr "$addr" >&2
fi
# One node plays every role: it takes public traffic (ingress) and holds the databases (data).
docker node update --label-add ingress=true --label-add data=true "$(docker info --format '{{.Swarm.NodeID}}')" >/dev/null
docker network inspect kit-platform >/dev/null 2>&1 \
  || docker network create --driver overlay --attachable kit-platform >/dev/null

# Deploy user: its only permitted SSH command is the Docker API bridge (what `docker -H ssh://` runs),
# so a leaked CI key cannot open a shell. It still controls Docker, which is root-equivalent on this VM.
id kit-deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash kit-deploy
usermod -aG docker kit-deploy
install -d -m 700 -o kit-deploy -g kit-deploy /home/kit-deploy/.ssh
printf 'restrict,command="docker system dial-stdio" %s\n' "$DEPLOY_PUBKEY" > /home/kit-deploy/.ssh/authorized_keys
chown kit-deploy:kit-deploy /home/kit-deploy/.ssh/authorized_keys
chmod 600 /home/kit-deploy/.ssh/authorized_keys

# Public IP, used for a zero-DNS default domain (<ip>.sslip.io).
curl -fsS --max-time 10 https://api.ipify.org || ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n1
