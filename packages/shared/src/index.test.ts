import test from "node:test";
import assert from "node:assert/strict";
import { compareSemver, selectLatestRelease, validateAppManifest, type AppRelease } from "./index.js";

test("compareSemver orders stable and prerelease versions correctly", () => {
  assert.ok(compareSemver("1.2.0", "1.1.9") > 0);
  assert.ok(compareSemver("1.2.0", "1.2.0-beta.1") > 0);
  assert.ok(compareSemver("1.2.0-beta.2", "1.2.0-beta.1") > 0);
  assert.ok(compareSemver("v2.0.0", "2.0.0") === 0);
});

test("selectLatestRelease respects channel and platform fallback", () => {
  const releases: AppRelease[] = [
    {
      version: "1.0.0",
      channel: "stable",
      publishedAt: "2026-10-01T00:00:00Z",
      changelog: "Initial release",
      platforms: {
        "windows-x86_64": {
          url: "https://example.com/win.zip",
          fileName: "win.zip",
          format: "zip",
          size: 1000,
          sha256: "a".repeat(64)
        },
        "android-universal": {
          url: "https://example.com/app.apk",
          fileName: "app.apk",
          format: "apk",
          size: 2000,
          sha256: "b".repeat(64)
        }
      }
    },
    {
      version: "1.1.0-beta.1",
      channel: "beta",
      publishedAt: "2026-11-01T00:00:00Z",
      changelog: "Beta preview",
      platforms: {
        "windows-x86_64": {
          url: "https://example.com/win-beta.zip",
          fileName: "win-beta.zip",
          format: "zip",
          size: 1050,
          sha256: "c".repeat(64)
        }
      }
    }
  ];

  assert.equal(selectLatestRelease(releases, "stable", "windows-x86_64")?.version, "1.0.0");
  assert.equal(selectLatestRelease(releases, "beta", "windows-x86_64")?.version, "1.1.0-beta.1");
  assert.equal(selectLatestRelease(releases, "stable", "android-arm64")?.version, "1.0.0");
  assert.equal(selectLatestRelease(releases, "stable", "macos-aarch64"), null);
});

test("validateAppManifest catches invalid mod manifest without parentAppId", () => {
  const errs = validateAppManifest({
    id: "hd-textures",
    name: "HD Textures",
    tagline: "Crisp textures",
    description: "Pack",
    kind: "mod",
    developer: "DFGaming",
    tags: [],
    sourceRepo: "webmastjustin/dfgaming-hub",
    releases: [
      {
        version: "1.0.0",
        channel: "stable",
        publishedAt: "2026-12-01T00:00:00Z",
        changelog: "Init",
        platforms: {
          universal: {
            url: "https://example.com/pack.zip",
            fileName: "pack.zip",
            format: "zip",
            size: 10,
            sha256: "f".repeat(64)
          }
        }
      }
    ]
  });
  assert.ok(errs.some((e) => e.includes("parentAppId")));
});
