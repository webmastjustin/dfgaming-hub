#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  buildUnifiedCatalog,
  loadHubConfig,
  upsertReleaseFromLocalFiles
} from "./catalog.js";
import type { PlatformTarget, ReleaseChannel } from "@dfg/shared";

function findRepoRoot(startDir: string): string {
  let cur = startDir;
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(cur, "registry", "hub.config.json"))) {
      return cur;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return startDir;
}

function parseFlags(argv: string[]): Record<string, string[]> {
  const flags: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : "true";
      flags[key] = [...(flags[key] ?? []), val];
    }
  }
  return flags;
}

function main() {
  const [command = "build-catalog", ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);
  const repoRoot = findRepoRoot(process.cwd());
  const registryDir = path.resolve(flags["registry"]?.[0] ?? path.join(repoRoot, "registry"));
  const outFile = path.resolve(
    flags["out"]?.[0] ?? path.join(registryDir, "dist", "catalog.json")
  );

  if (command === "validate") {
    const catalog = buildUnifiedCatalog(registryDir);
    console.log(
      `[OK] Validated ${catalog.apps.length} app manifest(s) for hub "${catalog.hubName}".`
    );
    return;
  }

  if (command === "build-catalog") {
    const catalog = buildUnifiedCatalog(registryDir);
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(catalog, null, 2) + "\n", "utf8");
    console.log(
      `[OK] Wrote unified catalog (${catalog.apps.length} apps) to ${outFile}`
    );
    return;
  }

  if (command === "register-release") {
    const appId = flags["app"]?.[0];
    const version = flags["version"]?.[0];
    const channel = (flags["channel"]?.[0] ?? "stable") as ReleaseChannel;
    const changelog = flags["changelog"]?.[0] ?? `Release ${version}`;
    const tag = flags["tag"]?.[0] ?? `${appId}-v${version}`;
    const repoOverride = flags["repo"]?.[0];
    const artifactSpecs = flags["artifact"] ?? [];

    if (!appId || !version || artifactSpecs.length === 0) {
      console.error(
        "Usage: dfg-publish register-release --app <id|manager> --version <semver> --channel <stable|beta> --tag <git-tag> --artifact <platform>:<path>[:launchTarget] [--changelog <text>]"
      );
      process.exit(1);
    }

    const artifacts = artifactSpecs.map((spec) => {
      const parts = spec.split(":");
      const platform = parts[0] as PlatformTarget;
      // Handle Windows drive letters like windows-x86_64:C:\path\file.zip:Game.exe
      let filePath = parts[1];
      let launchTarget = parts[2];
      if (filePath && filePath.length === 1 && parts[2]?.startsWith("\\")) {
        filePath = `${parts[1]}:${parts[2]}`;
        launchTarget = parts[3];
      }
      return {
        platform,
        filePath: path.resolve(filePath),
        launchTarget
      };
    });

    const rel = upsertReleaseFromLocalFiles({
      registryDir,
      appId,
      version,
      channel,
      changelog,
      tag,
      repoOverride,
      artifacts
    });
    const catalog = buildUnifiedCatalog(registryDir);
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(catalog, null, 2) + "\n", "utf8");
    console.log(
      `[OK] Registered ${appId} v${rel.version} (${rel.channel}) with ${Object.keys(rel.platforms).length} artifact(s) and rebuilt ${outFile}`
    );
    return;
  }

  if (command === "publish") {
    // Rebuilds catalog.json and publishes it to the GitHub Release tag defined in hub.config.json via `gh`
    const hub = loadHubConfig(registryDir);
    const catalog = buildUnifiedCatalog(registryDir);
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(catalog, null, 2) + "\n", "utf8");

    const repo = `${hub.github.owner}/${hub.github.repo}`;
    const tag = hub.github.catalogReleaseTag;

    console.log(`Publishing ${outFile} to GitHub Release ${repo}@${tag}...`);
    try {
      execFileSync("gh", ["release", "view", tag, "--repo", repo], { stdio: "ignore" });
    } catch {
      execFileSync(
        "gh",
        [
          "release",
          "create",
          tag,
          "--repo",
          repo,
          "--title",
          "DFGaming Unified Catalog",
          "--notes",
          "Auto-updated catalog feed for DFGaming App Manager (Windows, macOS, Android)."
        ],
        { stdio: "inherit" }
      );
    }

    execFileSync(
      "gh",
      ["release", "upload", tag, outFile, "--repo", repo, "--clobber"],
      { stdio: "inherit" }
    );
    console.log(`[OK] Published catalog.json to https://github.com/${repo}/releases/tag/${tag}`);
    return;
  }

  console.error(`Unknown command: ${command}`);
  process.exit(1);
}

main();
