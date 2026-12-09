# DFGaming App Manager & Unified Hub Rules

- **Central Hub Repo:** `webmastjustin/dfgaming-hub`
- **Live Setup Portal & Catalog:** `https://dfgaming.net/hub/` and `https://dfgaming.net/hub/catalog.json`
- **Security:** Never commit `deploy.local.json`, `.env`, `*.jks`, or `*.key` files. All CI secrets (`DH_PASSWORD`, `TAURI_SIGNING_PRIVATE_KEY`, and Android keystore secrets) live in `webmastjustin/dfgaming-hub` GitHub Secrets.

## Publishing an App, Game, or Mod Update (From Any Machine)
1. Build the release artifact(s) (`.zip`, `.exe`, `.msi`, `.dmg`, `.apk`, or `.pak`).
2. Host the file(s) on a GitHub Release (`gh release create`) or `https://dfgaming.net/...`.
3. Compute the exact byte `size` and lowercase 64-char `sha256` checksum of every uploaded artifact.
4. Update (or create) `registry/apps/<app-id>.json` in `webmastjustin/dfgaming-hub`:
   - Add the new release entry at the top of `releases[]` with `version` (semver), `channel` (`"stable"` or `"beta"`), `publishedAt` (ISO-8601 UTC), and `changelog`.
   - Map `platforms` using keys: `windows-x86_64`, `macos-aarch64`, `macos-x86_64`, `android-universal` (or `android-arm64`), or `universal`.
   - Always include `launchTarget` (Windows `.exe`, macOS `.app`, or Android package ID matching `androidPackageId`), and `parentAppId` + `modTargetSubdir` for mods/asset packs.
5. Push `registry/apps/<app-id>.json` to `main` on `webmastjustin/dfgaming-hub` — GitHub Actions (`publish-catalog.yml`) automatically validates the manifest, rebuilds `catalog.json`, updates GitHub Release `catalog-latest`, and SFTP-syncs it to `https://dfgaming.net/hub/catalog.json`.

## Releasing a New DFGaming Manager Version
1. Bump version in `apps/manager/package.json`, `apps/manager/src-tauri/Cargo.toml`, and `apps/manager/src-tauri/tauri.conf.json`, then run `npm install --package-lock-only`.
2. Push to `main` and push a semver tag (`git tag vX.Y.Z && git push origin vX.Y.Z`) — GitHub Actions (`release-manager.yml`) automatically builds Windows, macOS Universal, and signed Android APK, updates `latest.json` + `catalog.json`, and syncs to `https://dfgaming.net/hub/`.
