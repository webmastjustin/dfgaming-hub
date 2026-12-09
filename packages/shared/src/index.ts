export type PlatformTarget =
  | "windows-x86_64"
  | "windows-aarch64"
  | "macos-aarch64"
  | "macos-x86_64"
  | "android-arm64"
  | "android-universal"
  | "universal";

export type ReleaseChannel = "stable" | "beta";

export type AppKind = "game" | "app" | "mod" | "asset-pack";

export type PackageFormat =
  | "zip"
  | "exe"
  | "msi"
  | "dmg"
  | "app-tar-gz"
  | "apk"
  | "pak";

export type AuthMode = "public" | "github-token" | "invite-gateway";

export interface HubConfig {
  hubName: string;
  github: {
    owner: string;
    repo: string;
    catalogReleaseTag: string;
    catalogAssetName: string;
    updaterAssetName: string;
  };
  auth: {
    defaultMode: AuthMode;
    supportedModes: AuthMode[];
    gatewayUrl: string;
    githubOauthClientId?: string;
    githubOAuthClientId?: string;
  };
  channels: ReleaseChannel[];
  defaultChannel: ReleaseChannel;
}

export interface ArtifactAsset {
  /** Direct HTTPS download URL (GitHub Release browser_download_url or API asset URL) */
  url: string;
  /** Optional GitHub Release API asset ID for authenticated private-repo downloads */
  githubAssetId?: number;
  /** Optional GitHub repo override (owner/repo) if hosted in a separate game repo */
  githubRepo?: string;
  /** File name on disk */
  fileName: string;
  /** Installer/archive format */
  format: PackageFormat;
  /** File size in bytes */
  size: number;
  /** Lowercase hex SHA-256 checksum */
  sha256: string;
  /** Executable relative path (for portable zip/tar) or Android packageId (e.g. com.dfgaming.game) */
  launchTarget?: string;
  /** Silent installer CLI flags for .exe/.msi when applicable */
  installArgs?: string[];
  /** Relative path inside parent app directory for mods/patches/asset packs */
  modTargetSubdir?: string;
}

export interface AppRelease {
  version: string;
  channel: ReleaseChannel;
  publishedAt: string;
  changelog: string;
  minManagerVersion?: string;
  /** Platform-specific artifacts keyed by PlatformTarget */
  platforms: Partial<Record<PlatformTarget, ArtifactAsset>>;
}

export interface AppManifest {
  id: string;
  name: string;
  tagline: string;
  description: string;
  kind: AppKind;
  developer: string;
  iconUrl?: string;
  bannerUrl?: string;
  tags: string[];
  /** Required parent app ID when kind is "mod" or "asset-pack" */
  parentAppId?: string;
  /** Android package identifier if this app ships an Android build */
  androidPackageId?: string;
  /** GitHub repository ("owner/repo") where releases for this app live */
  sourceRepo: string;
  /** If true, requires authenticated user session */
  privateAccess?: boolean;
  /** Release history ordered newest first */
  releases: AppRelease[];
}

export interface ManagerSelfUpdateInfo {
  latestStable: AppRelease | null;
  latestBeta: AppRelease | null;
}

export interface UnifiedCatalog {
  schemaVersion: 1;
  generatedAt: string;
  hubName: string;
  github: HubConfig["github"];
  auth: HubConfig["auth"];
  manager: ManagerSelfUpdateInfo;
  apps: AppManifest[];
}

export interface InstalledAppRecord {
  appId: string;
  version: string;
  channel: ReleaseChannel;
  installedAt: string;
  installPath: string;
  launchTarget?: string;
  androidPackageId?: string;
  kind: AppKind;
  parentAppId?: string;
  /** Tracked file list for clean mod/asset-pack uninstallation */
  installedFiles?: string[];
}

export interface UserSession {
  mode: AuthMode;
  username: string;
  email?: string;
  role: "admin" | "member" | "guest";
  token?: string;
  expiresAt?: string;
}

export interface ManagerSettings {
  hubRepo: string;
  catalogUrl: string;
  authMode: AuthMode;
  gatewayUrl: string;
  defaultChannel: ReleaseChannel;
  installRoot: string;
  autoCheckUpdates: boolean;
  perAppChannels: Record<string, ReleaseChannel>;
}

/**
 * Lightweight semantic version comparison supporting prerelease identifiers (e.g. 1.2.0-beta.1 < 1.2.0).
 * Returns >0 if a > b, <0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const parse = (v: string) => {
    const clean = v.trim().replace(/^v/i, "");
    const [core, pre] = clean.split("-", 2);
    const parts = core.split(".").map((n) => Number.parseInt(n, 10) || 0);
    while (parts.length < 3) parts.push(0);
    return { parts, pre: pre ?? null };
  };

  const pa = parse(a);
  const pb = parse(b);

  for (let i = 0; i < 3; i++) {
    if (pa.parts[i] !== pb.parts[i]) {
      return pa.parts[i] - pb.parts[i];
    }
  }

  if (pa.pre === pb.pre) return 0;
  if (pa.pre === null) return 1;
  if (pb.pre === null) return -1;

  const aIds = pa.pre.split(".");
  const bIds = pb.pre.split(".");
  const len = Math.max(aIds.length, bIds.length);
  for (let i = 0; i < len; i++) {
    const ai = aIds[i];
    const bi = bIds[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    const aNum = /^\d+$/.test(ai) ? Number(ai) : null;
    const bNum = /^\d+$/.test(bi) ? Number(bi) : null;
    if (aNum !== null && bNum !== null && aNum !== bNum) return aNum - bNum;
    if (ai !== bi) return ai < bi ? -1 : 1;
  }
  return 0;
}

export function selectLatestRelease(
  releases: AppRelease[],
  channel: ReleaseChannel,
  platform: PlatformTarget
): AppRelease | null {
  const matching = releases.filter((rel) => {
    const channelOk = channel === "beta" ? true : rel.channel === "stable";
    const asset =
      rel.platforms[platform] ??
      (platform.startsWith("android-") ? rel.platforms["android-universal"] : undefined) ??
      rel.platforms["universal"];
    return channelOk && Boolean(asset);
  });

  if (matching.length === 0) return null;
  return [...matching].sort((a, b) => compareSemver(b.version, a.version))[0];
}

export function resolveArtifactForPlatform(
  release: AppRelease,
  platform: PlatformTarget
): ArtifactAsset | null {
  return (
    release.platforms[platform] ??
    (platform.startsWith("android-") ? release.platforms["android-universal"] : undefined) ??
    release.platforms["universal"] ??
    null
  );
}

export function validateAppManifest(manifest: unknown): string[] {
  const errors: string[] = [];
  if (!manifest || typeof manifest !== "object") {
    return ["Manifest must be a JSON object"];
  }
  const m = manifest as Partial<AppManifest>;
  if (!m.id || !/^[a-z0-9-]+$/.test(m.id)) {
    errors.push(`Invalid or missing id (must match /^[a-z0-9-]+$/): ${String(m.id)}`);
  }
  if (!m.name || typeof m.name !== "string") errors.push("Missing app name");
  if (!m.kind || !["game", "app", "mod", "asset-pack"].includes(m.kind)) {
    errors.push(`Invalid kind: ${String(m.kind)}`);
  }
  if ((m.kind === "mod" || m.kind === "asset-pack") && !m.parentAppId) {
    errors.push(`Mod/asset-pack '${m.id ?? "unknown"}' must specify parentAppId`);
  }
  if (!m.sourceRepo || !m.sourceRepo.includes("/")) {
    errors.push("Missing or invalid sourceRepo (expected 'owner/repo')");
  }
  if (!Array.isArray(m.releases) || m.releases.length === 0) {
    errors.push("Manifest must contain at least one release");
  } else {
    for (const [idx, rel] of m.releases.entries()) {
      if (!rel.version) errors.push(`releases[${idx}]: missing version`);
      if (rel.channel !== "stable" && rel.channel !== "beta") {
        errors.push(`releases[${idx}]: invalid channel '${String(rel.channel)}'`);
      }
      if (!rel.platforms || Object.keys(rel.platforms).length === 0) {
        errors.push(`releases[${idx}]: must define at least one platform asset`);
      } else {
        for (const [plat, asset] of Object.entries(rel.platforms)) {
          if (!asset) continue;
          if (!asset.url) errors.push(`releases[${idx}].platforms.${plat}: missing url`);
          if (!asset.fileName) errors.push(`releases[${idx}].platforms.${plat}: missing fileName`);
          if (!asset.sha256 || !/^[a-f0-9]{64}$/i.test(asset.sha256)) {
            errors.push(`releases[${idx}].platforms.${plat}: sha256 must be a 64-char hex digest`);
          }
        }
      }
    }
  }
  return errors;
}
