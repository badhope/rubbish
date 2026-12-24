#!/usr/bin/env bash
# 健康检查 + 告警包装。
# 每 5 分钟由 cron 调用：先跑既有 site-health.sh，非 0 时才告警，
# 并在连续失败 3 次后才发第一条，避免一次抖动刷屏。
# 同时检查 TLS 证书剩余天数，到期前 30 天开始每天提醒一次。
set -uo pipefail

HEALTH=/usr/local/lib/rubbish-ops/site-health.sh
NOTIFY=/usr/local/lib/rubbish-ops/rubbish-notify.sh
STATE=/var/lib/rubbish-health-state
mkdir -p "$STATE"

# 1) 站点健康
"$HEALTH" >>/var/log/rubbish-health.log 2>&1
rc=$?

count_file="$STATE/fail-count"
last_alert="$STATE/last-alert"
count=$(cat "$count_file" 2>/dev/null || echo 0)

if [ "$rc" -ne 0 ]; then
  count=$((count + 1))
  echo "$count" >"$count_file"
  # 连续 3 次（15 分钟）还红，才认为不是抖动
  if [ "$count" -ge 3 ]; then
    now=$(date +%s)
    prev=$(cat "$last_alert" 2>/dev/null || echo 0)
    # 同一轮故障只提醒一次；恢复后重置
    if [ $((now - prev)) -gt 3600 ]; then
      detail=$(tail -n 3 /var/log/rubbish-health.log | tr '\n' ' ')
      "$NOTIFY" "【Rubbish】站点健康检查连续 ${count} 次失败：${detail}" >/dev/null 2>>/var/log/rubbish-alert.log
      echo "$now" >"$last_alert"
    fi
  fi
else
  if [ "$count" -gt 0 ]; then
    echo 0 >"$count_file"
    rm -f "$last_alert"
    "$NOTIFY" "【Rubbish】站点已恢复（之前连续失败 ${count} 次）" >/dev/null 2>>/var/log/rubbish-alert.log || true
  fi
fi

# 2) 证书到期检查：剩 30 天内，每天最多提醒一次
CERT_LIST="/www/server/panel/vhost/cert/rubbish.argjiemi.cn/fullchain.pem /www/server/panel/vhost/cert/argjiemi.cn/fullchain.pem"
for CERT in $CERT_LIST; do [ -r "$CERT" ] || continue;
  days=$(python3 - "$CERT" <<'PY'
import ssl, sys, datetime
pem = sys.argv[1]
end = ssl.cert_time_to_seconds(__import__("subprocess").check_output(
    ["openssl", "x509", "-in", pem, "-noout", "-enddate"]).decode().split("=", 1)[1].strip())
left = (datetime.datetime.fromtimestamp(end, datetime.timezone.utc) - datetime.datetime.now(datetime.timezone.utc)).days
print(left)
PY
) || days=""
  if [ -n "$days" ] && [ "$days" -lt 30 ]; then
    stamp="$STATE/cert-alert-$(date +%Y%m%d)"
    if [ ! -f "$stamp" ]; then
      "$NOTIFY" "【Rubbish】TLS 证书只剩 ${days} 天，检查宝塔 acme 续签" >/dev/null 2>>/var/log/rubbish-alert.log || true
      touch "$stamp"
    fi
  fi
done

# 3) 5xx 突增检测：最近 300 条请求里 5xx >=5 就告警，1 小时最多一次
LOG=/www/wwwlogs/rubbish.argjiemi.cn.log
if [ -r "$LOG" ]; then
  read -r total err <<< "$(tail -n 300 "$LOG" | awk '$9 ~ /^[0-9]+$/ {t++; if ($9>=500) e++} END {print t+0, e+0}')"
  if [ "${err:-0}" -ge 5 ]; then
    now5=$(date +%s); prev5=$(cat "$STATE/last-5xx-alert" 2>/dev/null || echo 0)
    if [ $((now5 - prev5)) -gt 3600 ]; then
      top=$(tail -n 300 "$LOG" | awk '$9>=500 {print $7}' | sort | uniq -c | sort -rn | head -3 | tr '\n' ';')
      "$NOTIFY" "【Rubbish】最近 300 请求出现 ${err} 个 5xx（共 ${total}）：${top}" >/dev/null 2>>/var/log/rubbish-alert.log || true
      echo "$now5" > "$STATE/last-5xx-alert"
    fi
  fi
fi

exit "$rc"
