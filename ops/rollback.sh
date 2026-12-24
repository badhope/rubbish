#!/usr/bin/env bash
# Switch back to the last complete frontend/backend pair under the deployment lock.
set -euo pipefail
ops=$(cd "$(dirname "$0")" && pwd)
. "$ops/resolve-host.sh"
printf -v args ' %q' "${SITE:-https://rubbish.argjiemi.cn}"
{ cat "$ops/slot-common.sh"; cat <<'REMOTE'
SITE=$1
lock_slots
dir=$(slot_dir "$target")
record=$dir/.slot-release
[ ! -e "$dir/.slot-incomplete" ] && [ -s "$record" ] || { echo "NO_COMPLETE_RELEASE: $target"; exit 1; }
version=$(sed -n 's/^version=//p' "$record")
entry=$(sed -n 's|^static_asset=/*|/|p' "$record")
sudo -n systemctl start "$(unit "$target")"
for _ in {1..30}; do
  verify_pair "http://127.0.0.1:$(port "$target")" "$version" "$entry" && break
  sleep 1
done
verify_pair "http://127.0.0.1:$(port "$target")" "$version" "$entry"
switch_pair "$version" "$entry" "$record"
drain_old || echo "WARN: inactive slot left running" >&2
echo "ROLLBACK_OK $version slot=$target"
REMOTE
} | ssh -o ConnectionAttempts=3 "$HOST" "bash -s --$args"
