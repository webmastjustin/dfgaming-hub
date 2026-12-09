import { describe, expect, it } from "vitest";
import { computeAppStatus, formatBytes, getSupportedPlatformBadges } from "./format";
import { DEMO_CATALOG } from "../services/demoCatalog";

describe("manager UI helpers", () => {
  it("formats byte sizes cleanly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024 * 1024 * 470)).toBe("470 MB");
  });

  it("detects updates across stable and beta channels", () => {
    const arena = DEMO_CATALOG.apps[0];
    const installed = {
      "dfg-arena": {
        appId: "dfg-arena",
        version: "1.1.4",
        channel: "stable" as const,
        installedAt: "2026-12-01T00:00:00Z",
        installPath: "C:\\DFG\\arena",
        kind: "game" as const
      }
    };

    const stableStatus = computeAppStatus(arena, installed, "stable", {}, "windows-x86_64");
    expect(stableStatus.hasUpdate).toBe(false);
    expect(stableStatus.latestRelease?.version).toBe("1.1.4");

    const betaStatus = computeAppStatus(arena, installed, "beta", {}, "windows-x86_64");
    expect(betaStatus.hasUpdate).toBe(true);
    expect(betaStatus.latestRelease?.version).toBe("1.2.0-beta.1");
  });

  it("extracts supported OS badges", () => {
    const badges = getSupportedPlatformBadges(DEMO_CATALOG.apps[0]);
    expect(badges).toEqual(expect.arrayContaining(["Windows", "macOS", "Android"]));
  });
});
