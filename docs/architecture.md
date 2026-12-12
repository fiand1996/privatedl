# PrivateDL Architecture

This document describes the high-level architecture, data flow, and core design decisions behind **PrivateDL**.

---

## 1. System Overview

PrivateDL is a single-container-friendly, self-hosted media downloader and personal file manager built around native CLI execution of **`yt-dlp`** and **`gallery-dl`**.

```mermaid
flowchart LR
    Web["Web UI (React 19)"] -->|"REST + SSE"| API["API Server (Express 5)"]
    Mobile["Mobile App (Flutter)"] -->|"REST + SSE"| API
    API -->|"Drizzle ORM"| SQLite[("SQLite (WAL)")]
    API -->|"Enqueue Jobs"| Redis[("Redis / BullMQ")]
    Redis -->|"Download Worker"| Worker["CLI Worker"]
    Scheduler["Watch Scheduler"] -->|"Trigger Watches"| API
    Worker -->|"spawn(args)"| YTDLP["yt-dlp"]
    Worker -->|"spawn(args)"| GDL["gallery-dl"]
    YTDLP -->|"Write Media"| FS[("Per-User Storage\n<DOWNLOADS_DIR>/<userId>/")]
    GDL -->|"Write Media"| FS
    API -->|"Browse / Stream / Zip / ffmpeg Thumbs"| FS
    Worker -->|"Progress + Logs (SSE)"| API
```

---

## 2. Monorepo Structure

| Path | Responsibility |
| :--- | :--- |
| `apps/api` | Express 5 REST API, SSE event hub, Drizzle ORM + SQLite database, BullMQ download worker, Watch scheduler, pure-filesystem File Manager, and OpenAPI 3.1 docs. |
| `apps/web` | React 19 + Vite + Tailwind CSS v4 single-page web application (served statically by `apps/api` in production). |
| `apps/mobile` | Standalone Flutter Android/iOS client (`dev.privatedl.mobile`), isolated from `pnpm` workspaces and Docker app builds. |
| `packages/contracts` | Shared TypeScript enums, tuple arrays, and DTO interfaces consumed by both `apps/api` and `apps/web`. |
| `packages/eslint-config` | Shared ESLint configuration across TypeScript workspaces. |
| `packages/typescript-config` | Shared `tsconfig` presets. |

---

## 3. Native CLI Download Pipeline

PrivateDL **never** extracts raw stream URLs to feed into a custom HTTP downloader. Instead, the BullMQ worker (`apps/api/src/features/downloads/workers/download.worker.ts`) spawns `yt-dlp` and `gallery-dl` directly via `child_process.spawn` with array arguments:

1. **Job Enqueue**: `POST /api/v1/downloads` inserts a `download_jobs` row (`queued`) and pushes a job to BullMQ (`download-processing-queue`).
2. **Engine Selection**: In `auto` mode, `chooseEngineOrder()` prefers `gallery-dl` for gallery/image hosts and `yt-dlp` otherwise, falling back to the alternate binary when the first reports an unsupported URL.
3. **Per-User Site Profiles & Proxy Injection**:
   - `SiteProfileService.resolveForDownload(userId, url)` resolves per-domain rules (`defaultEngine`, `defaultSubPath`, `proxyPolicy`, `requestDelaySeconds`, `videoQuality`, `browserProfile`) before selecting target folder, proxy, and engine order.
   - Respecting `SiteProxyPolicy` (`inherit` / `direct` / `proxy`), `ProxyService.selectProxyForDownload(userId)` picks a healthy proxy (`round_robin` or `random`, skipping proxies in failure cooldown) and passes `--proxy <url>`.
   - `SiteProfileService.prepareCliExecution(userId, url, engine)` maps engine-relevant options via `site-options-mapper.ts`, decrypts optional AES-256-GCM auth payloads, writes ephemeral `0600` temp files (Netscape cookies or engine config), and guarantees cleanup in a `finally` block.
4. **Archive, Resume, Sync & Watchdog**:
   - Passes `--download-archive` (`.privatedl-archive.txt` for `yt-dlp`, `.privatedl-gallerydl-archive.sqlite3` in WAL mode for `gallery-dl`) and `--continue` so retries and scheduled watches skip already-downloaded items cleanly.
   - Captures each downloaded file's exact archive key and relative path via native CLI hooks (`download_archive_entries`), updates paths on File Manager rename/move, prunes deleted keys immediately on single-file/folder/root deletion, and reconciles missing files on disk before each download so deleted items can always be re-downloaded.
   - Enforces socket timeouts and a 5-minute inactivity watchdog to terminate stalled child processes.
5. **Streaming Progress & Live Logs**:
   - Parses `stdout`/`stderr` incrementally to update progress percentage, `downloadedItems`, `totalItems`, and `outputPath`.
   - Sanitizes output (strips ANSI codes and redacts proxy/auth credentials) into an in-memory ring buffer (`downloadLogStore`) streamed via `GET /api/v1/downloads/:id/logs/stream`.
   - Broadcasts `download_progress`, `download_completed`, `download_failed`, and `files_changed` events over SSE (`GET /api/v1/events`).
6. **Cancellation & Startup Reconciliation**:
   - Active child processes are tracked per `jobId` (`ActiveExecution`). Cancelling or deleting a job sends `SIGTERM` cleanly and prevents race conditions during fast `cancel -> retry`.
   - On server startup, `reconcileDownloadJobsOnStartup()` resets orphaned `running` jobs so interrupted downloads are never stuck permanently.

---

## 4. Scheduled Watchlist

- Each user can define recurring URL watches in `download_watches` with a target subfolder, engine, and interval (in minutes).
- `startWatchScheduler()` periodically checks due enabled watches (`next_run_at <= now`), creates a normal download job through `DownloadService`, and advances `next_run_at`.
- Because downloads use the user's `.privatedl-archive.txt`, repeated watch runs automatically skip previously downloaded items and fetch only new content.

---

## 5. Per-User Isolation Model

PrivateDL has no Spaces or Libraries — every user operates in an isolated workspace:

- **Filesystem**: Every file operation resolves paths through `FilesService.resolveUserPath(userId, relativePath)` under `<DOWNLOADS_DIR>/<userId>/`, rejecting path traversal attempts (`..`, symlinks escaping the user root).
- **Database**: All user-owned tables (`download_jobs`, `download_archive_entries`, `proxies`, `proxy_config`, `site_profiles`, `download_watches`, `api_keys`, `user_sessions`, `user_two_factor`, `user_oidc_accounts`) carry a `user_id` foreign key to `users.id` with `ON DELETE CASCADE`.
- **In-Memory State**: Proxy round-robin cursors and SSE client registries are keyed per `userId`.
- **RBAC**: Administrative endpoints (`/users`, `/backups`, `/settings`, and `/health` queue controls) require `UserRole.ADMIN`.

---

## 6. File Manager & Media Thumbnails

- **Pure Filesystem**: Directory browsing, rename, move, copy, delete, HTTP Range streaming, and streaming ZIP archives (`archiver`) operate directly on `<DOWNLOADS_DIR>/<userId>/` with no separate media index to go out of sync.
- **Unicode-Safe Downloads**: `Content-Disposition` headers emit an ASCII-safe fallback `filename="..."` alongside RFC 5987 `filename*=UTF-8''...`.
- **Thumbnails**: `GET /api/v1/files/thumbnail` generates resized JPEG previews via `ffmpeg` (`ThumbnailService`), caches them under `<userRoot>/.privatedl-thumbs`, and responds with `ETag` / `304 Not Modified`.

---

## 7. Authentication & Security

- **Dual Auth**: Protected `/api/v1/*` routes accept JWT Bearer tokens (`Authorization: Bearer <jwt>`), Personal API Keys (`X-API-Key` or `?api_key=`), or query tokens (`?token=`) for browser-initiated downloads, thumbnails, and SSE streams.
- **Session Handling**: Web clients receive HttpOnly refresh-token cookies; native mobile clients send `X-Client-Type: mobile` to exchange refresh tokens in JSON stored securely on-device.
- **2FA & SSO**: Supports TOTP two-factor authentication with recovery codes, plus configurable OIDC/SSO providers.
- **Secret Protection**: Site credentials are encrypted at rest with AES-256-GCM; proxy passwords and site secrets are redacted in API responses and CLI logs.

---

## 8. Database & Migrations

- **Storage**: SQLite via `better-sqlite3` in WAL mode, managed with Drizzle ORM (`apps/api/src/common/db/`).
- **Migrations**: SQL migrations live in `apps/api/drizzle/` and are automatically applied on startup via `runMigrations()`.
- **Core Tables**:
  - Auth & System: `users`, `user_sessions`, `user_two_factor`, `user_oidc_accounts`, `oidc_pending_states`, `api_keys`, `settings`.
  - Domain Features: `download_jobs`, `download_archive_entries`, `proxies`, `proxy_config`, `site_profiles`, `download_watches`.

---

## 9. Production Packaging

The 4-stage `Dockerfile` (`base` -> `deps` -> `builder` -> `runner`) compiles `@repo/contracts`, `apps/web`, and `apps/api`, then produces a slim `node:24-slim` image containing `curl`, `ffmpeg`, `python3`, `yt-dlp`, `gallery-dl`, and `pysocks`. In production, `apps/api` serves both `/api/v1/*` and the compiled `apps/web/dist` static bundle on port `3312`.
