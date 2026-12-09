import type { UnifiedCatalog } from "@dfg/shared";

/**
 * Embedded fallback catalog for browser preview mode (`npm run dev:ui`)
 * mirrors the manifests under `/registry/`.
 */
export const DEMO_CATALOG: UnifiedCatalog = {
  schemaVersion: 1,
  generatedAt: "2026-12-09T00:00:00Z",
  hubName: "DFGaming Hub",
  github: {
    owner: "webmastjustin",
    repo: "dfgaming-hub",
    catalogReleaseTag: "catalog-latest",
    catalogAssetName: "catalog.json",
    updaterAssetName: "latest.json"
  },
  auth: {
    defaultMode: "public",
    supportedModes: ["public", "github-token", "invite-gateway"],
    gatewayUrl: "http://localhost:8787",
    githubOAuthClientId: ""
  },
  manager: {
    latestStable: {
      version: "1.0.0",
      channel: "stable",
      publishedAt: "2026-12-09T00:00:00Z",
      changelog: "Initial release of DFGaming App Manager for Windows, macOS, and Android.",
      platforms: {}
    },
    latestBeta: null
  },
  apps: [
    {
      id: "dfg-arena",
      name: "DFG Arena",
      tagline: "Cross-platform multiplayer arena battler",
      description:
        "DFGaming's flagship cross-platform action game with unified saves, low-latency lobbies, and full mod support across Windows, macOS, and Android.",
      kind: "game",
      developer: "DFGaming",
      tags: ["Multiplayer", "Action", "Cross-Platform"],
      androidPackageId: "com.dfgaming.arena",
      sourceRepo: "webmastjustin/dfg-arena",
      privateAccess: false,
      releases: [
        {
          version: "1.2.0-beta.1",
          channel: "beta",
          publishedAt: "2026-12-08T18:00:00Z",
          changelog:
            "- New Neo-Tokyo Arena map\n- Improved controller remapping on Android and macOS\n- Experimental Vulkan renderer toggle",
          platforms: {
            "windows-x86_64": {
              url: "https://github.com/webmastjustin/dfg-arena/releases/download/v1.2.0-beta.1/dfg-arena-1.2.0-beta.1-win64.zip",
              fileName: "dfg-arena-1.2.0-beta.1-win64.zip",
              format: "zip",
              size: 482000000,
              sha256: "1".repeat(64),
              launchTarget: "DFGArena.exe"
            },
            "macos-aarch64": {
              url: "https://github.com/webmastjustin/dfg-arena/releases/download/v1.2.0-beta.1/dfg-arena-1.2.0-beta.1-macos-arm64.dmg",
              fileName: "dfg-arena-1.2.0-beta.1-macos-arm64.dmg",
              format: "dmg",
              size: 465000000,
              sha256: "2".repeat(64),
              launchTarget: "DFG Arena.app"
            },
            "android-arm64": {
              url: "https://github.com/webmastjustin/dfg-arena/releases/download/v1.2.0-beta.1/dfg-arena-1.2.0-beta.1-arm64.apk",
              fileName: "dfg-arena-1.2.0-beta.1-arm64.apk",
              format: "apk",
              size: 215000000,
              sha256: "3".repeat(64),
              launchTarget: "com.dfgaming.arena"
            }
          }
        },
        {
          version: "1.1.4",
          channel: "stable",
          publishedAt: "2026-11-28T12:00:00Z",
          changelog:
            "- Fixed lobby disconnect when switching Wi-Fi on Android\n- Reduced RAM usage by 18%\n- Balance updates for Season 2",
          platforms: {
            "windows-x86_64": {
              url: "https://github.com/webmastjustin/dfg-arena/releases/download/v1.1.4/dfg-arena-1.1.4-win64.zip",
              fileName: "dfg-arena-1.1.4-win64.zip",
              format: "zip",
              size: 470000000,
              sha256: "4".repeat(64),
              launchTarget: "DFGArena.exe"
            },
            "macos-aarch64": {
              url: "https://github.com/webmastjustin/dfg-arena/releases/download/v1.1.4/dfg-arena-1.1.4-macos-arm64.dmg",
              fileName: "dfg-arena-1.1.4-macos-arm64.dmg",
              format: "dmg",
              size: 452000000,
              sha256: "5".repeat(64),
              launchTarget: "DFG Arena.app"
            },
            "android-arm64": {
              url: "https://github.com/webmastjustin/dfg-arena/releases/download/v1.1.4/dfg-arena-1.1.4-arm64.apk",
              fileName: "dfg-arena-1.1.4-arm64.apk",
              format: "apk",
              size: 208000000,
              sha256: "7".repeat(64),
              launchTarget: "com.dfgaming.arena"
            }
          }
        }
      ]
    },
    {
      id: "dfg-companion",
      name: "DFG Studio Companion",
      tagline: "Overlay, stats tracker, and voice bridge",
      description:
        "Lightweight companion utility for Windows, macOS, and Android providing real-time match telemetry, screenshot syncing, and squad notifications.",
      kind: "app",
      developer: "DFGaming",
      tags: ["Utility", "Overlay", "Telemetry"],
      androidPackageId: "com.dfgaming.companion",
      sourceRepo: "webmastjustin/dfg-companion",
      privateAccess: true,
      releases: [
        {
          version: "2.0.1",
          channel: "stable",
          publishedAt: "2026-12-05T15:30:00Z",
          changelog:
            "- Added Discord Rich Presence toggle\n- Faster cloud clip sync\n- Fixed tray icon scaling on HiDPI macOS screens",
          platforms: {
            "windows-x86_64": {
              url: "https://github.com/webmastjustin/dfg-companion/releases/download/v2.0.1/dfg-companion-2.0.1-setup.msi",
              fileName: "dfg-companion-2.0.1-setup.msi",
              format: "msi",
              size: 28400000,
              sha256: "8".repeat(64)
            },
            "macos-aarch64": {
              url: "https://github.com/webmastjustin/dfg-companion/releases/download/v2.0.1/dfg-companion-2.0.1-arm64.dmg",
              fileName: "dfg-companion-2.0.1-arm64.dmg",
              format: "dmg",
              size: 31200000,
              sha256: "9".repeat(64),
              launchTarget: "DFG Companion.app"
            },
            "android-universal": {
              url: "https://github.com/webmastjustin/dfg-companion/releases/download/v2.0.1/dfg-companion-2.0.1.apk",
              fileName: "dfg-companion-2.0.1.apk",
              format: "apk",
              size: 14600000,
              sha256: "a".repeat(64),
              launchTarget: "com.dfgaming.companion"
            }
          }
        }
      ]
    },
    {
      id: "dfg-arena-hd-pack",
      name: "DFG Arena — 4K Texture & Audio Pack",
      tagline: "High-resolution textures & remastered soundtrack mod",
      description:
        "Drop-in asset pack that upgrades DFG Arena textures to 4K PBR and adds lossless spatial audio stems. Automatically installs into DFG Arena's mods folder and uninstalls cleanly.",
      kind: "asset-pack",
      parentAppId: "dfg-arena",
      developer: "DFGaming",
      tags: ["Mod", "4K Textures", "Audio"],
      sourceRepo: "webmastjustin/dfg-arena-hd-pack",
      privateAccess: false,
      releases: [
        {
          version: "1.0.2",
          channel: "stable",
          publishedAt: "2026-12-02T09:00:00Z",
          changelog:
            "- Added 4K material maps for Season 2 arenas\n- Reduced archive size by 22% with improved compression",
          platforms: {
            universal: {
              url: "https://github.com/webmastjustin/dfg-arena-hd-pack/releases/download/v1.0.2/dfg-arena-hd-pack-1.0.2.zip",
              fileName: "dfg-arena-hd-pack-1.0.2.zip",
              format: "zip",
              size: 612000000,
              sha256: "b".repeat(64),
              modTargetSubdir: "mods/hd-pack"
            }
          }
        }
      ]
    }
  ]
};
