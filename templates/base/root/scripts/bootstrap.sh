#!/usr/bin/env bash
# One command from a bare VM to a deployed app (the lite tier; see docs/hackathon.md).
#   pnpm bootstrap <user@host> --email <you@example.com> [--domain example.com] [--ssh-key ~/.ssh/id_ed25519] [--port 22]
# Needs: ssh access with sudo to the VM, and docker + openssl locally. With GitHub Actions in the project
# (.github/workflows) also an authenticated `gh`: the deploy key then goes to GitHub secrets, and a push deploys.
# Without them it stays in infra/.deploy (gitignored) and `pnpm ship` deploys. Your email is used only as the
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
github=""; [ ! -d .github/workflows ] || github=gh
for tool in ssh ssh-keygen docker openssl $github; do
  command -v "$tool" >/dev/null 2>&1 || { echo "missing tool: $tool" >&2; exit 1; }
done
[ -z "$github" ] || gh auth status >/dev/null 2>&1 || { echo "run 'gh auth login' first" >&2; exit 1; }
host="${target#*@}"
case "$port" in ''|*[!0-9]*) echo "--port must be a number" >&2; exit 1 ;; esac
# ssh and Docker name a non-default port differently (-p, host:port) and known_hosts as [host]:port.
if [ "$port" = 22 ]; then hostport="$host"; known_name="$host"; else hostport="$host:$port"; known_name="[$host]:$port"; fi

work="$(mktemp -d)"
cleanup() { rm -rf "$work"; }
trap cleanup EXIT

echo "1/4  preparing the VM (Docker, Swarm, deploy user) ..."
ssh-keygen -q -t ed25519 -N "" -C "kit-ci-deploy" -f "$work/deploy_key"
ssh_opts=(-o StrictHostKeyChecking=accept-new -p "$port")
[ -z "$sshkey" ] || ssh_opts+=(-i "$sshkey")
pubkey="$(cat "$work/deploy_key.pub")"
# shellcheck disable=SC2029 # expanding the key and flag on the client side is intended
ip="$(ssh "${ssh_opts[@]}" "$target" "sudo env DEPLOY_PUBKEY='$pubkey' SKIP_DOCKER_INSTALL='${SKIP_DOCKER_INSTALL:-}' bash -s" < infra/lite/bootstrap.sh | tail -n1)"
[ -n "$ip" ] || { echo "the VM did not report its address" >&2; exit 1; }
[ -n "$domain" ] || domain="$(echo "$ip" | tr . -).sslip.io"
echo "     domain: $domain (apps at app.$domain and api.$domain)"

echo "2/4  starting the edge proxy (Traefik + Let's Encrypt) ..."
# Docker runs `ssh` from PATH. A wrapper names the deploy key explicitly: an ssh-agent would not do, because
# a user config with `IdentitiesOnly yes` (common) never offers agent keys.
mkdir "$work/bin"
real_ssh="$(command -v ssh)"
printf '#!/bin/sh\nexec "%s" -i "%s" -o IdentitiesOnly=yes "$@"\n' "$real_ssh" "$work/deploy_key" > "$work/bin/ssh"
chmod +x "$work/bin/ssh"
on_vm() { env PATH="$work/bin:$PATH" DOCKER_HOST="ssh://kit-deploy@$hostport" "$@"; }
on_vm ACME_EMAIL="$email" BASE_DOMAIN="$domain" TRAEFIK_DYNAMIC=./dynamic/none.yml \
  docker stack deploy --detach=false -c infra/traefik/stack.yaml kit-traefik >/dev/null

# kit:begin auth-host
echo "     starting sign-in (Keycloak; a minute or two) ..."
# Never redeploy it with new passwords: they would not match the ones inside the existing database.
if ! on_vm docker service inspect kit-keycloak_keycloak >/dev/null 2>&1; then
  keycloak_password="$(openssl rand -hex 16)"
  echo "     SAVE THIS, it is stored nowhere else. Keycloak admin login: admin / $keycloak_password"
  on_vm BASE_DOMAIN="$domain" KEYCLOAK_DB_PASSWORD="$(openssl rand -hex 24)" KEYCLOAK_ADMIN_PASSWORD="$keycloak_password" \
    docker stack deploy --detach=false -c infra/keycloak/stack.yaml kit-keycloak >/dev/null
fi
# kit:end auth-host

echo "3/4  saving the deploy credentials ..."
known="$(ssh-keygen -F "$known_name" | grep -v '^#')"
[ -n "$known" ] || { echo "no known_hosts entry for $host" >&2; exit 1; }
if [ -n "$github" ]; then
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
  gh variable set TIER --body lite
  gh variable set BASE_DOMAIN --body "$domain"
  next="Push to main (or run Actions > Deploy lite) and the first deploy follows:"
else
  state=infra/.deploy
  mkdir -p "$state" && chmod 700 "$state"
  install -m 600 "$work/deploy_key" "$state/key"
  printf '%s\n' "$known" > "$state/known_hosts"
  printf 'DEPLOY_HOST=ssh://kit-deploy@%s\nBASE_DOMAIN=%s\n' "$hostport" "$domain" > "$state/target"
  # Written once: the database keeps the password it was created with, and the rest is yours to edit.
  if [ ! -f "$state/env" ]; then
    (umask 077; cat > "$state/env") <<ENV
# Settings and secrets of the deployed app, read by \`pnpm ship\`. Gitignored. Quote values with spaces.
# Any variable used in apps/*/stack.yaml can be set here. Empty means the feature is off.
API_POSTGRES_PASSWORD=$(openssl rand -hex 24)
ENV
    # kit:begin ai-database
    echo "AI_POSTGRES_PASSWORD=$(openssl rand -hex 24)" >> "$state/env"
    # kit:end ai-database
    # kit:begin ai
    cat >> "$state/env" <<ENV

ANTHROPIC_API_KEY=
AI_MODEL=
ENV
    # kit:end ai
    # kit:begin storage
    cat >> "$state/env" <<ENV

STORAGE_BUCKET=
STORAGE_ENDPOINT=
STORAGE_REGION=
STORAGE_ACCESS_KEY_ID=
STORAGE_SECRET_ACCESS_KEY=
ENV
    # kit:end storage
    # kit:begin mail
    cat >> "$state/env" <<ENV

# MAIL_PROVIDER is resend (with RESEND_API_KEY) or smtp (with SMTP_*).
MAIL_PROVIDER=
MAIL_FROM="App <noreply@$domain>"
RESEND_API_KEY=
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASSWORD=
ENV
    # kit:end mail
  fi
  next="Fill in infra/.deploy/env (AI key, storage, mail), then run: pnpm ship"
fi

echo "4/4  done."
cat <<MSG

$next
  https://app.$domain    https://api.$domain/healthz

The first request for each hostname waits a few seconds while Let's Encrypt issues its certificate.
MSG
# kit:begin auth-host
cat <<MSG

Sign-in: add people at https://auth.$domain/admin/master/console/#/kit/users (or allow sign-up: Realm settings > Login).
The admin login was printed in step 2, the first time only.
MSG
# kit:end auth-host
