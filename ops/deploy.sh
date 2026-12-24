#!/usr/bin/env bash
# 【已弃用 2026-12-08】改用 ops/release.sh：本脚本是"静态替换 + systemctl restart"，
# 重启窗 2–5 秒内必然产生 502，且会和并发发布互相覆盖。保留仅作蓝绿单元损坏时的兜底。
#
# 一条命令发布当前公网形态：本地构建 → 上传 → 服务器替换静态 → 重启 systemd → 健康门禁 → 预热。
# 生产：$HOST:/opt/rubbish-app，服务 rubbish-app.service，静态目录 static/。
set -euo pipefail

ops_dir=$(cd "$(dirname "$0")" && pwd)
. "$ops_dir/resolve-host.sh"
APP_DIR="${APP_DIR:-/opt/rubbish-app}"
SERVICE="${SERVICE:-rubbish-app}"
KEEP_ROLLBACK="${KEEP_ROLLBACK:-3}"
STAMP="$(date +%Y%m%d%H%M%S)"
TGZ="/tmp/rubbish-static-${STAMP}.tgz"

cd "$(dirname "$0")/../apps/frontend"
npm run build
tar czf "$TGZ" -C dist .
scp -q "$TGZ" "$HOST:/tmp/rubbish-static-${STAMP}.tgz"

ssh "$HOST" "APP_DIR='$APP_DIR' SERVICE='$SERVICE' KEEP_ROLLBACK='$KEEP_ROLLBACK' STAMP='$STAMP' bash -s" <<'REMOTE'
set -euo pipefail
NEW_DIR="/tmp/rubbish-static-${STAMP}"
ROLLBACK="${APP_DIR}/static-${STAMP}"

rm -rf "$NEW_DIR"
mkdir -p "$NEW_DIR"
tar xzf "/tmp/rubbish-static-${STAMP}.tgz" -C "$NEW_DIR"

# 先完整备份旧静态，再整目录替换，避免旧 hash 资源残留。
sudo -n cp -a "${APP_DIR}/static" "$ROLLBACK"
sudo -n rsync -a --delete "$NEW_DIR/" "${APP_DIR}/static/"
sudo -n chown -R deploy:deploy "${APP_DIR}/static"

# 静态文件按请求从磁盘读（见 app/main.py 的 spa_static_fallback），
# 换整目录不需要重启后端；重启交给 ops/deploy-zero.sh 的蓝绿切换。
sleep 1

health_ok() {
  curl -fsS --max-time 10 -H 'Host: rubbish.argjiemi.cn' https://rubbish.argjiemi.cn/api/health 2>/dev/null \
    | grep -q '"status":"ok"' || return 1
  curl -fsS --max-time 10 -o /dev/null https://rubbish.argjiemi.cn/ 2>/dev/null || return 1
  curl -fsS --max-time 10 -o /dev/null https://rubbish.argjiemi.cn/catalog 2>/dev/null || return 1
}

wait_health() {
  local i
  for i in $(seq 1 40); do
    health_ok && return 0
    sleep 1
  done
  return 1
}

if ! wait_health; then
  echo "health failed after 40s, rolling back to ${ROLLBACK}"
  sudo -n rsync -a --delete "${ROLLBACK}/" "${APP_DIR}/static/"
  sudo -n chown -R deploy:deploy "${APP_DIR}/static"
  if ! wait_health; then
    echo "rollback also failed"
    exit 1
  fi
  echo "rolled back"
  exit 1
fi

if [ -x /usr/local/lib/rubbish-ops/site-refresh.sh ]; then
  sudo -n bash -c '/usr/local/lib/rubbish-ops/site-refresh.sh >>/var/log/rubbish-refresh.log 2>&1' || true
fi

# 只保留最近 N 份回滚快照。
find "${APP_DIR}" -maxdepth 1 -type d -name 'static-[0-9]*' -printf '%T@ %p\n' 2>/dev/null \
  | sort -nr | tail -n +$((KEEP_ROLLBACK + 1)) | cut -d' ' -f2- | xargs -r sudo -n rm -rf
# 读公网入口而不是固定 8080：蓝绿切换后 active 槽可能在 8081，
# 固定端口会把已切走旧槽的版本号当成新版本报出来。
echo "deployed ${STAMP} version=$(curl -fsS -H 'Host: rubbish.argjiemi.cn' https://rubbish.argjiemi.cn/api/health)"
REMOTE
