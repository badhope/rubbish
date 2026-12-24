#!/usr/bin/env bash
# 异地备份：DB dump + config 加密后推送到加密备份远端。uploads 体积较大，不进入 Git。
set -euo pipefail
export GIT_TERMINAL_PROMPT=0

KEY="${RUBBISH_VAULT_KEY:-/etc/rubbish-vault.key}"
REMOTE_FILE="${RUBBISH_VAULT_REMOTE_FILE:-/etc/rubbish-vault-remote}"
REMOTE="${BACKUP_REMOTE:-$(cat "$REMOTE_FILE" 2>/dev/null || true)}"
[ -n "$REMOTE" ] || { echo "BACKUP_REMOTE 未配置" >&2; exit 1; }
B="${RUBBISH_BACKUP_DIR:-/www/backups/rubbish}"
TS=$(date +%Y%m%d)
CUTOFF=$(date -d '13 days ago' +%Y%m%d)

helper=$(dirname "$0")/backup-set.py
[ -f "$helper" ] || helper=/usr/local/lib/rubbish-ops/backup-set.py
batch=$(python3 "$helper" select "$B" --custom-only --max-age-hours "${BACKUP_MAX_AGE_HOURS:-48}")
stamp=${batch%%$'\n'*}
DB="$B/${batch#*$'\n'}"
CFG="$B/config-$stamp.tar.gz"
test -s "$CFG"

umask 077
WORK=$(mktemp -d)
trap 'rm -rf -- "$WORK"' EXIT
STAGE="$WORK/stage"
mkdir -p "$STAGE"
gzip -c "$DB" | openssl enc -aes-256-cbc -pbkdf2 -iter 120000 -salt -pass "file:$KEY" -out "$STAGE/rubbish-db-$TS.dump.gz.enc"
openssl enc -aes-256-cbc -pbkdf2 -iter 120000 -salt -pass "file:$KEY" -in "$CFG" -out "$STAGE/rubbish-config-$TS.tar.gz.enc"

# 备份远端由多个项目共同推送；每次重试都从最新 main 重新套用本项目的 daily 文件，避免覆盖他人提交。
for attempt in 1 2 3; do
  repo="$WORK/repo-$attempt"
  git init -q "$repo"
  git -C "$repo" remote add origin "$REMOTE"
  if git -C "$repo" fetch -q --depth 1 origin main 2>/dev/null; then
    git -C "$repo" checkout -q -B main FETCH_HEAD
  else
    git -C "$repo" checkout -q --orphan main
  fi
  mkdir -p "$repo/daily"
  cp "$STAGE"/rubbish-*.enc "$repo/daily/"

  # checkout 会把所有文件 mtime 刷新为当前时间，按文件名日期清理，保持最近 14 天。
  for f in "$repo/daily"/*.enc; do
    [ -e "$f" ] || continue
    base=${f##*/}
    d=$(printf '%s\n' "$base" | grep -oE '[0-9]{8}' | head -1 || true)
    if [ -n "$d" ] && [ "$d" -lt "$CUTOFF" ]; then
      rm -f -- "$f"
    fi
  done

  git -C "$repo" add -A daily
  if git -C "$repo" diff --cached --quiet; then
    echo "nothing to commit"
    exit 0
  fi
  git -C "$repo" -c user.name=rubbish-backup -c user.email=ops@rubbish.argjiemi.cn commit -q -m "encrypted backup $TS"
  if git -C "$repo" push -q origin main >/dev/null 2>&1; then
    echo "offsite ok $TS $(du -sh "$repo/daily" | cut -f1)"
    exit 0
  fi
  echo "WARN push attempt $attempt failed, retrying from latest main" >&2
  sleep $((attempt * 2))
done

echo "FAIL push rejected after 3 attempts" >&2
exit 1