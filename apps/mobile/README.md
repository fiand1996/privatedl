# PrivateDL Mobile (`apps/mobile`)

Native Flutter companion app for **PrivateDL** (Android & iOS), designed to stay in sync with the Web UI while remaining isolated from the Node.js workspace and Docker builds.

---

## ✨ Key Features

- **Flexible Sign-In**: Connect to any self-hosted PrivateDL server using username/password (with 2FA), SSO/OIDC login, or an API Key.
- **Dashboard & Live Updates**: Monitor recent downloads and server status in real time without manual refreshing.
- **Downloads & Live Logs**: Add new downloads, choose the engine and destination folder, track progress, retry or cancel jobs, and inspect live download logs.
- **Scheduled Watchlist**: Create, edit, toggle, and manually trigger recurring URL watches on the go.
- **Personal File Manager**: Browse your private downloads with media thumbnails, search/sort/filter, create folders, rename, move, copy, download, and share files directly from your device.
- **Site Profiles & Proxies**: Manage per-domain rules (engine, proxy policy, folder, delay, video quality, browser profile, and optional encrypted site logins) and your personal rotating proxy pool right from the mobile app.
- **Synced Settings & Updates**: Customize themes, accent colors, and UI density synced with the Web app, manage active sessions, and get notified of new mobile releases.

---

## 🚀 Running Locally

### Prerequisites

- Flutter SDK (`Dart ^3.14.0`)
- Android Studio / Xcode toolchain (for target device or emulator)
- A running PrivateDL server (`apps/api`, default `http://<host>:3312`)

### Commands

From the **repository root** (no `cd` needed):

```bash
pnpm mobile:get                  # flutter pub get
pnpm mobile:pub -- add <package> # flutter pub add <package>
pnpm mobile:analyze              # flutter analyze
pnpm mobile:test                 # flutter test
pnpm mobile:run                  # flutter run
pnpm mobile:build:apk            # flutter build apk --release --split-per-abi
```

Or directly inside `apps/mobile`:

```bash
cd apps/mobile

# Install Dart/Flutter packages
flutter pub get

# Static analysis & widget tests
flutter analyze && flutter test

# Run on connected device / emulator
flutter run

# Build universal release APK
flutter build apk --release

# Build smaller per-architecture APKs (~22-26 MB for arm64-v8a)
flutter build apk --release --split-per-abi
```
