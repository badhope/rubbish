#!/usr/bin/env bash
# 统一出口：把一条文本推到配置好的 webhook 上。
# 没有 webhook 时只写 journal（logger），不假装发出去了。
#   /etc/rubbish-alert.conf: WEBHOOK_KIND=wecom|feishu|dingtalk|raw  WEBHOOK_URL=https://...
set -uo pipefail

CONF="${CONF:-/etc/rubbish-alert.conf}"
[ -f "$CONF" ] && . "$CONF"

MSG="${1:-}"
[ -n "$MSG" ] || { echo "usage: rubbish-notify.sh <text>" >&2; exit 2; }

logger -p user.notice -t rubbish-alert "$MSG" 2>/dev/null || true

# 未配 webhook 时，告警正文仍要落盘，否则只有 journal，人翻不到。
ALERT_LOG="${ALERT_LOG:-/var/log/rubbish-alerts.log}"
if [ -z "${WEBHOOK_URL:-}" ]; then
  printf '[%s] %s\n' "$(date -Is)" "$MSG" >> "$ALERT_LOG" 2>/dev/null || true
  echo "未配置 WEBHOOK_URL，已写入 $ALERT_LOG 与 journal" >&2
  exit 0
fi

# JSON 里必须转义引号和换行，用小段 python 生成，避免手拼坏。
payload=$(python3 - "$WEBHOOK_KIND" "$MSG" <<'PY'
import json, sys
kind, msg = sys.argv[1], sys.argv[2]
if kind == "feishu":
    print(json.dumps({"msg_type": "text", "content": {"text": msg}}))
elif kind == "dingtalk":
    print(json.dumps({"msgtype": "text", "text": {"content": msg}}))
elif kind == "raw":
    print(json.dumps({"text": msg}))
else:
    print(json.dumps({"msgtype": "text", "text": {"content": msg}}))
PY
) || { echo "payload 生成失败" >&2; exit 4; }

code=$(curl -sS -m 10 -o /tmp/rubbish-notify.out -w '%{http_code}' \
  -H 'Content-Type: application/json' -d "$payload" "$WEBHOOK_URL" 2>/dev/null)
echo "webhook http=$code body=$(head -c 200 /tmp/rubbish-notify.out 2>/dev/null)"
[ "$code" = "200" ]
