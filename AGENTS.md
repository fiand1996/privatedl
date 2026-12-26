# AGENTS.md — PrivateDL Engineering & Architecture Guide

Source of truth for AI agents and contributors working on **PrivateDL**.

---

## 1. Mission & Core Downloader Rule (READ THIS FIRST!)

**PrivateDL** is a self-hosted media downloader and personal File Manager built around **`yt-dlp`** and **`gallery-dl`**.

### NON-NEGOTIABLE ARCHITECTURE RULE: Native CLI Execution Only

> **NEVER** extract direct media URLs from `yt-dlp` or `gallery-dl` to feed them into a custom HTTP downloader, Node.js `fetch` download loop, or `aria2`!

Why:

1. Many sites issue short-lived / single-use stream tokens or require cookie/header/HLS/DASH negotiation that breaks when URLs are handed to another downloader.
2. Multi-page galleries and manga sites (tens to hundreds of images) are natively downloaded, organized, rate-limited, and resumed by `gallery-dl` (`--download-archive`) and `yt-dlp` (`--download-archive`, `--continue`) without fragile custom parsing engines.

**Required pattern for `apps/api/src/features/downloads/workers/download.worker.ts` & `cli-runner.ts`:**

- Spawn `CONFIG.YTDLP_BIN` (`yt-dlp`) or `CONFIG.GALLERYDL_BIN` (`gallery-dl`) **directly** via `node:child_process` `spawn(bin, args, { cwd, stdio: ["ignore", "pipe", "pipe"], windowsHide: true })` with **array arguments** (never `shell: true` with interpolated user URLs).
- Resolve the user's static output root via `FilesService.resolveUserPath(userId, targetSubPath)` (`<DOWNLOADS_DIR>/<userId>/<targetSubPath>`).
- Pass native archive/resume flags (`--download-archive`, `--continue`) and socket timeouts so interrupted jobs resume cleanly at the last failed item without stalling forever. Keep archive files synchronized with disk via `DownloadArchiveService` (`download_archive_entries` table): capture exact per-file archive keys directly from `yt-dlp` (`--no-simulate --no-quiet --progress --print after_move:...`) and `gallery-dl` (`--option archive-pragma=["journal_mode=WAL"] --Print after:...`) without leaking internal markers to user logs, update tracked paths on File Manager rename/move, prune exact keys on delete (or clear legacy archives when root becomes empty), and reconcile against disk before each download.
- Enforce an inactivity watchdog (default 5 minutes) to terminate hung child processes.
- Inject per-user routing & auth cleanly:
  - Select per-user proxy via `ProxyService.selectProxyForDownload(userId)` (`--proxy <url>`) respecting per-site `SiteProxyPolicy` (`inherit` / `direct` / `proxy`), recording success or failure cooldown via `recordDownloadSuccess` / `recordDownloadFailure`.
  - Resolve matching per-user domain rules via `SiteProfileService` (`defaultEngine`, `defaultSubPath`, `proxyPolicy`, engine-mapped options via `site-options-mapper.ts`, and optional encrypted auth -> temporary cookies / `gallery-dl` JSON config / `yt-dlp` config), and **always** call `cliSiteProfile.cleanup()` in a `finally` block.
- Parse `stdout`/`stderr` lines incrementally to update `download_jobs` progress + `downloadedItems`, append sanitized lines (redacting proxy/auth credentials and stripping ANSI) to `downloadLogStore` (`GET /api/v1/downloads/:id/logs/stream`), extract actual binary `stderr` error messages on failure, and emit `SseEventType.DOWNLOAD_PROGRESS` via `sseManager.sendToUser(...)`.
- Track running child processes in an in-memory map (`jobId -> ActiveExecution`) so `POST /api/v1/downloads/:id/cancel` and `DELETE /api/v1/downloads/:id` send `SIGTERM` cleanly and never let a dying child overwrite a cancelled or fast-retried job.
- On completion, emit `SseEventType.DOWNLOAD_COMPLETED` and `SseEventType.FILES_CHANGED` so Web & Mobile File Manager views refresh live.

---

## 2. Tech Stack & Workspace Map

- **Monorepo**: `pnpm` workspaces + Turborepo (`packages/contracts`, `packages/eslint-config`, `packages/typescript-config`).
- **Backend (`apps/api`, default port `3312`)**: Node.js 24+, Express 5, Drizzle ORM + `better-sqlite3` (SQLite WAL), BullMQ + `ioredis`, `archiver` (`ZipArchive`), `ffmpeg`, Pino, OpenAPI 3.1 (`/api/docs`, `/api/openapi.json`).
  - `src/common/`: `config`, `db`, `errors`, `logger`, `middleware`, `openapi`, `queue`, `sse`, `utils`.
  - `src/features/`: `auth`, `users`, `api-keys`, `settings`, `health`, `events`, `backups`, `dashboard`, `files` (pure-fs File Manager + `ThumbnailService`), `downloads` (native `yt-dlp`/`gallery-dl` BullMQ worker + `downloadLogStore` + `DownloadArchiveService`), `proxies` (per-user proxy pool, rotation & health probes), `site-profiles` (per-user per-domain options + optional AES-256-GCM auth + Pixiv OAuth2 PKCE), `watches` (per-user scheduled download watchlist + scheduler worker).
  - `data/`: SQLite (`data/app.db`) and per-user static download directories (`data/downloads/<userId>/`). **Run backend commands with `cwd = apps/api` or pass explicit paths.**
- **Frontend (`apps/web`, dev port `5173`)**: React 19, Vite, React Router v7, Tailwind CSS v4 (route-split via `React.lazy`).
  - `src/common/`: `AppLayout`, `Sidebar`, UI primitives (`common/components/ui/`), `ToastContext`, `AppearanceContext`, `useSSE`, `useScrollRestoration`, `usePageTitle`, `api-client.ts`, semantic tokens (`common/styles/tokens.css`).
  - `src/features/`: `admin`, `api-keys`, `auth`, `dashboard`, `downloads`, `files`, `proxies`, `settings`, `site-profiles`, `users`, `watches`.
  - Primary Sidebar navigation: `/dashboard`, `/downloads`, `/watches`, `/files`, `/site-profiles`, `/proxies` (+ Workspace `/settings`, and Admin `/admin`).
- **Mobile Client (`apps/mobile`)**: Standalone Flutter Android/iOS client (`dev.privatedl.mobile`), isolated from `pnpm` workspaces and Docker app builds. Uses `package:material_ui/material_ui.dart`, `flutter_riverpod`, `go_router`, `dio`, `flutter_secure_storage`, `webview_flutter`, `share_plus`.
  - `lib/features/`: `auth`, `dashboard`, `downloads`, `files`, `proxies`, `server_setup`, `settings`, `shell`, `site_profiles`, `version`, `watches`.
- **Shared Contracts (`packages/contracts`)**: TypeScript enums, tuples, and DTOs shared between API and Web (`auth`, `common`, `downloads`, `enums`, `files`, `proxies`, `site-profiles`, `system`, `watches`). Rebuild contracts (`pnpm --filter @repo/contracts build`) after editing shared types.
- **Packaging & CI**:
  - `Dockerfile`: 4-stage multi-arch production build (`base` -> `deps` -> `builder` -> `runner`) passing `APP_VERSION` into `runner` and installing `curl`, `ffmpeg`, `python3`, `yt-dlp`, `gallery-dl`, and `pysocks`.
  - `.github/workflows/`: `ci-app.yml` (includes `redis:7-alpine` service), `publish-app.yml`, `ci-mobile.yml`, `publish-mobile.yml`.

---

## 3. Core Backend & Domain Rules

### 1. Feature-First Module Boundaries & End-to-End Completeness

- Deliver complete, end-to-end features — never leave half-baked stubs or cram distinct domain entities into `Settings` or `Admin`.
- Every domain feature with its own state (`downloads`, `proxies`, `credentials`, `watches`, etc.) gets its own dedicated DB tables, API module, OpenAPI docs, Sidebar page, and tests.
- Every backend feature in `apps/api/src/features/<feature>/` follows:
  - `dto/*.dto.ts` (Zod validation), `schema/*.schema.ts` (Drizzle tables), `service/*.service.ts` (business logic), `controller/*.controller.ts` (HTTP handlers), `router/*.router.ts` (Express routes), `*.openapi.ts` (OpenAPI 3.1 metadata), and optional `workers/*.worker.ts` (BullMQ/background processors).
- Export new Drizzle schemas from `apps/api/src/common/db/schema.ts`, register routers in `apps/api/src/app.ts`, and include `*.openapi.ts` in `apps/api/src/common/openapi/spec.ts`.

### 2. Per-User Isolation (No Spaces, No Libraries)

- There are **no Spaces** and **no Libraries** in PrivateDL.
- Every user owns a static download root at `<DOWNLOADS_DIR>/<userId>/` resolved exclusively through `FilesService.resolveUserPath(userId, relativePath)` (which rejects path traversal segments and any path resolving outside `<DOWNLOADS_DIR>/<userId>/`).
- Always scope **all** user-owned tables and queries by `userId` (`download_jobs`, `download_archive_entries`, `proxies`, `proxy_config`, `site_profiles`, `download_watches`), with `FK -> users.id` `ON DELETE CASCADE` and per-user in-memory state (e.g., `ProxyService` round-robin cursor keyed by `userId`).
- Admin-only routes (`users`, `backups`, `settings`, `health` queue admin actions) use `requireRole([UserRole.ADMIN])`.

### 3. Contracts & Enum Discipline

- Finite states (`UserRole`, `UserStatus`, `DownloadEngine`, `DownloadStatus`, `FileEntryKind`, `FileCategory`, `FileSortOption`, `MoveConflictStrategy`, `SseEventType`, `SystemQueueId`, `SystemQueueAction`, `ProxyRotationStrategy`, `ProxyHealthStatus`, `SiteAuthMethod`, `BrowserProfile`, `SiteProxyPolicy`, `VideoQualityPreset`) MUST be defined as explicit `enum` + `as const` tuple arrays in `@repo/contracts`.
- Never return raw secrets (proxy credentials, site passwords, OAuth tokens, cookies) from API responses; redact or mask them and store site credential payloads encrypted with AES-256-GCM at rest.

### 4. Database Transactions & Migration Safety

- Wrap multi-step writes in `db.transaction(...)`.
- Never edit or delete committed SQL migrations in `apps/api/drizzle/`. Generate new migrations via:
  ```bash
  pnpm --filter api db:generate --name <migration_name>
  ```
- **Always inspect newly generated SQL before committing**: SQLite `ALTER TABLE ... ADD COLUMN ... NOT NULL` without a default or naive `CREATE TABLE __new_... / INSERT SELECT` generated by `drizzle-kit` can fail on existing production databases containing rows. Ensure table recreations include `ON DELETE CASCADE` and safely backfill existing rows (e.g., to `(SELECT id FROM users ORDER BY created_at ASC LIMIT 1)` when `EXISTS (SELECT 1 FROM users)`).
- `runMigrations()` runs automatically on startup (`src/index.ts`).

### 5. BullMQ Worker Reliability & Attempt Arithmetic

- Use a dedicated Redis connection for BullMQ `Worker` instances (`createRedisConnection("download-worker")`), separate from the queue producer connection.
- In BullMQ, `job.attemptsMade` starts at `0` on the first attempt and equals `maxAttempts - 1` on the final attempt:
  ```ts
  const currentAttempt = job.attemptsMade + 1;
  const isFinalAttempt = currentAttempt >= maxAttempts;
  ```
- Only mark DB status `FAILED` and emit `DOWNLOAD_FAILED` on the final attempt (or immediately on permanent non-retryable errors). Treat proxy-routed `AuthorizationError` as retryable so rotation can try another proxy.
- Use unique BullMQ job IDs on retry (`:retry:`) and per-run `ActiveExecution` guards so a fast `cancel -> retry` cannot collide or let the dying process mark the new run `FAILED`.
- Reconcile orphaned `RUNNING` jobs on startup, and keep `HealthService` queue actions (`RETRY_FAILED`) in sync with `download_jobs` DB status.
- In Redis-free unit tests, mock `downloadQueue.add` rather than requiring a live Redis server.

### 6. File Manager HTTP & Media Invariants

- Format `Content-Disposition` headers with RFC 5987 ASCII-safe fallback (`filename="..."` stripped of non-printable/non-ASCII chars) alongside `filename*=UTF-8''...` so Unicode/emoji filenames never trigger Node `ERR_INVALID_CHAR` 500 errors.
- Media thumbnails (`GET /api/v1/files/thumbnail`) are generated via `ffmpeg` (`ThumbnailService`), cached under `<userRoot>/.privatedl-thumbs`, and served with `ETag` / `304 Not Modified`.

### 7. Dual Auth & Mobile Refresh Tokens

- Protected `/api/v1/*` routes use `requireAuthOrApiKey` (`Authorization: Bearer <jwt>`, `X-API-Key` / `?api_key=`, or `?token=` for downloads/thumbnails/SSE).
- Native mobile clients send `X-Client-Type: mobile` to receive/send `refreshToken` in JSON instead of HttpOnly cookies.

---

## 4. Frontend & Mobile UI Rules

### 1. Web — Zero Ad-Hoc Colors & UX Polish

- **NEVER** use default Tailwind palette classes (`text-slate-*`, `bg-zinc-*`, `bg-black`, `text-white`, `border-indigo-*`) or raw hex/alpha colors (`bg-[#...]`) in `.tsx` files.
- **ALWAYS** use semantic tokens from `apps/web/src/common/styles/tokens.css` (`bg-canvas`, `bg-surface`, `bg-elevated`, `text-content-primary`, `text-content-muted`, `border-border-default`, `accent`, `success`, `warning`, `danger`, `info`).
- Keep brand logos pure vector (`Logo.tsx`) rather than raster PNGs.
- Auto-save critical master toggle switches (such as *Enable Proxy Routing for Downloads*) immediately on toggle so users cannot forget to click Save.
- Register route titles in `apps/web/src/common/hooks/usePageTitle.ts` whenever adding a new page.

### 2. Mobile — `material_ui`, Semantic Palette & Android Package

- Import `package:material_ui/material_ui.dart` and use `context.palette` (`AppPalette` in `lib/core/theme/app_tokens.dart`) instead of raw hex colors.
- Keep `PrivateDlLogo` pure vector (`CustomPainter`) rather than bundling bitmap logo assets.
- Preserve smooth hardware Back navigation in `HomeShellScreen` -> `FileManagerScreen.handleBackPress()`.
- Keep Android `MainActivity.kt` at `apps/mobile/android/app/src/main/kotlin/dev/privatedl/mobile/MainActivity.kt` with `package dev.privatedl.mobile` matching `applicationId`.
- Guard URL builders (such as `buildFileThumbnailUrl`) against unconfigured `serverUrl` (return `null` instead of throwing).

---

## 5. Verification Before Completing Tasks

For **Web / API / Contracts** changes:

```bash
pnpm --filter @repo/contracts build && pnpm lint && pnpm --filter web build && pnpm --filter api build && pnpm --filter api test
```

For **Mobile (`apps/mobile`)** changes:

```bash
pnpm mobile:analyze && pnpm mobile:test
```
