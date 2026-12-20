#!/usr/bin/env bash
# Stage the application and its SPA together. A backend-only invocation retains the active SPA.
set -euo pipefail
ops=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$ops/.." && pwd)
HOST=${HOST:-rubbish-ops@103.116.247.174}
SITE=${SITE:-https://rubbish.argjiemi.cn}
version=$(cat "$root/VERSION")
commit=$(git -C "$root" rev-parse HEAD)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
tar czf "$tmp/code.tgz" --exclude='__pycache__' --exclude='*.pyc' --exclude='*.db*' \
  --exclude='app/logs' --exclude='*.log' \
  -C "$root/apps/backend" app alembic alembic.ini deploy_server.py pyproject.toml uv.lock
files=("$tmp/code.tgz")
if [ -n "${STATIC_DIST:-}" ]; then
  tar czf "$tmp/site.tgz" -C "$STATIC_DIST" .
  files+=("$tmp/site.tgz")
fi
stage=$(ssh -o ConnectTimeout=10 -o ConnectionAttempts=5 -o ServerAliveInterval=10 -o ServerAliveCountMax=6 "$HOST" 'mktemp -d /tmp/rubbish-release.XXXXXXXXXX')
[[ "$stage" =~ ^/tmp/rubbish-release\.[a-zA-Z0-9]+$ ]]
scp -q -o ConnectionAttempts=5 -o ServerAliveInterval=10 -o ServerAliveCountMax=6 "${files[@]}" "$HOST:$stage/"
# Retry connection setup only. An interrupted migration or switch must never be replayed.
printf -v args ' %q' "$stage" "$version" "$commit" "${ALEMBIC_PRE_TARGET:-head}" "${ALEMBIC_POST_TARGET:-}" "$SITE"
cat "$ops/slot-common.sh" "$ops/deploy-slot.sh" | ssh -o ConnectionAttempts=5 -o ServerAliveInterval=10 -o ServerAliveCountMax=6 "$HOST" "bash -s --$args"
