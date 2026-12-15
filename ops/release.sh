#!/usr/bin/env bash
# 唯一发布入口：本地锁 → 预检 → 前端构建校验 → 暂存静态与后端 → 蓝绿成对切换 → 上线验证
#
# 存在的意义是解决「一边开发一边上线」的冲突：
#   - 本地 flock：同一台机器不会有两个发布同时跑
#   - 远端 flock（deploy-zero.sh 内）：两个终端/两个人也不会互踩同一个槽
#   - 预检：工作区不干净、HEAD 没推到 main、迁移多 head、版本倒退，一律不发
#   - 静态：assets 只增不删（旧页面懒加载的旧 hash 不会 404）
#   - 代码：蓝绿切流，不 restart 主进程，发布期间不产生 502
#   - 验证：health 版本、首页、新入口 chunk、sitemap、核心 API，任一失败即恢复上一槽
#
# 用法：
#   bash ops/release.sh              # 完整发布
#   bash ops/release.sh --skip-frontend   # 只发后端（前端 dist 已是最新）
#   bash ops/release.sh --dry-run    # 只做预检与构建，不碰线上
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
HOST="${HOST:-root@103.116.247.174}"
SITE="${SITE:-https://rubbish.argjiemi.cn}"
LOCK="${RELEASE_LOCK:-/tmp/rubbish-release.lock}"
SKIP_FE=0
DRY=0
for a in "$@"; do
  case "$a" in
    --skip-frontend) SKIP_FE=1 ;;
    --dry-run) DRY=1 ;;
    *) echo "未知参数: $a"; exit 1 ;;
  esac
done

# 0) 并发锁：拿不到锁说明另一次发布正在进行，直接退出（不排队，避免两个版本交叉）
exec 9>"$LOCK"
flock -n 9 || { echo "RELEASE_BUSY：另一个发布正在进行，本次退出"; exit 1; }

VERSION=$(cat VERSION)
COMMIT=$(git rev-parse --short HEAD)
echo "== 发布 $VERSION @ $COMMIT =="

# 1) 预检
[ -z "$(git status --porcelain)" ] || { echo "WORKTREE_DIRTY：工作区有未提交改动，先提交再发"; exit 1; }
# 版本一致性交给 scripts/check-version.sh（CI 也跑它），避免两套判断逻辑各说各话
bash scripts/check-version.sh >/tmp/rubbish-version-check.txt 2>&1 \
  || { cat /tmp/rubbish-version-check.txt; echo "先跑 bash ops/set-version.sh $VERSION"; exit 1; }
sed -n '1,2p' /tmp/rubbish-version-check.txt | sed 's/^/   /'
git fetch -q origin main:refs/remotes/origin/main 2>/dev/null || git fetch -q origin main 2>/dev/null || true
REMOTE_HEAD=$(git ls-remote origin refs/heads/main 2>/dev/null | cut -f1 || true)
[ "$REMOTE_HEAD" = "$(git rev-parse HEAD)" ] \
  || { echo "NOT_PUSHED：HEAD $(git rev-parse --short HEAD) 不等于 origin/main ${REMOTE_HEAD:0:8}，先把三端推齐"; exit 1; }

( cd apps/backend && uv run --no-sync alembic heads >/tmp/rubbish-heads.txt 2>/dev/null )
HEADS=$(grep -c '(head)' /tmp/rubbish-heads.txt || true)
[ "$HEADS" -eq 1 ] || { echo "MULTI_HEAD：alembic 有 $HEADS 个 head，先合并迁移"; exit 1; }

ONLINE=$(ssh "$HOST" "grep -oP 'version=\K.*' /opt/rubbish-app/RELEASE 2>/dev/null" || echo 0)
python3 - "$ONLINE" "$VERSION" <<'PY'
import sys
def t(v):
    try: return tuple(int(x) for x in v.strip().split('.'))
    except Exception: return (0,)
o, n = t(sys.argv[1]), t(sys.argv[2])
if n < o:
    print(f"VERSION_BACKWARD：线上 {sys.argv[1]} > 本地 {sys.argv[2]}，版本号只能往前"); sys.exit(1)
PY
echo "   线上版本 $ONLINE → $VERSION，迁移 head 唯一"

# 2) 前端构建 + 产物自检：index.html 引用的每个 /assets/* 必须真实存在
if [ "$SKIP_FE" -eq 0 ]; then
  echo "== 构建前端 =="
  ( cd apps/frontend && npm run build )
fi
DIST="${RELEASE_DIST:-$ROOT/apps/frontend/dist}"
[ -f "$DIST/index.html" ] || { echo "NO_DIST：$DIST/index.html 不存在"; exit 1; }
# Ordinary web releases copy previously published assets and require no Android SDK.
for apk in "$DIST"/assets/android/*.apk; do
  [ -e "$apk" ] || continue
  python3 "$ROOT/ops/verify-android-apk.py" "$apk"
done
python3 "$ROOT/tools/rubbish-cli/build.py" "$DIST/assets/cli" --archive-only
mkdir -p "$DIST/assets/mcp"
cp "$ROOT/tools/rubbish-mcp/server.py" "$DIST/assets/mcp/rubbish-mcp.py"
mkdir -p "$DIST/assets/skills"
rm -rf "$DIST/assets/skills/rubbish-research"
cp -R "$ROOT/tools/rubbish-skill" "$DIST/assets/skills/rubbish-research"
python3 - "$ROOT/tools/rubbish-skill" "$DIST/assets/skills/rubbish-research.zip" <<'PY'
import os, sys, zipfile
src, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
    for base, _dirs, files in os.walk(src):
        for name in sorted(files):
            if name.endswith(".pyc") or "__pycache__" in base:
                continue
            path = os.path.join(base, name)
            zf.write(path, os.path.join("rubbish-research", os.path.relpath(path, src)))
PY
python3 - "$DIST" <<'PY'
import os, re, sys
d = sys.argv[1]
html = open(os.path.join(d, "index.html"), encoding="utf-8").read()
refs = re.findall(r'/assets/([^"\'?>]+)', html)
missing = [r for r in refs if not os.path.exists(os.path.join(d, "assets", r))]
if missing:
    print("MISSING_ASSETS：index.html 引用了不存在的文件", missing); sys.exit(1)
print(f"   入口资源自检通过（{len(refs)} 个）")
PY

if [ "$DRY" -eq 1 ]; then
  echo "DRY_RUN：预检与构建通过，未发布"
  exit 0
fi

# The remote deploy lock covers staging, verification, promotion and release metadata.
HOST="$HOST" SITE="$SITE" STATIC_DIST="$DIST" bash ops/deploy-zero.sh
