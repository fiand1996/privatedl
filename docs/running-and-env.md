# Running PrivateDL & Environment Reference

Complete guide for running **PrivateDL** in production (Docker) and local development, plus a reference for all environment variables.

---

## 1. Running with Docker (Production)

PrivateDL ships a multi-arch (`amd64` / `arm64`) Docker image that bundles the Web UI, API server, `yt-dlp`, `gallery-dl`, `ffmpeg`, and `pysocks`.

### Quick Start

```bash
# Optional: set a strong JWT secret before starting
export JWT_SECRET="$(openssl rand -hex 32)"

docker compose up -d
```

Default endpoints:

- **Web UI & API**: `http://localhost:3312`
- **Health Check**: `http://localhost:3312/api/v1/health`

### Persistent Data

Mount `/app/data` to persist:

- `/app/data/app.db` — SQLite database (WAL files alongside it)
- `/app/data/downloads/<userId>/` — Per-user downloaded media, `.privatedl-archive.txt`, and `.privatedl-thumbs/`
- `/app/data/backups/` — SQLite database backups

> [!IMPORTANT]
> Always set a strong, persistent `JWT_SECRET` in production. Changing `JWT_SECRET` invalidates existing sessions and encrypted site credentials.

---

## 2. Running Locally (Development)

### Prerequisites

- **Node.js** `>= 24.20.0`
- **pnpm** `12.x` (`corepack enable`)
- **Redis** `7+` (provided via `docker-compose.dev.yml`)
- **CLI binaries** in `PATH` (or configured via `.env`):
  - `yt-dlp`
  - `gallery-dl`
  - `ffmpeg`
  - `curl` (used for proxy connectivity health checks)
- **Flutter SDK** (`Dart ^3.14.0`) — only needed if developing `apps/mobile`

### Start Dev Servers

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Create API environment file
cp apps/api/.env.example apps/api/.env

# 3. Start Redis
docker compose -f docker-compose.dev.yml up -d

# 4. Run API (port 3312) and Web UI (port 5173)
pnpm dev
```

Development endpoints:

- **Web UI**: `http://localhost:5173`
- **API**: `http://localhost:3312/api/v1`
- **OpenAPI / Swagger UI**: `http://localhost:3312/api/docs`

### Running Mobile Client

See [apps/mobile/README.md](../apps/mobile/README.md) for Flutter setup, or run directly from the repo root:

```bash
pnpm mobile:get
pnpm mobile:run
```

---

## 3. Common Commands

### Build, Lint & Test

```bash
# Full Web + API + Contracts verification
pnpm --filter @repo/contracts build && pnpm lint && pnpm --filter web build && pnpm --filter api build && pnpm --filter api test

# Mobile static analysis & widget tests
pnpm mobile:analyze && pnpm mobile:test
```

### Database Migrations

Migrations in `apps/api/drizzle/` run automatically when the API boots. When modifying Drizzle schemas under `apps/api/src/features/*/schema/`, generate a new migration with:

```bash
pnpm --filter api db:generate --name <migration_name>
```

> [!NOTE]
> Never edit or delete already-committed SQL migrations. Always review newly generated SQL files before committing to verify existing rows migrate cleanly.

---

## 4. Environment Variables Reference

The API loads environment variables from the process environment first, then falls back to `.env` (`apps/api/.env` in development; `/app/.env` or `/app/data/.env` in production).

### Core Server & Storage

| Variable        | Default                     | Description                                                                     |
| :-------------- | :-------------------------- | :------------------------------------------------------------------------------ |
| `NODE_ENV`      | `development`               | Runtime mode (`development` or `production`).                                   |
| `PORT`          | `3312`                      | HTTP port the API (and bundled Web UI in production) listens on.                |
| `DATABASE_URL`  | `./data/app.db`             | Path to the SQLite database file (relative to `apps/api` or absolute).          |
| `DOWNLOADS_DIR` | `./data/downloads`          | Root directory for per-user download storage (`<DOWNLOADS_DIR>/<userId>/`).     |
| `DATA_DIR`      | Derived from `DATABASE_URL` | Optional override for the base data directory (used for backups, etc.).         |
| `WEB_DIST_DIR`  | Auto-detected               | Path to compiled `apps/web/dist` static assets served by Express in production. |

### Security & Networking

| Variable         | Default                                         | Description                                                                                                                                      |
| :--------------- | :---------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| `JWT_SECRET`     | `dev_secret_jwt_change_in_production_key_12345` | Secret key for signing JWTs and deriving credential encryption keys. **Must be changed in production.** (`AUTH_SECRET` is accepted as an alias.) |
| `CORS_ORIGIN`    | `*`                                             | Allowed CORS origin (`*` reflects the request origin with credentials enabled).                                                                  |
| `ENABLE_SWAGGER` | `true` in dev, `false` in prod                  | Enables `/api/docs` and `/api/openapi.json` OpenAPI routes (`true`/`false`/`1`/`0`).                                                             |

### Queue (Redis / BullMQ)

| Variable        | Default                                    | Description                                                                          |
| :-------------- | :----------------------------------------- | :----------------------------------------------------------------------------------- |
| `REDIS_URL`     | `redis://127.0.0.1:6379`                   | Redis connection URL used by BullMQ queues and the download worker.                  |
| `REDIS_FAMILY`  | `4`                                        | IP family for Redis DNS resolution (`4` for IPv4, `6` for IPv6, `0` for dual-stack). |
| `BULLMQ_PREFIX` | `privatedl` (prod) / `privatedl-dev` (dev) | Redis key prefix for BullMQ queues.                                                  |

### Downloader & Media Binaries

| Variable        | Default      | Description                                                                                   |
| :-------------- | :----------- | :-------------------------------------------------------------------------------------------- |
| `YTDLP_BIN`     | `yt-dlp`     | Command name or absolute path to the `yt-dlp` binary.                                         |
| `GALLERYDL_BIN` | `gallery-dl` | Command name or absolute path to the `gallery-dl` binary.                                     |
| `FFMPEG_BIN`    | `ffmpeg`     | Command name or absolute path to the `ffmpeg` binary (`FFMPEG_PATH` is accepted as an alias). |

---

## 5. Health Check & Troubleshooting

- **Check API & Binary Status**: `GET http://localhost:3312/api/v1/health` returns database status, Redis status, and availability/versions of `yt-dlp`, `gallery-dl`, and `ffmpeg` (admin queue counts are available at `GET /api/v1/health/jobs`).
- **Redis Offline**: If Redis is unreachable on startup, the HTTP API still boots for browsing files and settings, while download queueing/workers wait until Redis is available.
- **First Account**: The first user registered on a fresh instance automatically becomes `admin` and closes public self-registration (additional users can be created from **Admin → User Accounts** or via OIDC/SSO).
