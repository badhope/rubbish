#!/usr/bin/env bash
# Exercise the real slot switch, old timer callbacks and backup selection in a temporary directory.
set -euo pipefail
ops=$(cd "$(dirname "$0")/.." && pwd)
. "$ops/slot-common.sh"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
BLUE=$tmp/blue GREEN=$tmp/green NGX=$tmp/proxy ACTIVE_FILE=$tmp/active DEPLOY_LOCK=$tmp/lock
mkdir -p "$BLUE" "$GREEN" "$tmp/bin" "$tmp/data"
touch "$DEPLOY_LOCK" "$tmp/stops"
export TEST_STOPS=$tmp/stops
cat >"$tmp/bin/systemctl" <<'SH'
#!/bin/sh
if [ "$1" = stop ]; then echo "$2" >> "$TEST_STOPS"; fi
SH
chmod +x "$tmp/bin/systemctl"
export PATH="$tmp/bin:$PATH"
sudo() {
  shift
  if [ "$1" = cat ] && [ "${3:-}" = "$NGX" ] && [ "${fail_map_read:-0}" = 1 ]; then return 1; fi
  "$@"
}
nginx() { return 0; }
sleep() { :; }
verify_pair() { [ "$2" != failed ]; }
curl() { echo '<loc>fixture</loc>'; }
systemd-run() {
  shift 2
  printf '%q ' "$@" >"$tmp/timer-$generation"
}
printf 'map $host $rubbish_backend {\n default 127.0.0.1:8080;\n}\n' >"$NGX"
echo blue >"$ACTIVE_FILE"
cutover() {
  lock_slots
  printf 'version=%s\nslot=%s\n' "$1" "$target" >"$tmp/candidate"
  switch_pair "$1" /assets/entry.js "$tmp/candidate"
  drain_old
  flock -u 9
  exec 9<&-
}
cutover first
first=$generation
cutover second
second=$generation
cutover third
third=$generation
bash "$tmp/timer-$first"
bash "$tmp/timer-$second"
test ! -s "$tmp/stops"
bash "$tmp/timer-$third"
test "$(cat "$tmp/stops")" = rubbish-app
lock_slots
fail_map_read=1
if switch_pair unexpected /assets/new.js "$tmp/candidate"; then exit 1; fi
fail_map_read=0
test "$(proxy_port)" = 8081
test "$(cat "$BLUE/.slot-generation")" = "$third"
cp "$NGX" "$tmp/current-map"
sed 's/8081/8080/' "$tmp/current-map" >"$NGX"
if switch_pair unexpected /assets/new.js "$tmp/candidate"; then exit 1; fi
test "$(proxy_port)" = 8080
test "$(cat "$BLUE/.slot-generation")" = "$third"
cp "$tmp/current-map" "$NGX"
if switch_pair failed /assets/new.js "$tmp/candidate"; then exit 1; fi
test "$(proxy_port)" = 8081
test "$(cat "$ACTIVE_FILE")" = green
grep -qx 'version=third' "$BLUE/RELEASE"
flock -u 9
exec 9<&-

cd "$tmp/data"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
old=$(date -d '7 days ago' +%Y%m%d-%H%M)
printf 'fixture' >"db-$old.sql.gz"
printf 'fixture' >"uploads-$old.tar.gz"
select_batch() { python3 "$ops/backup-set.py" select .; }
if select_batch; then exit 1; fi
printf 'fixture' >"db-$stamp.dump"
if select_batch; then exit 1; fi
printf 'uploads' >"uploads-$stamp.tar.gz"
select_batch | grep -Fx "db-$stamp.dump"
printf 'config' >"config-$stamp.tar.gz"
python3 "$ops/backup-set.py" manifest "db-$stamp.dump" >"batch-$stamp.json"
select_batch | grep -Fx "$stamp"
mv "config-$stamp.tar.gz" "$tmp/private-config"
python3 "$ops/backup-set.py" select . --data-only | grep -Fx "$stamp"
if select_batch; then exit 1; fi
mv "$tmp/private-config" "config-$stamp.tar.gz"
printf 'corrupt' >>"uploads-$stamp.tar.gz"
if select_batch; then exit 1; fi
rm "db-$stamp.dump"
if select_batch; then exit 1; fi
echo "slot and backup regression checks passed"
