import type { AppManifest, InstalledAppRecord, PlatformTarget, ReleaseChannel } from "@dfg/shared";
import { compareSemver, resolveArtifactForPlatform, selectLatestRelease } from "@dfg/shared";

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / 1024 ** idx;
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatRelativeDate(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Date(ts).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
}

export function getSupportedPlatformBadges(app: AppManifest): string[] {
  const keys = new Set<string>();
  for (const rel of app.releases) {
    for (const k of Object.keys(rel.platforms)) {
      if (k.startsWith("windows")) keys.add("Windows");
      else if (k.startsWith("macos")) keys.add("macOS");
      else if (k.startsWith("android")) keys.add("Android");
      else if (k === "universal") {
        keys.add("Windows");
        keys.add("macOS");
        keys.add("Android");
      }
    }
  }
  return Array.from(keys);
}

export interface ComputedAppStatus {
  effectiveChannel: ReleaseChannel;
  latestRelease: ReturnType<typeof selectLatestRelease>;
  latestArtifact: ReturnType<typeof resolveArtifactForPlatform>;
  installed?: InstalledAppRecord;
  hasUpdate: boolean;
  isCompatible: boolean;
}

export function computeAppStatus(
  app: AppManifest,
  installedMap: Record<string, InstalledAppRecord>,
  defaultChannel: ReleaseChannel,
  perAppChannels: Record<string, ReleaseChannel>,
  platformTarget: PlatformTarget
): ComputedAppStatus {
  const effectiveChannel = perAppChannels[app.id] ?? defaultChannel;
  const latestRelease = selectLatestRelease(app.releases, effectiveChannel, platformTarget);
  const latestArtifact = latestRelease
    ? resolveArtifactForPlatform(latestRelease, platformTarget)
    : null;
  const installed = installedMap[app.id];
  const hasUpdate = Boolean(
    installed && latestRelease && compareSemver(latestRelease.version, installed.version) > 0
  );
  return {
    effectiveChannel,
    latestRelease,
    latestArtifact,
    installed,
    hasUpdate,
    isCompatible: Boolean(latestArtifact)
  };
}
