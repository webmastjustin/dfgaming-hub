# DFGaming App Manager & Unified Release Hub

One unified codebase and release hub for distributing, installing, launching, and updating all **DFGaming** games, desktop apps, Android apps, and mods across **Windows**, **macOS**, and **Android** — powered by **Tauri v2**, **React + TypeScript**, **Rust**, and **GitHub Releases**.

---

## Architecture Overview

```text
c:\dfg
├── registry/                    # Single source of truth for all apps, mods & manager releases
│   ├── hub.config.json          # GitHub owner/repo, auth modes, channels
│   ├── manager.json             # Manager self-update metadata (Win, Mac, Android)
│   └── apps/*.json              # Per-app/game/mod manifests (Stable & Beta releases)
├── packages/shared/             # Shared TypeScript catalog schema, validator & semver utils
├── tools/dfg-publish/           # CLI to hash artifacts (SHA-256), update manifests & publish catalog.json
├── services/auth-gateway/       # Optional Invite-Only Auth & Private GitHub Release download proxy
├── apps/manager/                # Cross-platform Tauri v2 App Manager (Windows, macOS, Android)
│   ├── src/                     # Responsive React/TS UI (desktop sidebar + Android bottom tabs)
│   └── src-tauri/               # Rust downloader, SHA-256 verifier, OS installers & Android Kotlin bridge
└── .github/workflows/           # Automated CI/CD builds & unified catalog publishing
```

---

## How Unified Updates Work ("Everything From One Place")

1. **You push an update** to any DFGaming game, app, mod, or the Manager itself.
2. **GitHub Actions** builds your Windows/macOS/Android artifacts, hashes them with SHA-256, uploads them to GitHub Releases, and updates **`catalog.json`** on the hub's `catalog-latest` release (plus `latest.json` for desktop self-updates).
3. **Every DFGaming Manager** (Windows, macOS, Android) syncs that single `catalog.json` feed, detects updates on the user's chosen channel (`Stable` or `Beta`), displays changelogs, verifies SHA-256 checksums, and installs/updates cleanly.

---

## Quick Start (Local Development)

### 1. Install dependencies & run tests
```powershell
npm install
npm run build
npm run catalog:build
npm test
```

### 2. Deploy the Setup Page & Live Catalog to `https://dfgaming.net/hub/`
```powershell
npm run deploy:hub
```
Uploads `web/hub/index.html`, branding assets, and `registry/dist/catalog.json` via SFTP (reads gitignored `deploy.local.json` or `$env:DH_PASSWORD`). Use `npm run deploy:hub:page` to update just the web page.

### 3. Preview the Manager UI locally in your browser
```powershell
npm run dev:ui
```
Opens at `http://localhost:1420` (with interactive preview mode so you can test the UI, channels, changelogs, and invite gateway even before installing Rust).

### 3. Run the Invite-Only Auth Gateway locally (optional)
```powershell
npm run dev:gateway
```
Starts on `http://localhost:8787` with bootstrap admin invite code `DFG-ADMIN-INIT`.

### 4. Run as a native desktop / Android Tauri v2 app
Requires **Rust** (`winget install Rustlang.Rustup`) and for Android, **Android SDK + NDK + JDK 17**:
```powershell
# Desktop (Windows / macOS)
npm run dev:desktop

# Android (one-time init + Kotlin APK installer patch)
npm --workspace @dfg/manager run tauri:android:init
npm run dev:android
```

---

## Publishing a New App / Game / Mod Update

### Option A: Local CLI (`dfg-publish`)
1. Add your app metadata once in `registry/apps/<app-id>.json`.
2. When you have new build files, register & publish them in one command:
```powershell
node tools/dfg-publish/dist/cli.js register-release `
  --app dfg-arena `
  --version 1.3.0 `
  --channel stable `
  --tag v1.3.0 `
  --changelog "Added new map and performance improvements" `
  --artifact windows-x86_64:.\builds\arena-win.zip:DFGArena.exe `
  --artifact macos-aarch64:.\builds\arena-mac.dmg:"DFG Arena.app" `
  --artifact android-arm64:.\builds\arena-arm64.apk:com.dfgaming.arena

npm run publish:release
```

### Option B: Fully Automated via GitHub Actions
- **Update the Catalog**: Push any edit under `registry/` to `main` → `.github/workflows/publish-catalog.yml` automatically validates and updates `catalog.json` on `catalog-latest`.
- **Release the Manager (Win + Mac + Android)**: Push a git tag like `git tag v1.0.1 && git push --tags` → `.github/workflows/release-manager.yml` builds Windows `.exe`/`.msi`, macOS universal `.dmg`, and Android `.apk`, uploads all of them to GitHub Releases, and updates the self-updater feed!
- **Release any Game/App Repo**: Call `.github/workflows/reusable-publish-app.yml` from your game's workflow to automatically register new versions into this hub.

---

## Private / Invite-Only Access Modes

Configure in **Account & Access** inside the Manager (or `registry/hub.config.json`):
1. **Public Hub** — Open downloads from public GitHub Releases.
2. **GitHub Account / PAT** — Users authenticate with a GitHub fine-grained read-only token (or OAuth Device Flow) to download directly from private GitHub Releases.
3. **Invite-Only Gateway (`services/auth-gateway`)** — Users register using invite codes you generate (`POST /admin/invites`). The gateway authenticates users and redirects authorized downloads to short-lived signed GitHub Release URLs without exposing your private `GITHUB_TOKEN`.
