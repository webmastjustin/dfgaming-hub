import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildUnifiedCatalog, upsertReleaseFromLocalFiles } from "./catalog.js";

test("buildUnifiedCatalog aggregates apps and registers local artifacts with SHA-256", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dfg-pub-test-"));
  const appsDir = path.join(tmp, "apps");
  fs.mkdirSync(appsDir, { recursive: true });

  fs.writeFileSync(
    path.join(tmp, "hub.config.json"),
    JSON.stringify({
      hubName: "Test Hub",
      github: {
        owner: "dfgaming",
        repo: "hub",
        catalogReleaseTag: "catalog-latest",
        catalogAssetName: "catalog.json",
        updaterAssetName: "latest.json"
      },
      auth: {
        defaultMode: "public",
        supportedModes: ["public"],
        gatewayUrl: "",
        githubOAuthClientId: ""
      },
      channels: ["stable", "beta"],
      defaultChannel: "stable"
    })
  );

  fs.writeFileSync(
    path.join(appsDir, "arena.json"),
    JSON.stringify({
      id: "arena",
      name: "DFG Arena",
      tagline: "Fast combat",
      description: "Test game",
      kind: "game",
      developer: "DFGaming",
      tags: ["action"],
      sourceRepo: "dfgaming/arena",
      releases: [
        {
          version: "1.0.0",
          channel: "stable",
          publishedAt: "2026-10-01T00:00:00Z",
          changelog: "Initial",
          platforms: {
            "windows-x86_64": {
              url: "https://github.com/dfgaming/arena/releases/download/v1.0.0/arena-win.zip",
              fileName: "arena-win.zip",
              format: "zip",
              size: 123,
              sha256: "a".repeat(64)
            }
          }
        }
      ]
    })
  );

  const dummyApk = path.join(tmp, "arena-1.1.0-beta.1.apk");
  fs.writeFileSync(dummyApk, "fake-apk-binary-bytes");

  const rel = upsertReleaseFromLocalFiles({
    registryDir: tmp,
    appId: "arena",
    version: "1.1.0-beta.1",
    channel: "beta",
    changelog: "Added Android support",
    tag: "v1.1.0-beta.1",
    repoOverride: "dfgaming/arena",
    artifacts: [{ platform: "android-arm64", filePath: dummyApk, launchTarget: "com.dfgaming.arena" }]
  });

  assert.equal(rel.version, "1.1.0-beta.1");
  assert.equal(rel.platforms["android-arm64"]?.format, "apk");
  assert.equal(rel.platforms["android-arm64"]?.sha256.length, 64);

  const catalog = buildUnifiedCatalog(tmp);
  assert.equal(catalog.apps.length, 1);
  assert.equal(catalog.apps[0].releases[0].version, "1.1.0-beta.1");
  assert.equal(catalog.apps[0].releases[1].version, "1.0.0");

  fs.rmSync(tmp, { recursive: true, force: true });
});
