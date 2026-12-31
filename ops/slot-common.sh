#!/usr/bin/env bash
# Shared by deploy-zero.sh and rollback.sh. Both run this on the remote host.
set -euo pipefail
BLUE=/opt/rubbish-app
GREEN=/opt/rubbish-app-green
NGX=/www/server/panel/vhost/nginx/00-rubbish-backend.conf
ACTIVE_FILE=$BLUE/.active-slot
DEPLOY_LOCK=/tmp/rubbish-deploy.lock
SITE=${SITE:-https://rubbish.argjiemi.cn}

unit() { case "$1" in blue) echo rubbish-app;; green) echo rubbish-app-green;; *) return 1;; esac; }
port() { case "$1" in blue) echo 8080;; green) echo 8081;; *) return 1;; esac; }
slot_dir() { case "$1" in blue) echo "$BLUE";; green) echo "$GREEN";; *) return 1;; esac; }
# The panel's vhost directory is private. Read just this map with the
# same privileges used by atomic_write; the rest of staging runs as the operator.
read_proxy_map() { sudo -n cat -- "$NGX"; }
map_port() { sed -nE 's/^[[:space:]]*default[[:space:]]+127\.0\.0\.1:(808[01]);.*/\1/p'; }
proxy_port() { read_proxy_map | map_port; }
lock_slots() {
  [ -e "$DEPLOY_LOCK" ] || sudo -n touch "$DEPLOY_LOCK"
  exec 9<"$DEPLOY_LOCK"
  flock -n 9 || { echo DEPLOY_BUSY >&2; return 1; }
  case "$(proxy_port)" in 8080) active=blue;; 8081) active=green;; *) echo UNKNOWN_UPSTREAM >&2; return 1;; esac
  if [ -e "$ACTIVE_FILE" ] && [ "$(cat "$ACTIVE_FILE")" != "$active" ]; then
    echo SLOT_MARKER_MISMATCH >&2; return 1
  fi
  if [ "$active" = blue ]; then target=green; else target=blue; fi
  # Older releases scheduled an unconditional stop. Cancel those timers before slot reuse.
  local timers timer
  timers=$(systemctl list-units --no-legend --plain --type=timer 'rubbish-drain-*.timer' 'rubbish-rollback-drain-*.timer')
  while read -r timer _; do
    [[ "$timer" =~ ^rubbish-(rollback-)?drain-[0-9]+\.timer$ ]] || continue
    sudo -n systemctl stop "$timer"
  done <<<"$timers"
}
atomic_write() {
  local tmp
  tmp=$(sudo -n mktemp "$1.XXXXXX") || return 1
  sudo -n tee "$tmp" >/dev/null && sudo -n chmod 0644 "$tmp" && sudo -n mv -f "$tmp" "$1"
}
health_version() {
  curl -fsS -m 8 -H 'Host: rubbish.argjiemi.cn' "$1/api/health" |
    python3 -c 'import json,sys; h=json.load(sys.stdin); assert h["status"]=="ok"; print(h["version"])'
}
entry_from_html() {
  python3 -c 'from html.parser import HTMLParser
import re,sys
class Scripts(HTMLParser):
    def handle_starttag(self, tag, attrs):
        src=dict(attrs).get("src") or ""
        if tag=="script" and re.fullmatch(r"/assets/[\w./-]+\.js",src):
            self.entries.append(src)
p=Scripts(); p.entries=[]; p.feed(sys.stdin.read())
if not p.entries: sys.exit(1)
print(p.entries[0])'
}
warm_slot() {
  # 蓝绿新槽的第一个真实请求要付进程启动、连接池建立与查询缓存的代价：
  # 切槽后实测首个 /hot 请求 21.8s、/login 9s，同一路径第二个请求回到 1.5s。
  # 切流前把贵接口各打两轮，访客进来时槽就是热的。预热失败不影响发布。
  local base=$1 host=${2:-rubbish.argjiemi.cn} base_path p i
  local paths=(
    "/"
    "/login"
    "/api/explore/hot"
    "/api/catalog?page_size=10"
    "/api/catalog?sort=popular&page_size=10"
    "/api/forum/topics?page_size=10"
  )
  for i in 1 2; do
    for p in "${paths[@]}"; do
      curl -fsS -m 30 -o /dev/null -H "Host: $host" "$base$p" >/dev/null 2>&1 || true
    done
  done
}

verify_pair() {
  local base=$1 expected=$2 entry=$3 html actual
  [ "$(health_version "$base")" = "$expected" ] || return 1
  html=$(curl -fsS -m 10 -H 'Host: rubbish.argjiemi.cn' "$base/") || return 1
  actual=$(entry_from_html <<<"$html") || return 1
  [ "$actual" = "$entry" ] || return 1
  curl -fsS -m 15 -H 'Host: rubbish.argjiemi.cn' -o /dev/null -w '%{content_type}' "$base$entry" | grep -Eiq 'javascript|ecmascript'
}
drain_old() {
  # A previous timer may fire after two switches. Compare both slot and generation under the same lock.
  sudo -n systemd-run --on-active=100 --unit="rubbish-slot-drain-$generation" /bin/bash -c '
    exec 9<"$1"; flock 9 || exit 1
    [[ $(cat "$2") == "$3" && $(cat "$4") == "$5" ]] || exit 0
    grep -Eq "^[[:space:]]*default[[:space:]]+127\\.0\\.0\\.1:$6;" "$7" || exit 1
    systemctl stop "$8"
  ' _ "$DEPLOY_LOCK" "$ACTIVE_FILE" "$target" "$BLUE/.slot-generation" "$generation" "$(port "$target")" "$NGX" "$(unit "$active")"
}
switch_pair() {
  local version=$1 entry=$2 record=$3 prev_map saved_release
  prev_map=$(read_proxy_map) || { echo MAP_READ_FAILED >&2; return 1; }
  if [ "$(map_port <<<"$prev_map")" != "$(port "$active")" ]; then
    echo UPSTREAM_CHANGED >&2; return 1
  fi
  saved_release=$(cat "$BLUE/RELEASE" 2>/dev/null || true)
  generation=$(cat /proc/sys/kernel/random/uuid)
  # Invalidate earlier timers before changing the proxy or release metadata.
  printf '%s\n' "$generation" | atomic_write "$BLUE/.slot-generation"
  printf 'map $host $rubbish_backend {\n    default 127.0.0.1:%s;\n}\n' "$(port "$target")" | atomic_write "$NGX"
  if sudo -n nginx -t && sudo -n nginx -s reload; then
    for _ in {1..8}; do
      if verify_pair "$SITE" "$version" "$entry" &&
         curl -fsS -m 15 "$SITE/sitemap.xml" | grep '<loc>' >/dev/null &&
         curl -fsS -m 15 "$SITE/api/catalog/stats" >/dev/null; then
        if atomic_write "$BLUE/RELEASE" <"$record" && printf '%s\n' "$target" | atomic_write "$ACTIVE_FILE"; then
          printf '%s version=%s slot=%s entry=%s\n' "$(date -Is)" "$version" "$target" "$entry" | sudo -n tee -a "$BLUE/RELEASE-LOG" >/dev/null
          return 0
        fi
        break
      fi
      sleep 2
    done
  fi
  printf '%s\n' "$prev_map" | atomic_write "$NGX"
  sudo -n nginx -t && sudo -n nginx -s reload || { echo PROXY_RESTORE_FAILED >&2; return 1; }
  printf '%s\n' "$saved_release" | atomic_write "$BLUE/RELEASE"
  printf '%s\n' "$active" | atomic_write "$ACTIVE_FILE"
  echo "SWITCH_FAILED: restored $active" >&2
  return 1
}
