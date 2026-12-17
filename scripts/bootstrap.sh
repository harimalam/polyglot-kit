#!/usr/bin/env bash
# One command from a bare VM to a deployed app (the lite tier; see docs/hackathon.md).
#   pnpm bootstrap <user@host> --email <you@example.com> [--domain example.com] [--ssh-key ~/.ssh/id_ed25519] [--port 22]
# Needs: ssh access with sudo to the VM, an authenticated `gh` for this repository, and docker + openssl locally.
# Nothing here is stored outside the VM and the repository's GitHub secrets. Your email is used only as the
# Let's Encrypt contact; it is read from the flag, never from git config.
set -euo pipefail
cd "$(dirname "$0")/.."

usage="usage: pnpm bootstrap <user@host> --email <acme-contact> [--domain <base-domain>] [--ssh-key <path>] [--port <ssh-port>]"
target="${1:?$usage}"; shift
email=""; domain=""; sshkey=""; port=22
while [ $# -gt 0 ]; do
  case "$1" in
    --email) email="${2:?$usage}"; shift 2 ;;
    --domain) domain="${2:?$usage}"; shift 2 ;;
    --ssh-key) sshkey="${2:?$usage}"; shift 2 ;;
    --port) port="${2:?$usage}"; shift 2 ;;
    *) echo "$usage" >&2; exit 1 ;;
  esac
done
[ -n "$email" ] || { echo "--email is required (Let's Encrypt expiry notices go there)" >&2; echo "$usage" >&2; exit 1; }
for tool in ssh ssh-keygen docker gh openssl; do
  command -v "$tool" >/dev/null 2>&1 || { echo "missing tool: $tool" >&2; exit 1; }
done
gh auth status >/dev/null 2>&1 || { echo "run 'gh auth login' first" >&2; exit 1; }
host="${target#*@}"
case "$port" in ''|*[!0-9]*) echo "--port must be a number" >&2; exit 1 ;; esac
# ssh and Docker name a non-default port differently (-p, host:port) and known_hosts as [host]:port.
if [ "$port" = 22 ]; then hostport="$host"; known_name="$host"; else hostport="$host:$port"; known_name="[$host]:$port"; fi

work="$(mktemp -d)"
cleanup() { rm -rf "$work"; }
trap cleanup EXIT

echo "1/5  preparing the VM (Docker, Swarm, deploy user) ..."
ssh-keygen -q -t ed25519 -N "" -C "kit-ci-deploy" -f "$work/deploy_key"
ssh_opts=(-o StrictHostKeyChecking=accept-new -p "$port")
[ -z "$sshkey" ] || ssh_opts+=(-i "$sshkey")
pubkey="$(cat "$work/deploy_key.pub")"
# shellcheck disable=SC2029 # expanding the key and flag on the client side is intended
ip="$(ssh "${ssh_opts[@]}" "$target" "sudo env DEPLOY_PUBKEY='$pubkey' SKIP_DOCKER_INSTALL='${SKIP_DOCKER_INSTALL:-}' bash -s" < infra/lite/bootstrap.sh | tail -n1)"
[ -n "$ip" ] || { echo "the VM did not report its address" >&2; exit 1; }
[ -n "$domain" ] || domain="$(echo "$ip" | tr . -).sslip.io"
echo "     domain: $domain (apps at app.$domain and api.$domain)"

echo "2/5  starting the edge proxy (Traefik + Let's Encrypt) ..."
# Docker runs `ssh` from PATH. A wrapper names the deploy key explicitly: an ssh-agent would not do, because
# a user config with `IdentitiesOnly yes` (common) never offers agent keys.
mkdir "$work/bin"
real_ssh="$(command -v ssh)"
printf '#!/bin/sh\nexec "%s" -i "%s" -o IdentitiesOnly=yes "$@"\n' "$real_ssh" "$work/deploy_key" > "$work/bin/ssh"
chmod +x "$work/bin/ssh"
PATH="$work/bin:$PATH" DOCKER_HOST="ssh://kit-deploy@$hostport" \
  ACME_EMAIL="$email" BASE_DOMAIN="$domain" TRAEFIK_DYNAMIC=./dynamic/none.yml \
  docker stack deploy --detach=false -c infra/traefik/stack.yaml kit-traefik >/dev/null

echo "3/5  saving deploy credentials as GitHub secrets ..."
known="$(ssh-keygen -F "$known_name" | grep -v '^#')"
[ -n "$known" ] || { echo "no known_hosts entry for $host" >&2; exit 1; }
gh secret set LITE_SSH_KEY < "$work/deploy_key"
gh secret set LITE_SSH_HOST --body "kit-deploy@$hostport"
gh secret set LITE_SSH_KNOWN_HOSTS --body "$known"
existing="$(gh secret list --json name --jq '.[].name')"
for app in API AI; do
  # Keep an existing password: rotating it would not change the password inside an existing database.
  case "$existing" in
    *"${app}_POSTGRES_PASSWORD"*) ;;
    *) openssl rand -hex 24 | gh secret set "${app}_POSTGRES_PASSWORD" ;;
  esac
done

echo "4/5  switching the repository to the lite pipeline ..."
gh variable set TIER --body lite
gh variable set BASE_DOMAIN --body "$domain"

echo "5/5  done."
cat <<MSG

Push to main (or run Actions > Deploy lite) and the first deploy follows:
  https://app.$domain    https://api.$domain/healthz

The first request for each hostname waits a few seconds while Let's Encrypt issues its certificate.
To go back to the full self-hosted platform: gh variable set TIER --body full
MSG
