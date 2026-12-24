#!/usr/bin/env bash
# 异地备份：DB dump + config 加密后推送到加密备份远端。uploads 体积较大，不进入 Git。
set -euo pipefail
KEY=/etc/rubbish-vault.key
REMOTE="${BACKUP_REMOTE:-$(cat /etc/rubbish-vault-remote 2>/dev/null || true)}"
[ -n "$REMOTE" ] || { echo "BACKUP_REMOTE 未配置" >&2; exit 1; }
B=/www/backups/rubbish
TS=$(date +%Y%m%d)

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
git -C "$WORK" init -q
git -C "$WORK" remote add origin "$REMOTE"
git -C "$WORK" fetch -q --depth 1 origin main 2>/dev/null && git -C "$WORK" reset -q --hard FETCH_HEAD || true
mkdir -p "$WORK/daily" "$WORK/archive"

gzip -c "$DB" | openssl enc -aes-256-cbc -pbkdf2 -iter 120000 -salt -pass "file:$KEY" -out "$WORK/daily/rubbish-db-$TS.dump.gz.enc"
openssl enc -aes-256-cbc -pbkdf2 -iter 120000 -salt -pass "file:$KEY" -in "$CFG" -out "$WORK/daily/rubbish-config-$TS.tar.gz.enc"

find "$WORK/daily" -name '*.enc' -mtime +14 -delete
cd "$WORK"
git branch -M main
git add -A
git -c user.name=rubbish-backup -c user.email=ops@rubbish.argjiemi.cn commit -q -m "encrypted backup $TS" || { echo "nothing to commit"; exit 0; }
git push -q -u origin main
echo "offsite ok $TS $(du -sh daily | cut -f1)"
