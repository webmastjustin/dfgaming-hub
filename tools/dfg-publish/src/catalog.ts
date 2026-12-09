import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  compareSemver,
  validateAppManifest,
  type AppManifest,
  type AppRelease,
  type ArtifactAsset,
  type HubConfig,
  type PackageFormat,
  type PlatformTarget,
  type ReleaseChannel,
  type UnifiedCatalog
} from "@dfg/shared";

export interface ManagerRegistryFile {
  releases: AppRelease[];
}

export function computeFileSha256(filePath: string): { sha256: string; size: number } {
  const buf = fs.readFileSync(filePath);
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  return { sha256, size: buf.length };
}

export function inferPackageFormat(fileName: string): PackageFormat {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".app.tar.gz") || lower.endsWith(".tar.gz")) return "app-tar-gz";
  if (lower.endsWith(".dmg")) return "dmg";
  if (lower.endsWith(".msi")) return "msi";
  if (lower.endsWith(".exe")) return "exe";
  if (lower.endsWith(".apk")) return "apk";
  if (lower.endsWith(".pak")) return "pak";
  return "zip";
}

export function loadHubConfig(registryDir: string): HubConfig {
  const cfgPath = path.join(registryDir, "hub.config.json");
  return JSON.parse(fs.readFileSync(cfgPath, "utf8")) as HubConfig;
}

export function loadAllAppManifests(registryDir: string): {
  apps: AppManifest[];
  errors: Array<{ file: string; errors: string[] }>;
} {
  const appsDir = path.join(registryDir, "apps");
  if (!fs.existsSync(appsDir)) {
    return { apps: [], errors: [] };
  }

  const files = fs
    .readdirSync(appsDir)
    .filter((f) => f.endsWith(".json"))
    .sort();

  const apps: AppManifest[] = [];
  const errors: Array<{ file: string; errors: string[] }> = [];

  for (const file of files) {
    const fullPath = path.join(appsDir, file);
    try {
      const parsed = JSON.parse(fs.readFileSync(fullPath, "utf8")) as AppManifest;
      const validationErrors = validateAppManifest(parsed);
      if (validationErrors.length > 0) {
        errors.push({ file, errors: validationErrors });
      } else {
        parsed.releases = [...parsed.releases].sort((a, b) =>
          compareSemver(b.version, a.version)
        );
        apps.push(parsed);
      }
    } catch (err) {
      errors.push({
        file,
        errors: [`Failed to parse JSON: ${err instanceof Error ? err.message : String(err)}`]
      });
    }
  }

  return { apps, errors };
}

export function buildUnifiedCatalog(registryDir: string): UnifiedCatalog {
  const hub = loadHubConfig(registryDir);
  const { apps, errors } = loadAllAppManifests(registryDir);
  if (errors.length > 0) {
    const details = errors
      .map((e) => `  - ${e.file}:\n      ${e.errors.join("\n      ")}`)
      .join("\n");
    throw new Error(`Registry validation failed:\n${details}`);
  }

  let managerReleases: AppRelease[] = [];
  const managerPath = path.join(registryDir, "manager.json");
  if (fs.existsSync(managerPath)) {
    const raw = JSON.parse(fs.readFileSync(managerPath, "utf8")) as ManagerRegistryFile;
    managerReleases = [...(raw.releases ?? [])].sort((a, b) =>
      compareSemver(b.version, a.version)
    );
  }

  const latestStable = managerReleases.find((r) => r.channel === "stable") ?? null;
  const latestBeta = managerReleases[0] ?? null;

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    hubName: hub.hubName,
    github: hub.github,
    auth: hub.auth,
    manager: {
      latestStable,
      latestBeta
    },
    apps
  };
}

export interface UpsertReleaseOptions {
  registryDir: string;
  appId: string; // or "manager"
  version: string;
  channel: ReleaseChannel;
  changelog: string;
  tag: string;
  repoOverride?: string;
  artifacts: Array<{
    platform: PlatformTarget;
    filePath: string;
    launchTarget?: string;
    modTargetSubdir?: string;
  }>;
}

export function upsertReleaseFromLocalFiles(opts: UpsertReleaseOptions): AppRelease {
  const hub = loadHubConfig(opts.registryDir);
  const repo = opts.repoOverride ?? `${hub.github.owner}/${hub.github.repo}`;

  const platforms: Partial<Record<PlatformTarget, ArtifactAsset>> = {};
  for (const item of opts.artifacts) {
    const { sha256, size } = computeFileSha256(item.filePath);
    const fileName = path.basename(item.filePath);
    platforms[item.platform] = {
      url: `https://github.com/${repo}/releases/download/${encodeURIComponent(opts.tag)}/${encodeURIComponent(fileName)}`,
      githubRepo: repo,
      fileName,
      format: inferPackageFormat(fileName),
      size,
      sha256,
      ...(item.launchTarget ? { launchTarget: item.launchTarget } : {}),
      ...(item.modTargetSubdir ? { modTargetSubdir: item.modTargetSubdir } : {})
    };
  }

  const newRelease: AppRelease = {
    version: opts.version,
    channel: opts.channel,
    publishedAt: new Date().toISOString(),
    changelog: opts.changelog,
    platforms
  };

  if (opts.appId === "manager") {
    const managerPath = path.join(opts.registryDir, "manager.json");
    const doc: ManagerRegistryFile = fs.existsSync(managerPath)
      ? (JSON.parse(fs.readFileSync(managerPath, "utf8")) as ManagerRegistryFile)
      : { releases: [] };
    doc.releases = [
      newRelease,
      ...doc.releases.filter((r) => r.version !== opts.version)
    ].sort((a, b) => compareSemver(b.version, a.version));
    fs.writeFileSync(managerPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
    return newRelease;
  }

  const appPath = path.join(opts.registryDir, "apps", `${opts.appId}.json`);
  if (!fs.existsSync(appPath)) {
    throw new Error(`App manifest not found at ${appPath}. Create the app metadata file first.`);
  }
  const manifest = JSON.parse(fs.readFileSync(appPath, "utf8")) as AppManifest;
  manifest.releases = [
    newRelease,
    ...manifest.releases.filter((r) => r.version !== opts.version)
  ].sort((a, b) => compareSemver(b.version, a.version));
  fs.writeFileSync(appPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  return newRelease;
}
