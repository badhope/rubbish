#!/usr/bin/env bash
# Runs on the deployment host immediately after slot-common.sh.
set -euo pipefail
stage=$1 EXPECT=$2 commit=$3 PRE_TARGET=$4 POST_TARGET=$5 SITE=$6
[[ "$stage" =~ ^/tmp/rubbish-release\.[a-zA-Z0-9]+$ ]]
NEW=$stage/code
ENVFILE=/www/wwwroot/rubbish.argjiemi.cn/.env
trap 'rm -rf -- "$stage"' EXIT
lock_slots
tgt_dir=$(slot_dir "$target")
tgt_port=$(port "$target")
tgt_unit=$(unit "$target")
active_dir=$(slot_dir "$active")
active_static=$active_dir/slot-static
if ! grep -qx "static_layout=slot" "$active_dir/.slot-release" 2>/dev/null; then active_static=$BLUE/static; fi
if [ -f "$BLUE/RELEASE" ]; then
  current=$(sed -n 's/^version=//p' "$BLUE/RELEASE")
  [ "$(printf '%s\n' "$current" "$EXPECT" | sort -V | tail -1)" = "$EXPECT" ] || { echo VERSION_BACKWARD; exit 1; }
fi
# Preserve the actual legacy entry for the first paired rollback.
if [ ! -f "$active_dir/.slot-release" ]; then
  old_version=$(health_version "http://127.0.0.1:$(port "$active")")
  old_entry=$(entry_from_html <"$active_static/index.html")
  old_commit=$(sed -n 's/^commit=//p' "$BLUE/RELEASE" 2>/dev/null || true)
  printf 'version=%s\ncommit=%s\nstatic_asset=%s\nslot=%s\n' "$old_version" "$old_commit" "$old_entry" "$active" | atomic_write "$active_dir/.slot-release"
fi
sudo -n systemctl stop "$tgt_unit"
sudo -n touch "$tgt_dir/.slot-incomplete"
mkdir "$NEW"
tar xzf "$stage/code.tgz" -C "$NEW"
chmod 0755 "$stage" "$NEW"
source_static=$active_static
if [ -f "$stage/site.tgz" ]; then
  source_static=$stage/site
  mkdir "$source_static"
  tar xzf "$stage/site.tgz" -C "$source_static"
fi
entry=$(entry_from_html <"$source_static/index.html")
test -s "$source_static$entry"
sudo -n mkdir -p "$tgt_dir/slot-static/assets"
# Only immutable chunks are shared with an already running page. Mutable files stay with the slot.
sudo -n rsync -a --ignore-existing "$active_static/assets/" "$tgt_dir/slot-static/assets/"
sudo -n rsync -a --ignore-existing "$source_static/assets/" "$tgt_dir/slot-static/assets/"
sudo -n rsync -a --delete --exclude=/assets/ "$source_static/" "$tgt_dir/slot-static/"
sudo -n rsync -a --ignore-existing "$tgt_dir/slot-static/assets/" "$active_static/assets/"
# skills / mcp / cli 使用稳定文件名，不是内容哈希；它们必须覆盖旧版本，
# 否则 --ignore-existing 会让线上一直发上一版的 SKILL.md 与 si6-mcp.py。
for name in skills mcp cli; do
  [ -d "$source_static/assets/$name" ] || continue
  sudo -n mkdir -p "$tgt_dir/slot-static/assets/$name" "$active_static/assets/$name"
  sudo -n rsync -a "$source_static/assets/$name/" "$tgt_dir/slot-static/assets/$name/"
  sudo -n rsync -a "$source_static/assets/$name/" "$active_static/assets/$name/"
done
VENV_ROOT="${BLUE}/venvs"
NEW_VENV="$VENV_ROOT/$EXPECT-$(sha256sum "$NEW/uv.lock" | cut -c1-12)"
UV_BIN="${UV_BIN:-/usr/local/bin/uv}"
if [ ! -x "$UV_BIN" ]; then
  echo "UV_MISSING: install uv at $UV_BIN before dependency rollout"
  exit 1
fi
sudo -n -u deploy mkdir -p "$VENV_ROOT"
if [ ! -f "$NEW_VENV/.sync-complete" ]; then
  echo "building venv $NEW_VENV"
  sudo -n -u deploy env UV_PROJECT_ENVIRONMENT="$NEW_VENV" "$UV_BIN" sync \
    --frozen --no-dev --no-install-project --extra monitoring --extra search \
    --project "$NEW" || { echo "VENV_BUILD_FAILED"; exit 1; }
  sudo -n -u deploy touch "$NEW_VENV/.sync-complete"
fi

sudo -n rsync -a --delete "$NEW/app/" "$tgt_dir/app/"
sudo -n rsync -a --delete "$NEW/alembic/" "$tgt_dir/alembic/"
sudo -n cp "$NEW/alembic.ini" "$NEW/deploy_server.py" "$NEW/pyproject.toml" "$tgt_dir/"
sudo -n chown -R deploy:deploy "$tgt_dir/app" "$tgt_dir/alembic"
sudo -n cp "$NEW/uv.lock" "$tgt_dir/"
# 线下脚本以 root 回填 Word/图表时可能把 uploads 改成 root:root；应用以 deploy
# 运行，新投稿写目录会直接 PermissionError 500。发布时统一恢复归属与目录写权限。
sudo -n chown -R deploy:deploy /www/wwwroot/rubbish.argjiemi.cn/uploads
sudo -n find /www/wwwroot/rubbish.argjiemi.cn/uploads -type d -exec chmod u+rwx {} +

# 目标槽的 systemd drop-in：只替换 ExecStart，指向本版本 venv；旧槽单元不动。
DROPIN="/etc/systemd/system/${tgt_unit}.service.d/20-venv.conf"
sudo -n mkdir -p "$(dirname "$DROPIN")"
sudo -n tee "$DROPIN" >/dev/null <<UNIT
[Service]
Environment=VENV=${NEW_VENV}
ExecStart=
ExecStart=/bin/bash -lc 'set -a; . ${ENVFILE}; set +a; export RUBBISH_STORAGE_PATH=/www/wwwroot/rubbish.argjiemi.cn/uploads; export RUBBISH_STATIC_DIR=${tgt_dir}/slot-static; export RUBBISH_JOB_DIR=${BLUE}/jobs; export RUBBISH_BIND_HOST=127.0.0.1; unset RUBBISH_MIGRATE_DATABASE_URL; export PORT=${tgt_port}; exec \$VENV/bin/python deploy_server.py'
UNIT
sudo -n systemctl daemon-reload

# 迁移：本版本 venv + 新代码的 migration 目录；失败就别启动新槽。
# 迁移必须用「迁移角色」跑：应用角色没有 schema public 的 CREATE 权限
# （RLS 也正因如此才拦得住它）；.env 里的 RUBBISH_MIGRATE_DATABASE_URL 才有。
sudo -n -u deploy bash -lc "set -a; . $ENVFILE; set +a; cd $tgt_dir && RUBBISH_DATABASE_URL=\${RUBBISH_MIGRATE_DATABASE_URL:-\$RUBBISH_DATABASE_URL} $NEW_VENV/bin/python -m alembic upgrade '$PRE_TARGET'" \
  || { echo "MIGRATION_FAILED"; exit 1; }

if ! sudo -n systemctl start "$tgt_unit"; then
  echo "START_FAILED"; exit 1
fi

ok=0
for i in $(seq 1 45); do
  if verify_pair "http://127.0.0.1:$tgt_port" "$EXPECT" "$entry"; then ok=1; break; fi
  sleep 2
done
if [ "$ok" != 1 ]; then
  echo "HEALTH_FAILED: $target"
  sudo -n systemctl stop "$tgt_unit" || true
  exit 1
fi
# A healthy HTTP response alone does not prove a listener is private.
if ! ss -H -ltn "sport = :$tgt_port" | awk -v addr="127.0.0.1:$tgt_port" '
  $4 != addr { bad=1 } END { exit (bad || !NR) }
'; then
  echo "UNEXPECTED_SLOT_BIND: $target" >&2
  sudo -n systemctl stop "$tgt_unit" || true
  exit 1
fi
echo "new slot healthy on :$tgt_port"
warm_slot "http://127.0.0.1:$tgt_port" || echo "WARN: warmup skipped" >&2


printf 'version=%s\ncommit=%s\ndeployed_at=%s\nstatic_asset=%s\nslot=%s\nstatic_layout=slot\n' \
  "$EXPECT" "$commit" "$(date -Is)" "$entry" "$target" >"$stage/release"
atomic_write "$tgt_dir/.slot-release" <"$stage/release"
switch_pair "$EXPECT" "$entry" "$stage/release"
sudo -n rm -f "$tgt_dir/.slot-incomplete"
if [ -n "$POST_TARGET" ]; then
  sleep 130
  sudo -n systemctl stop "$(unit "$active")"
  sudo -n -u deploy bash -lc "set -a; . $ENVFILE; set +a; cd $tgt_dir && RUBBISH_DATABASE_URL=\${RUBBISH_MIGRATE_DATABASE_URL:-\$RUBBISH_DATABASE_URL} $NEW_VENV/bin/python -m alembic upgrade '$POST_TARGET'"
else
  drain_old || echo "WARN: inactive slot left running" >&2
fi
echo "RELEASE_OK $EXPECT @ $commit slot=$target"
