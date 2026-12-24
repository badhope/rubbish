#!/usr/bin/env bash
# 生产 DB + uploads 每日备份。文件名必须符合后台健康检查的口径：
#   db-<stamp>.dump
#   uploads-<stamp>.tar.gz
# 备份目录由 systemd 单元传入；默认值只用于手工排障。
set -euo pipefail

BACKUP_DIR="${RUBBISH_BACKUP_DIR:-/www/backups/rubbish}"
UPLOADS_DIR="${RUBBISH_BACKUP_UPLOADS_DIR:-/www/wwwroot/rubbish.argjiemi.cn/uploads}"
DB_CONTAINER="${RUBBISH_BACKUP_DB_CONTAINER:-rubbish-db-1}"
DB_NAME="${RUBBISH_BACKUP_DB_NAME:-rubbish}"
DB_USER="${RUBBISH_BACKUP_DB_USER:-rubbish}"
RETENTION_DAYS="${RUBBISH_BACKUP_RETENTION_DAYS:-14}"
KEEP_SETS="${RUBBISH_BACKUP_KEEP_SETS:-2}"
OWNER="${RUBBISH_BACKUP_OWNER:-deploy}"
EXCLUDE_PUBLIC="${RUBBISH_BACKUP_EXCLUDE_PUBLIC:-1}"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
umask 077
install -d -o "$OWNER" -g "$OWNER" -m 0750 "$BACKUP_DIR"
tmpdir="$(mktemp -d "$BACKUP_DIR/.backup.XXXXXXXX")"
exec 9>"$BACKUP_DIR/.custom-backup.lock"
flock -n 9 || { echo BACKUP_BUSY >&2; exit 1; }
[ ! -e "$BACKUP_DIR/db-$stamp.dump" ] || exit 1
trap 'rm -rf "$tmpdir"' EXIT

echo "[$(date -u +%FT%TZ)] backing up database $DB_NAME"
docker exec "$DB_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc > "$tmpdir/db-$stamp.dump"
test -s "$tmpdir/db-$stamp.dump"
# 自定义格式必须能被 pg_restore 识别，避免写出一个损坏的“好备份”。
docker exec -i "$DB_CONTAINER" pg_restore --list < "$tmpdir/db-$stamp.dump" >/dev/null

echo "[$(date -u +%FT%TZ)] backing up uploads $UPLOADS_DIR"
# 已发表作品的正文、Word 核心件与公开图片已同步到公开仓库 content/articles，
# 服务器每日备份只保留未公开稿件与用户隐私文件，避免把公开内容再存一份。
exclude_file="$tmpdir/uploads-exclude.txt"
if [ "$EXCLUDE_PUBLIC" = "1" ]; then
  if ! docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -tA -F '/' -c "
      select 'core', s.tenant_id::text, s.id::text
      from submissions s join resources r on r.id = s.resource_id
      where s.status = 'accepted' and r.publication_status = 'published'
      union all
      select 'previews', s.tenant_id::text, s.resource_id::text
      from submissions s join resources r on r.id = s.resource_id
      where s.status = 'accepted' and r.publication_status = 'published'
        and s.resource_id is not null
    " 2>/dev/null | sed '/^$/d; s#^#./#' > "$exclude_file"; then
    echo "WARN: could not list public submissions; falling back to full uploads backup" >&2
    : > "$exclude_file"
  fi
else
  : > "$exclude_file"
fi
tar --exclude-from="$exclude_file" -czf "$tmpdir/uploads-$stamp.tar.gz" -C "$UPLOADS_DIR" .
gzip -t "$tmpdir/uploads-$stamp.tar.gz"

echo "[$(date -u +%FT%TZ)] backing up config (env / nginx / systemd / cron)"
cfg="$tmpdir/config-$stamp.tar.gz"
required=(
  www/wwwroot/rubbish.argjiemi.cn/.env
  www/server/panel/vhost/nginx/rubbish.argjiemi.cn.conf
  www/server/panel/vhost/nginx/00-rubbish-backend.conf
  etc/systemd/system/rubbish-app.service
  etc/systemd/system/rubbish-app-green.service
)
members=("${required[@]}")
for path in www/server/panel/vhost/nginx/rubbish-legacy-redirects.inc \
  etc/systemd/system/rubbish-app{,-green}.service.d \
  etc/cron.d/rubbish-{automation,backup} etc/rubbish-alert.conf opt/rubbish-app/{.active-slot,RELEASE}; do
  if [ -e "/$path" ]; then members+=("$path"); fi
done
tar -czf "$cfg" -C / "${members[@]}"
tar -tzf "$cfg" > "$tmpdir/members"
for path in "${required[@]}"; do grep -Fxq "$path" "$tmpdir/members"; done
helper=$(dirname "$0")/backup-set.py
[ -f "$helper" ] || helper=/usr/local/lib/rubbish-ops/backup-set.py
python3 "$helper" manifest "$tmpdir/db-$stamp.dump" > "$tmpdir/batch-$stamp.json"
if [ ! -e "$BACKUP_DIR/.manifest-from-dump" ]; then printf '%s\n' "$stamp" > "$BACKUP_DIR/.manifest-from-dump"; fi
chown "$OWNER:$OWNER" "$tmpdir"/{db-*,uploads-*,config-*,batch-*}
chmod 0640 "$tmpdir"/{db-*,uploads-*,batch-*}
chmod 0600 "$cfg"
# Rename on the backup filesystem and publish the verified manifest last.
for file in "config-$stamp.tar.gz" "uploads-$stamp.tar.gz" "db-$stamp.dump" "batch-$stamp.json"; do
  mv "$tmpdir/$file" "$BACKUP_DIR/$file"
done

# 服务器只保留最近几套完整批次；更久的历史在加密异地备份里。
while IFS= read -r b; do
  [ -n "$b" ] || continue
  old="${b#batch-}"
  old="${old%.json}"
  rm -f "$BACKUP_DIR/db-$old.dump" "$BACKUP_DIR/uploads-$old.tar.gz" "$BACKUP_DIR/config-$old.tar.gz" "$BACKUP_DIR/$b"
done < <(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'batch-*Z.json' -printf '%f\n' | sort -r | tail -n +$((KEEP_SETS + 1)))

find "$BACKUP_DIR" -maxdepth 1 -type f -name 'batch-*Z.json' -mtime "+$RETENTION_DAYS" -delete
# 只删自己的命名模式，且只删超过保留期的旧格式文件。
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'db-*.dump' -mtime "+$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'uploads-????????T??????Z.tar.gz' -mtime "+$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'config-????????T??????Z.tar.gz' -mtime "+$RETENTION_DAYS" -delete

echo "[$(date -u +%FT%TZ)] backup ok: db-$stamp.dump uploads-$stamp.tar.gz config-$stamp.tar.gz"
du -sh "$BACKUP_DIR"
