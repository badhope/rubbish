# 部署

**[English](DEPLOY.md) · 简体中文**

仓库自带一套单机 Compose 部署：PostgreSQL、带前端静态文件的 FastAPI 服务，以及负责 HTTPS 的 Caddy。小型社区用 1 核 2G 的 VPS 就够。

## 当前公网服务器（systemd + Nginx）

线上不是下面的 Compose 栈，而是：

| 部件 | 路径 / 单元 |
|---|---|
| 应用 | 蓝槽 `/opt/rubbish-app`；绿槽 `/opt/rubbish-app-green` |
| 虚拟环境 | `/opt/rubbish-app/venvs/<版本>-<lock哈希>`（当前发布使用；旧的 `/opt/rubbish-app/.venv` 只作兜底） |
| 构建后的 SPA | `/opt/rubbish-app/slot-static` |
| 服务 | `rubbish-app.service`（蓝，8080）/ `rubbish-app-green.service`（绿，8081），由 nginx 映射决定 active |
| 环境变量 | `/www/wwwroot/rubbish.argjiemi.cn/.env` |
| Nginx 站点 | `/www/server/panel/vhost/nginx/rubbish.argjiemi.cn.conf` |
| 旧链接跳转 | `/www/server/panel/vhost/nginx/rubbish-legacy-redirects.inc`（仓库副本 `infra/nginx-legacy-redirects.inc`） |
| PostgreSQL | 容器 `rubbish-db-1` |

不要重新加入 `/review` 或 `/editor/*` 的跳转：它们是现役工作台路由，301 会让公网无法打开。线上 include 有改动时，同步更新 `infra/nginx-legacy-redirects.inc`。

## 发布：只用一个入口

线上发布统一走 `bash ops/release.sh`，不要再手工 rsync + `systemctl restart`。手工重启会在 2–5 秒内产生 502（nginx 日志里的 `connect() failed (111)` 就是它），也会和另一次发布互相覆盖。

脚本按顺序做这些事：

1. 本地 `flock` 拿发布锁；远端 `deploy-zero.sh` 里还有第二把锁，两个人或两个终端同时发，只会有一个成功。
2. 预检：工作区必须干净、HEAD 必须与 `origin/main` 一致、`alembic heads` 必须唯一、版本号不能低于线上。
3. 前端构建并自检：`index.html` 引用的每个 `/assets/*` 必须真实存在，缺一个就中止。
4. 静态发布走 `ops/deploy-static.sh`：`assets/` 只增不删。用户浏览器里可能还跑着上一版页面，删掉旧 hash 的 chunk 会让懒加载直接 404（表现为"点注册没反应"）。
5. 代码发布走 `ops/deploy-zero.sh`：装进空闲槽（蓝 8080 / 绿 8081），旧槽继续接客；迁移用 `RUBBISH_MIGRATE_DATABASE_URL` 跑；新槽 `/api/health` 版本对了才切 nginx；切完等 100 秒覆盖 keep-alive 再停旧槽。
6. 验证：health 版本、首页、新入口 chunk、sitemap、`/api/catalog/stats`，任一不过就报 `VERIFY_FAILED`。

失败与回滚：

- 迁移失败、新槽起不来、健康不对：脚本不切流，旧槽继续服务，线上无感。
- 已切流但验证不过：`bash ops/rollback.sh` 切回另一槽。回滚不做反向迁移，所以迁移必须是"只加不删"的向前兼容改动。
- 迁移确实要删列或改类型：拆两次发布，先 `ALEMBIC_PRE_TARGET=... bash ops/deploy-zero.sh`，旧槽排空后再跑 `ALEMBIC_POST_TARGET`，细节见脚本头部注释。

版本号用三段式，只增最后一位（`1.41.6` → `1.41.7`）；发布前改 `VERSION` 文件，脚本会拒绝倒退版本。

这台机器必须安装 `libreoffice-writer`、`fonts-noto-cjk`、`poppler-utils`：Word→PDF 下载依赖 `soffice`，缺它时文件端点会返回 500。后台“系统健康”会检查 `soffice`；缺失时 `document_export` 直接报 fail。

```bash
# 完整发布（构建 + 静态 + 蓝绿 + 验证）
bash ops/release.sh

# 只发后端（dist 已是最新）
bash ops/release.sh --skip-frontend

# 只做预检与构建，不碰线上
bash ops/release.sh --dry-run
```

`release.sh` 之前的老做法（手工换目录 + 重启）留作兜底，只在蓝绿单元损坏时使用；恢复后立刻回到单入口。

迁移在 `release.sh` 里自动跑，用的是 `.env` 的 `RUBBISH_MIGRATE_DATABASE_URL`（迁移角色），正常发布不用手工执行。手工兜底时注意：应用运行账号 `rubbish_app` 只有读写权限，执行 `ALTER TABLE` 会报 `must be owner of table`；`RUBBISH_DATABASE_URL` 指向它，不能直接拿来跑 Alembic。用 `.env` 里的 `POSTGRES_USER` / `POSTGRES_PASSWORD` 临时覆盖迁移 URL：

```bash
cd /opt/rubbish-app
set -a; . /www/wwwroot/rubbish.argjiemi.cn/.env; set +a
export RUBBISH_DATABASE_URL="postgresql+asyncpg://${POSTGRES_USER}:${POSTGRES_PASSWORD}@localhost:5432/${POSTGRES_DB}"
/opt/rubbish-app/venvs/1.41.7-*/bin/python -m alembic upgrade head
```

版本化 venv 里的 `alembic` 可执行文件如果 shebang 还指向旧构建路径，用 `python -m alembic`，不要直接执行脚本。

这台机器不要用 `ops/deploy.sh`：它是 Docker 静态热替换的参考脚本，实际生效的是上面的 systemd 流程。

## 准备

- 已安装 Docker Engine 和 Compose v2 的 Linux 服务器
- 一个域名，DNS `A` 记录指向服务器
- 80 和 443 端口可从公网访问

## 第一次部署

```bash
git clone https://github.com/badhope/si6.git
cd rubbish
cp .env.example .env
```

至少填写：

| 变量 | 含义 |
|---|---|
| `SITE_DOMAIN` | 对外域名，例如 `community.example.com` |
| `POSTGRES_PASSWORD` | PostgreSQL 容器密码 |
| `RUBBISH_SECRET_KEY` | JWT 签名密钥，32 位随机字节 |
| `RUBBISH_FERNET_KEY` | 加密 TOTP 密钥用的 Fernet key |
| `RUBBISH_ADMIN_PASSWORD` | 初始管理员密码，至少 12 位 |

生成密钥：

```bash
python -c "import secrets; print(secrets.token_hex(32))"
python -c "import secrets; print(secrets.token_urlsafe(24))"
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

启动：

```bash
docker compose up -d --build
docker compose ps
curl -fsS "https://${SITE_DOMAIN}/api/health"
```

`app` 容器会等 PostgreSQL 就绪，执行 `alembic upgrade head`，然后启动服务。Caddy 在第一次请求时申请证书。

## 行级安全

Compose 在 PostgreSQL 第一次初始化时会创建非超级用户角色 `rubbish_app`。应用用这个角色连库，`FORCE ROW LEVEL SECURITY` 才会真正生效。

如果数据库卷是旧部署留下的，初始化不会重跑。设置 `RUBBISH_APP_DB_PASSWORD`，并确认 `RUBBISH_DB_APP_USER=rubbish_app`；日志里出现 `rls_bypassed_by_superuser` 时，先修好角色再对外开放。

## 更新

```bash
git pull --ff-only
docker compose up -d --build
docker compose logs -f app
```

迁移会自动执行。涉及表结构变更的版本，发布前先做数据库备份。

### 零停机（蓝绿两槽）

生产是 systemd 双槽：`rubbish-app`（8080）与 `rubbish-app-green`（8081），
nginx 通过 `/www/server/panel/vhost/nginx/00-rubbish-backend.conf` 里的
`$rubbish_backend` 指向当前槽。发版：

```bash
bash ops/deploy-zero.sh
```

它把代码装进空闲槽、用共享 venv 跑迁移、起新槽并按 `/api/health` 验版本，
再切 nginx、等 8 秒、100 秒后才停旧槽（避开浏览器到 nginx 的 keep-alive）。
任何一步失败都留在旧槽，不切流。前端静态由 `ops/deploy.sh` 单独同步，
按请求从磁盘读，不需要重启后端。

后台导出的文件落在 `RUBBISH_JOB_DIR`，两个槽必须指向同一目录（当前
`/opt/rubbish-app/jobs`），否则切流后旧任务下载会 410。

迁移用 `RUBBISH_MIGRATE_DATABASE_URL`（rubbish_dba）跑，应用角色是
`rubbish_app`，新表默认不会带授权。服务器上已执行过：

```sql
ALTER DEFAULT PRIVILEGES FOR ROLE rubbish_dba IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO rubbish_app;
```

换库或换角色时要重做这一步，否则新表会报 `permission denied`。

## 备份

至少备份两样东西：

```bash
docker compose exec -T db pg_dump -U rubbish rubbish > db.sql
docker run --rm -v rubbish_uploads:/data -v "$PWD":/backup alpine \
  tar czf /backup/uploads.tar.gz -C /data .
```

放进任何共享位置之前都要加密。仓库里的快照使用 AES-256-CBC + PBKDF2，密钥只放在服务器和运维自己的密码库里，不进仓库。

## 日志与健康检查

```bash
docker compose logs -f app
docker compose logs -f caddy
curl -fsS "https://${SITE_DOMAIN}/api/health"
```

`/api/health` 返回版本和数据库状态；`/api/ready` 供编排系统做就绪探针。

## 邮件与单点登录

两者都是可选项，默认关闭。配置方式见 [docs/INTEGRATIONS.zh-CN.md](docs/INTEGRATIONS.zh-CN.md)。

## 不要做的事

- 不要把 `.env` 或备份密钥提交进仓库。
- 生产环境不要用 PostgreSQL 超级用户跑应用。
- 不要把 `/metrics` 直接暴露到公网。
- 不要把旧的期刊跳转规则加回 `Caddyfile`；现在的路由从 `/` 开始。
