#!/usr/bin/env bash
# DKIM 落地：应用侧已有签名器（app/core/dkim.py），私钥在服务器
# /etc/rubbish-dkim/app1.key，缺的只有两件事——DNS 的 TXT 记录、.env 的开关。
# 本脚本把公钥导出来、打印出可直接粘贴的 DNS 记录，并在 DNS 生效后自动打开开关。
#
# 用法：
#   bash ops/dkim-setup.sh            # 打印 DNS 记录并检查是否生效
#   bash ops/dkim-setup.sh --write    # DNS 已生效时，写 .env（不重启，交给 release）
set -euo pipefail

ops_dir=$(cd "$(dirname "$0")" && pwd)
. "$ops_dir/resolve-host.sh"
KEY="${KEY:-/etc/rubbish-dkim/app1.key}"
SELECTOR="${SELECTOR:-app1}"
DOMAIN="${DOMAIN:-rubbishasci.cn}"

PUB=$(ssh "$HOST" "openssl rsa -in $KEY -pubout 2>/dev/null | grep -v '^-----' | tr -d '\n'")
[ -n "$PUB" ] || { echo "读不到私钥 $KEY"; exit 1; }

cat <<EOF
在 DNSPod 添加一条 TXT：
  主机记录：${SELECTOR}._domainkey
  记录值：  v=DKIM1; k=rsa; p=${PUB}

加完等 5–10 分钟，验证：
  dig +short TXT ${SELECTOR}._domainkey.${DOMAIN}
EOF

if dig +short TXT "${SELECTOR}._domainkey.${DOMAIN}" 2>/dev/null | grep -q "v=DKIM1"; then
  echo "DNS 已生效。"
  if [ "${1:-}" = "--write" ]; then
    ssh "$HOST" "SELECTOR='$SELECTOR' KEY='$KEY' bash -s" <<'REMOTE'
f=/www/wwwroot/rubbish.argjiemi.cn/.env
if grep -q '^RUBBISH_EMAIL_DKIM_ENABLED=' "$f"; then
  sed -i 's|^RUBBISH_EMAIL_DKIM_ENABLED=.*|RUBBISH_EMAIL_DKIM_ENABLED=true|' "$f"
else
  printf '\nRUBBISH_EMAIL_DKIM_ENABLED=true\nRUBBISH_EMAIL_DKIM_SELECTOR=%s\nRUBBISH_EMAIL_DKIM_PRIVATE_KEY_PATH=%s\n' "$SELECTOR" "$KEY" >> "$f"
fi
grep -E 'RUBBISH_EMAIL_DKIM' "$f"
REMOTE
    echo "已写入 .env。执行 bash ops/release.sh --skip-frontend 让配置生效。"
  else
    echo "确认无误后加 --write 写入 .env。"
  fi
else
  echo "DNS 尚未生效：先加 TXT，再重跑本脚本。"
fi
