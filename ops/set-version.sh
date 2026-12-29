#!/usr/bin/env bash
# 版本号只有一份事实来源：根目录 VERSION。其它 4 处（后端 __init__、pyproject、
# 前端 package.json / package-lock）由本脚本同步，避免漏改一处导致 health 报旧版本、
# 发布预检失败。
#
# 用法：bash ops/set-version.sh 1.37.5
set -euo pipefail
NEW="${1:?用法: bash ops/set-version.sh <x.y.z>}"
[[ "$NEW" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Invalid release version" >&2; exit 1; }
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"

echo "$NEW" > VERSION
python3 - "$NEW" <<'PY'
import json, re, sys
new = sys.argv[1]
old = None

# 后端 app/__init__.py
p = "apps/backend/app/__init__.py"
s = open(p, encoding="utf-8").read()
m = re.search(r'__version__\s*=\s*"([^"]+)"', s)
old = m.group(1) if m else None
s = re.sub(r'__version__\s*=\s*"[^"]+"', f'__version__ = "{new}"', s, count=1)
open(p, "w", encoding="utf-8").write(s)

# 后端 pyproject.toml
p = "apps/backend/pyproject.toml"
s = open(p, encoding="utf-8").read()
s = re.sub(r'^version\s*=\s*"[^"]+"', f'version = "{new}"', s, count=1, flags=re.M)
open(p, "w", encoding="utf-8").write(s)

# Only update the local project entry, keeping all resolved dependencies pinned.
p = "apps/backend/uv.lock"
s = open(p, encoding="utf-8").read()
s, n = re.subn(r'(?m)^(name = "si6-backend"\nversion = ")[^"]+', lambda m: m[1] + new, s)
if n != 1:
    sys.exit("Expected one si6-backend package in uv.lock")
open(p, "w", encoding="utf-8").write(s)

# 前端 package.json
p = "apps/frontend/package.json"
s = open(p, encoding="utf-8").read()
s = re.sub(r'"version":\s*"[^"]+"', f'"version": "{new}"', s, count=1)
open(p, "w", encoding="utf-8").write(s)

# 前端 package-lock.json：只改前两处（根与 packages[""]），保持其余格式不动
p = "apps/frontend/package-lock.json"
s = open(p, encoding="utf-8").read()
s, n = re.subn(r'"version":\s*"[^"]+"', f'"version": "{new}"', s, count=2)
if n < 2:
    print("WARN: package-lock.json 只替换到", n, "处，请检查结构")
open(p, "w", encoding="utf-8").write(s)

print(f"版本 {old} → {new} 已同步到 6 处")
PY
