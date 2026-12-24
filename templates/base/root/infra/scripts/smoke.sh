#!/usr/bin/env bash
# Smoke-test one deployed app through the public edge (Traefik), the way a user reaches it.
#   infra/scripts/smoke.sh <api|web|ai> <dev|staging|prod>
# Environment: BASE_DOMAIN. Exits non-zero on the first failed check; CI then rolls the app back.
set -euo pipefail

app="${1:?usage: smoke.sh <api|web|ai> <dev|staging|prod>}"
env="${2:?usage: smoke.sh <api|web|ai> <dev|staging|prod>}"
: "${BASE_DOMAIN:?BASE_DOMAIN is required}"
case "$env" in prod) suffix="" ;; dev|staging) suffix="-$env" ;; *) echo "unknown environment: $env" >&2; exit 1 ;; esac
api="https://api${suffix}.${BASE_DOMAIN}"
web="https://app${suffix}.${BASE_DOMAIN}"
CA=(); [ -f infra/tls/ca.pem ] && CA=(--cacert infra/tls/ca.pem)

# Retries cover the seconds between "stack converged" and the proxy picking up the new tasks.
get() { curl -fsS "${CA[@]}" --max-time 10 --retry 20 --retry-delay 3 --retry-all-errors "$@"; }
ok()  { echo "ok   $*"; }

# A short burst proves the whole service is healthy, not just the one replica that answered first.
burst() { local url="$1" n=40 bad=0; for _ in $(seq 1 "$n"); do
    code="$(curl -s "${CA[@]}" --max-time 10 -o /dev/null -w '%{http_code}' "$url" || true)"; [ "$code" = 200 ] || bad=$((bad+1)); done
  [ "$bad" = 0 ] || { echo "FAIL $url: $bad of $n requests did not return 200" >&2; exit 1; }
  ok "$n/$n requests 200: $url"; }

case "$app" in
  # kit:begin api
  api)
    get -o /dev/null "$api/healthz"; ok "$api/healthz"
    get -o /dev/null "$api/readyz";  ok "$api/readyz"
    burst "$api/healthz" ;;
  # kit:end api
  # kit:begin ai-service
  ai)
    # ai-grpc has no public port; its only client is the BFF. Once the api is deployed in this
    # environment, exercise the whole chain through it. On a brand-new environment (api not
    # deployed yet) fall back to checking that every replica is up and passing its healthcheck.
    if docker service inspect "kit-api-${env}_api" >/dev/null 2>&1; then
      # The API's readiness includes a live gRPC connection to this service, and needs no sign-in.
      ready="$(get "$api/readyz")"
      case "$ready" in *'"aiGrpc":"up"'*) ok "$api reaches the AI service" ;; *) echo "FAIL the api does not reach the AI service: $ready" >&2; exit 1 ;; esac
      # One real answer too, unless AI routes need a signed-in user.
      code="$(curl -s "${CA[@]}" --max-time 60 -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' \
        -d '{"prompt":"smoke","maxTokens":16}' "$api/ai/generate" || true)"
      case "$code" in
        200) ok "$api/ai/generate answered" ;;
        401) ok "$api/ai/generate asks for sign-in" ;;
        *) echo "FAIL $api/ai/generate returned $code" >&2; exit 1 ;;
      esac
    else
      replicas="$(docker service ls --filter "name=kit-ai-${env}_ai-grpc" --format '{{.Replicas}}')"
      [ -n "$replicas" ] && [ "${replicas%%/*}" = "$(echo "$replicas" | sed 's|.*/||; s| .*||')" ] \
        || { echo "FAIL ai-grpc replicas not all running: $replicas" >&2; exit 1; }
      ok "ai-grpc replicas $replicas (api not deployed in $env yet: end-to-end check skipped)"
    fi ;;
  # kit:end ai-service
  # kit:begin web
  web)
    get -o /dev/null "$web/healthz"; ok "$web/healthz"
    get -o /dev/null "$web/";        ok "$web/"
    cfg="$(get "$web/runtime-config.js")"
    case "$cfg" in *"$api"*) ok "runtime config points at $api" ;; *) echo "FAIL runtime config is wrong: $cfg" >&2; exit 1 ;; esac
    burst "$web/healthz" ;;
  # kit:end web
  *) echo "unknown app: $app" >&2; exit 1 ;;
esac
