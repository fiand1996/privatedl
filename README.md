# PrivateDL

A self-hosted media downloader and personal file manager powered by **`yt-dlp`** and **`gallery-dl`**, with a Web UI and native Android/iOS mobile app.

![PrivateGL Explore View](./docs/screenshot/dashboard.png)

---

## ✨ Key Features

- **Smart Media Downloads**: Download videos, audio, and multi-image galleries with automatic engine selection, live progress & log viewing, clean cancellation, and automatic resume on retry.
- **Scheduled Watchlist**: Follow channels, playlists, or galleries on a custom schedule so new content is downloaded automatically.
- **Personal File Manager**: Browse and organize your downloads in a private per-user workspace with media thumbnails, direct streaming, folder management, batch move/copy, and multi-file ZIP downloads.
- **Per-User Rotating Proxies**: Manage your own HTTP/SOCKS proxy pool with single or bulk import, automatic rotation, connectivity & exit-IP checks, and cooldown for failing proxies.
- **Per-User Site Profiles**: Configure per-domain rules (default engine, proxy policy, default folder, request delay, video quality, browser profile, and optional encrypted authentication) applied automatically to matching downloads and watches.
- **Multi-User & Security**: Multi-account support with Admin controls, Two-Factor Authentication (2FA), SSO/OIDC login, Personal API Keys, and database backups.
- **Customizable UI & Mobile App**: Light/Dark/System themes, custom accents, real-time updates, and a dedicated Flutter companion app for Android and iOS.

---

## 🏛️ Tech Stack

| Layer                    | Technologies                                                                       |
| :----------------------- | :--------------------------------------------------------------------------------- |
| **Backend**              | Node.js 24, Express 5, TypeScript, Drizzle ORM, SQLite, BullMQ, Redis, OpenAPI 3.1 |
| **Downloaders & Media**  | `yt-dlp`, `gallery-dl`, `ffmpeg`                                                   |
| **Web Frontend**         | React 19, Vite, React Router v7, Tailwind CSS v4                                   |
| **Mobile App**           | Flutter (Android & iOS), Riverpod, GoRouter, Dio                                   |
| **Tooling & Deployment** | `pnpm` Workspaces, Turborepo, Multi-Arch Docker (`amd64` / `arm64`)                |

---

## 🚀 Getting Started & Deployment

### Production (Docker)

The multi-arch Docker image includes the Web UI, API server, `yt-dlp`, `gallery-dl`, and `ffmpeg`:

```bash
docker compose up -d
```

- Web UI & API: `http://localhost:3312`
- OpenAPI Docs: `http://localhost:3312/api/docs`

### Local Development

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
docker compose -f docker-compose.dev.yml up -d
pnpm dev
```

- Web UI: `http://localhost:5173`
- API: `http://localhost:3312/api/v1`
- OpenAPI Docs: `http://localhost:3312/api/docs`

### Verification

```bash
pnpm --filter @repo/contracts build && pnpm lint && pnpm --filter web build && pnpm --filter api build && pnpm --filter api test
pnpm mobile:analyze && pnpm mobile:test
```

---

## 📚 Documentation Index

- **[Architecture Guide](./docs/architecture.md)** — System overview, download pipeline, per-user isolation, and data flow.
- **[Running & Environment Guide](./docs/running-and-env.md)** — Docker deployment, local development setup, migrations, and environment variables.
- **[Mobile Client Guide](./apps/mobile/README.md)** — Features, prerequisites, and build commands for the Flutter Android & iOS app.
- **[Engineering Guide](./AGENTS.md)** — Contributor guidelines and engineering invariants.
- **API Reference** — Interactive OpenAPI documentation available at `/api/docs` when enabled.

---

## 🛡️ License

Licensed under the [MIT License](./LICENSE).
