# Deployment

**English · [简体中文](DEPLOY.zh-CN.md)**

The repository ships a single-server Compose stack: PostgreSQL, the FastAPI app with the built frontend, and Caddy for TLS. A 1 vCPU / 2 GB VPS is enough for a small community.

## Current public server (systemd + Nginx)

The live host is not the Compose stack below. It runs:

| Piece | Path / unit |
|---|---|
| Application | blue `/opt/rubbish-app`; green `/opt/rubbish-app-green` |
| Virtualenv | `/opt/rubbish-app/venvs/<version>-<lock-hash>` (used by the current release; the older `/opt/rubbish-app/.venv` is fallback only) |
| Built SPA | `/opt/rubbish-app/slot-static` |
| Service | `rubbish-app.service` (blue, 8080) / `rubbish-app-green.service` (green, 8081); the nginx map decides the active slot |
| Environment | `/www/wwwroot/rubbish.argjiemi.cn/.env` |
| Nginx vhost | `/www/server/panel/vhost/nginx/rubbish.argjiemi.cn.conf` |
| Legacy redirects | `/www/server/panel/vhost/nginx/rubbish-legacy-redirects.inc`; repo copy in `infra/nginx-legacy-redirects.inc` |
| PostgreSQL | container `rubbish-db-1` |

Do not re-add redirects for `/review` or `/editor/*`: those are live workbench routes, and a 301 makes them unreachable from the public domain. Update `infra/nginx-legacy-redirects.inc` whenever the live include changes.

## Releases go through one entry point

Use `bash ops/release.sh`. Do not rsync the static directory and `systemctl restart rubbish-app` by hand: a restart leaves a 2–5 second window of 502s (`connect() failed (111)` in the nginx error log) and concurrent releases overwrite each other.

What the script does, in order:

1. Takes a local `flock`; `deploy-zero.sh` takes a second one on the server. Two releases at once means one of them exits.
2. Preflight: clean worktree, HEAD equal to `origin/main`, a single alembic head, version identical in all five files, version never goes backwards.
3. Builds the frontend and verifies every `/assets/*` referenced by `index.html` exists.
4. Publishes static assets through `deploy-static.sh`: `assets/` is append-only. Old hashes stay because a browser may still be running the previous page.
5. Publishes the backend through `deploy-zero.sh`: new code lands in the idle slot (blue 8080 / green 8081), the old slot keeps serving, migrations run with `RUBBISH_MIGRATE_DATABASE_URL`, nginx switches only after the new slot reports the right version, the old slot stops 100 seconds later (keep-alive is 75s).
6. Verifies health version, home page, new entry chunk, sitemap and `/api/catalog/stats`.

Failure handling:

- Migration, start or health failure: traffic never switches, the old slot keeps serving.
- Switch succeeded but verification failed: `bash ops/rollback.sh` moves traffic back. There is no reverse migration, so migrations must stay additive.
- A migration that really drops a column: split it into `ALEMBIC_PRE_TARGET` and `ALEMBIC_POST_TARGET` phases (see the header of `deploy-zero.sh`).

Version numbers are `x.y.z`; for a patch release, only the last part moves. Change them with `bash ops/set-version.sh 1.41.7`, which writes `VERSION`, `__init__.py`, `pyproject.toml`, `package.json` and `package-lock.json` together.

This host must have `libreoffice-writer`, `fonts-noto-cjk`, and `poppler-utils`: Word→PDF downloads use `soffice`, and without it the file endpoint returns 500. Admin system health checks `soffice`; `document_export` reports fail when it is missing.

```bash
# full release (build + static + blue-green + verification)
bash ops/release.sh

# backend only (dist is already current)
bash ops/release.sh --skip-frontend

# preflight and build only, touches nothing
bash ops/release.sh --dry-run
```

The manual "swap static + restart" procedure is a fallback for a broken blue-green unit only; return to `release.sh` as soon as it is fixed.

Do not use `ops/deploy.sh` on this host: it is the deprecated "swap + restart" script. `ops/release.sh` is the only supported entry point.

## Requirements

- Linux with Docker Engine and Compose v2
- A domain whose DNS `A` record points at the server
- Ports 80 and 443 reachable

## Mainland access gate

The backend can put a password gate in front of visitors whose public IP is
inside the bundled mainland-China CIDR snapshot
(`apps/backend/app/data/mainland_cn_ip_ranges.txt`). It wraps every page, API
and static asset, so the site shell is never sent before the password is
verified.

Enable it in the live service environment:

```dotenv
# 全站登录墙：访客只能看到封面和登录/注册；业务 API 一律要求登录。
RUBBISH_AUTH_WALL_ENABLED=true
# 大陆密码闸门已由全站登录墙替代，保持关闭。
RUBBISH_MAINLAND_GATE_ENABLED=false
# 如临时重新启用大陆闸门，再补以下三项：
# RUBBISH_MAINLAND_GATE_PASSWORD=<at least 7 characters>
# RUBBISH_MAINLAND_GATE_COOKIE_DAYS=7
# RUBBISH_MAINLAND_GATE_GROUP=1084870548
# Nginx / Caddy is one hop in front of the app.
RUBBISH_TRUSTED_PROXIES_COUNT=1
```

The live Nginx vhost must pass the client address:

```nginx
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-Proto $scheme;
```

After a restart, check `/api/health` and `/gate`. A correct password sets the
`rubbish_mainland_gate` HttpOnly cookie; a wrong password is rate-limited.
The CIDR list is a snapshot, not a legal boundary. Refresh it periodically
from the public CN zone at `https://www.ipdeny.com/ipblocks/data/countries/cn.zone`
and `https://www.ipdeny.com/ipv6/ipaddresses/blocks/cn.zone`. Do not treat IP
geolocation as a substitute for local compliance advice.

## First deployment

```bash
git clone https://github.com/badhope/si6.git
cd rubbish
cp .env.example .env
```

Fill in at least:

| Variable | What it is |
|---|---|
| `SITE_DOMAIN` | Public hostname, for example `community.example.com` |
| `POSTGRES_PASSWORD` | Password for the PostgreSQL container |
| `RUBBISH_SECRET_KEY` | JWT signing key, 32 random bytes |
| `RUBBISH_FERNET_KEY` | Fernet key used to encrypt TOTP secrets |
| `RUBBISH_ADMIN_PASSWORD` | Bootstrap administrator password, at least 12 characters |

Generate the secrets:

```bash
python -c "import secrets; print(secrets.token_hex(32))"
python -c "import secrets; print(secrets.token_urlsafe(24))"
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Start the stack:

```bash
docker compose up -d --build
docker compose ps
curl -fsS "https://${SITE_DOMAIN}/api/health"
```

The `app` container waits for PostgreSQL, runs `alembic upgrade head`, then starts the server. Caddy obtains a certificate on the first request.

## Row-level security

The Compose stack creates a non-superuser database role, `rubbish_app`, during the first PostgreSQL initialization. The app connects with that role, so `FORCE ROW LEVEL SECURITY` actually applies.

If the database volume already exists from an older deployment, initialization does not run again. Set `RUBBISH_APP_DB_PASSWORD` and `RUBBISH_DB_APP_USER=rubbish_app` is the intended state; if the log warns `rls_bypassed_by_superuser`, fix the role before exposing the site.

## Updating

```bash
git pull --ff-only
docker compose up -d --build
docker compose logs -f app
```

Migrations run automatically. Take a database backup before a release that changes the schema.

## Backup

At minimum, back up two things:

```bash
docker compose exec -T db pg_dump -U rubbish rubbish > db.sql
docker run --rm -v rubbish_uploads:/data -v "$PWD":/backup alpine \
  tar czf /backup/uploads.tar.gz -C /data .
```

Encrypt both before storing them anywhere shared. The repository snapshot uses AES-256-CBC with PBKDF2; the key is kept outside the repository, on the server and in the operator's local password store.

## Logs and health

```bash
docker compose logs -f app
docker compose logs -f caddy
curl -fsS "https://${SITE_DOMAIN}/api/health"
```

`/api/health` returns the app version and database status. `/api/ready` is the readiness probe used by orchestration.

## Email and SSO

Both are optional and off by default. See [docs/integrations.md](docs/integrations.md) for SMTP and OIDC.

## What not to do

- Do not commit `.env` or the backup encryption key.
- Do not run the app as the PostgreSQL superuser in production.
- Do not expose `/metrics` without a private network or authentication.
- Do not copy old journal redirects back into `Caddyfile`; the current route set starts at `/`.
