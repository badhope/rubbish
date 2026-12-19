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
OWNER="${RUBBISH_BACKUP_OWNER:-deploy}"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
umask 027
install -d -o "$OWNER" -g "$OWNER" -m 0750 "$BACKUP_DIR"
tmpdir="$(mktemp -d)"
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
if [ "${RUBBISH_BACKUP_EXCLUDE_PUBLIC:-1}" = "1" ]; then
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

install -o "$OWNER" -g "$OWNER" -m 0640 "$tmpdir/db-$stamp.dump" "$BACKUP_DIR/db-$stamp.dump"
install -o "$OWNER" -g "$OWNER" -m 0640 "$tmpdir/uploads-$stamp.tar.gz" "$BACKUP_DIR/uploads-$stamp.tar.gz"

# 只删自己的命名模式，且只删超过保留期的文件。
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'db-*.dump' -mtime "+$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'uploads-*.tar.gz' -mtime "+$RETENTION_DAYS" -delete

echo "[$(date -u +%FT%TZ)] backup ok: db-$stamp.dump uploads-$stamp.tar.gz"
du -sh "$BACKUP_DIR"
