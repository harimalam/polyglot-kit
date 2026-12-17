#!/usr/bin/env bash
# Decide what a workflow run should release, and refuse commits that did not pass CI.
#   infra/scripts/release-info.sh <api|web|ai>
# Reads (set by the workflow): REF_TYPE, REF_NAME, EVENT, INPUT_ENVIRONMENT, SHA, REPO, GH_TOKEN.
# Writes version and target (dev | staging | production) to $GITHUB_OUTPUT.
#
#   push to main            -> dev
#   tag <app>-vX.Y.Z-rc.N   -> staging   (any prerelease suffix)
#   tag <app>-vX.Y.Z        -> production
#   manual run              -> the chosen environment (staging/production need a tag)
set -euo pipefail
app="${1:?usage: release-info.sh <api|web|ai>}"
out="${GITHUB_OUTPUT:-/dev/stdout}"
fail() { echo "::error::$*" >&2; exit 1; }

if [ "$REF_TYPE" = branch ]; then
  [ "$REF_NAME" = main ] || fail "run this from main (dev) or from a tag ${app}-vX.Y.Z, not from branch '$REF_NAME'"
  version=dev; target=dev
else
  version="${REF_NAME#"${app}"-v}"
  [ "$version" != "$REF_NAME" ] || fail "tag '$REF_NAME' does not start with ${app}-v"
  echo "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$' \
    || fail "'$REF_NAME' is not ${app}-vMAJOR.MINOR.PATCH[-prerelease]"
  case "$version" in *-*) target=staging ;; *) target=production ;; esac
fi
if [ "$EVENT" = workflow_dispatch ] && [ -n "${INPUT_ENVIRONMENT:-}" ]; then
  target="$INPUT_ENVIRONMENT"
  if [ "$REF_TYPE" = branch ] && [ "$target" != dev ]; then fail "$target needs a tag: run this workflow from ${app}-vX.Y.Z"; fi
fi

# CI gate: the exact commit must have a successful 'pnpm check' (wait for it if still running).
for i in $(seq 1 40); do
  state="$(gh api "repos/$REPO/commits/$SHA/check-runs" --jq '[.check_runs[]|select(.name=="pnpm check")|.conclusion // "pending"]|join(",")')"
  case "$state" in
    *success*) break ;;
    *failure*|*cancelled*|*timed_out*) fail "CI failed for $SHA: not releasing" ;;
    *) echo "waiting for CI on $SHA ($state)"; sleep 15 ;;
  esac
  [ "$i" -lt 40 ] || fail "CI did not finish for $SHA in 10 minutes"
done

echo "version=$version" >> "$out"
echo "target=$target" >> "$out"
echo "release: $app $version -> $target"
