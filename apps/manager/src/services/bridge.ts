import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ArtifactAsset,
  InstalledAppRecord,
  ManagerSettings,
  PlatformTarget,
  UnifiedCatalog,
  UserSession
} from "@dfg/shared";
import { DEMO_CATALOG } from "./demoCatalog";

export interface PlatformInfo {
  os: string;
  arch: string;
  target: PlatformTarget;
  isMobile: boolean;
  managerVersion: string;
}

export interface DownloadProgressEvent {
  appId: string;
  version: string;
  stage: "downloading" | "verifying" | "installing" | "completed" | "cancelled" | "error";
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  message?: string;
}

export interface ManagerUpdateStatus {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  channel: string;
  changelog?: string;
  artifact?: ArtifactAsset;
}

export interface GitHubDeviceCodeResponse {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

interface NativeAndroidBridge {
  ping(): string;
  installApk(apkPath: string): string;
  launchPackage(packageId: string): string;
  getInstalledPackageInfo(packageId: string): string;
  uninstallPackage(packageId: string): string;
}

declare global {
  interface Window {
    DFGAndroid?: NativeAndroidBridge;
  }
}

export function getAndroidBridge(): NativeAndroidBridge | null {
  if (typeof window !== "undefined" && window.DFGAndroid) {
    return window.DFGAndroid;
  }
  return null;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    (isTauri() || "__TAURI_INTERNALS__" in window || Boolean(window.DFGAndroid))
  );
}

const STORAGE_PREFIX = "dfg_preview_";

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal<T>(key: string, value: T): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors in preview
  }
}

function detectWebPlatform(): PlatformInfo {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/Android/i.test(ua)) {
    return { os: "android", arch: "aarch64", target: "android-arm64", isMobile: true, managerVersion: "1.0.2" };
  }
  if (/Mac/i.test(ua)) {
    return { os: "macos", arch: "aarch64", target: "macos-aarch64", isMobile: false, managerVersion: "1.0.2" };
  }
  return { os: "windows", arch: "x86_64", target: "windows-x86_64", isMobile: false, managerVersion: "1.0.2" };
}

const DEFAULT_PREVIEW_SETTINGS: ManagerSettings = {
  hubRepo: "webmastjustin/dfgaming-hub",
  catalogUrl: "https://dfgaming.net/hub/catalog.json",
  authMode: "public",
  gatewayUrl: "http://localhost:8787",
  defaultChannel: "stable",
  installRoot: "C:\\DFGaming\\Apps",
  autoCheckUpdates: true,
  perAppChannels: {}
};

type ProgressListener = (evt: DownloadProgressEvent) => void;
const previewListeners = new Set<ProgressListener>();

export interface ActionResult {
  message?: string;
}

export const managerApi = {
  async getPlatformInfo(): Promise<PlatformInfo> {
    if (isTauriRuntime()) return invoke<PlatformInfo>("get_platform_info");
    return detectWebPlatform();
  },

  async getSettings(): Promise<ManagerSettings> {
    if (isTauriRuntime()) return invoke<ManagerSettings>("get_settings");
    return readLocal("settings", DEFAULT_PREVIEW_SETTINGS);
  },

  async saveSettings(settings: ManagerSettings): Promise<ManagerSettings> {
    if (isTauriRuntime()) return invoke<ManagerSettings>("save_settings", { settings });
    writeLocal("settings", settings);
    return settings;
  },

  async getSession(): Promise<UserSession | null> {
    if (isTauriRuntime()) return invoke<UserSession | null>("get_session");
    return readLocal<UserSession | null>("session", null);
  },

  async logout(): Promise<void> {
    if (isTauriRuntime()) return invoke("logout");
    localStorage.removeItem(STORAGE_PREFIX + "session");
  },

  async loginGithubToken(token: string): Promise<UserSession> {
    if (isTauriRuntime()) return invoke<UserSession>("login_github_token", { token });
    const res = await fetch("https://api.github.com/user", {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" }
    });
    if (!res.ok) throw new Error(`GitHub rejected token (${res.status})`);
    const user = (await res.json()) as { login: string; email?: string };
    const session: UserSession = {
      mode: "github-token",
      username: user.login,
      email: user.email,
      role: "member",
      token
    };
    writeLocal("session", session);
    return session;
  },

  async startGithubDeviceLogin(clientId: string): Promise<GitHubDeviceCodeResponse> {
    if (isTauriRuntime()) return invoke<GitHubDeviceCodeResponse>("start_github_device_login", { clientId });
    throw new Error("GitHub Device Flow requires the native Tauri desktop/Android app.");
  },

  async pollGithubDeviceLogin(clientId: string, deviceCode: string): Promise<UserSession | null> {
    if (isTauriRuntime()) {
      return invoke<UserSession | null>("poll_github_device_login", { clientId, deviceCode });
    }
    return null;
  },

  async loginGateway(gatewayUrl: string, identifier: string, password: string): Promise<UserSession> {
    if (isTauriRuntime()) {
      return invoke<UserSession>("login_gateway", { gatewayUrl, identifier, password });
    }
    const res = await fetch(`${gatewayUrl.replace(/\/$/, "")}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password })
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error ?? "Login failed");
    const session: UserSession = {
      mode: "invite-gateway",
      username: body.user.username,
      email: body.user.email,
      role: body.user.role,
      token: body.token,
      expiresAt: body.expiresAt
    };
    writeLocal("session", session);
    return session;
  },

  async registerGateway(
    gatewayUrl: string,
    username: string,
    email: string,
    password: string,
    inviteCode: string
  ): Promise<UserSession> {
    if (isTauriRuntime()) {
      return invoke<UserSession>("register_gateway", {
        gatewayUrl,
        username,
        email,
        password,
        inviteCode
      });
    }
    const res = await fetch(`${gatewayUrl.replace(/\/$/, "")}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, email, password, inviteCode })
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error ?? "Registration failed");
    const session: UserSession = {
      mode: "invite-gateway",
      username: body.user.username,
      email: body.user.email,
      role: body.user.role,
      token: body.token,
      expiresAt: body.expiresAt
    };
    writeLocal("session", session);
    return session;
  },

  async fetchCatalog(): Promise<UnifiedCatalog> {
    if (isTauriRuntime()) return invoke<UnifiedCatalog>("fetch_catalog");
    const settings = readLocal("settings", DEFAULT_PREVIEW_SETTINGS);
    const session = readLocal<UserSession | null>("session", null);
    if (settings.authMode === "invite-gateway" && settings.gatewayUrl) {
      try {
        const headers: Record<string, string> = {};
        if (session?.token) headers.Authorization = `Bearer ${session.token}`;
        const res = await fetch(`${settings.gatewayUrl.replace(/\/$/, "")}/catalog.json`, { headers });
        if (res.ok) return (await res.json()) as UnifiedCatalog;
      } catch {
        // fallback to embedded preview catalog when gateway isn't running
      }
    }
    return DEMO_CATALOG;
  },

  async getInstalledApps(): Promise<InstalledAppRecord[]> {
    if (isTauriRuntime()) return invoke<InstalledAppRecord[]>("get_installed_apps");
    return readLocal<InstalledAppRecord[]>("installed", []);
  },

  isAndroidPackageInstalled(packageId?: string): boolean | null {
    const android = getAndroidBridge();
    if (!android || !packageId) return null;
    try {
      const info = JSON.parse(android.getInstalledPackageInfo(packageId)) as {
        installed?: boolean;
      };
      return Boolean(info.installed);
    } catch {
      return null;
    }
  },

  async installApp(
    appId: string,
    version: string
  ): Promise<{ record: InstalledAppRecord; message?: string }> {
    if (isTauriRuntime()) {
      const record = await invoke<InstalledAppRecord>("install_app", { appId, version });
      const android = getAndroidBridge();
      if (android && record.installPath.toLowerCase().endsWith(".apk")) {
        const res = JSON.parse(android.installApk(record.installPath)) as {
          ok: boolean;
          status?: string;
          message?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(res.error ?? "Failed to open Android APK installer.");
        }
        return { record, message: res.message };
      }
      return { record, message: `Installed ${appId} v${version}.` };
    }

    // Simulated install in web preview mode so UI flows are testable in a desktop browser
    const catalog = await this.fetchCatalog();
    const manifest = catalog.apps.find((a) => a.id === appId);
    if (!manifest) throw new Error("App not found");
    const release = manifest.releases.find((r) => r.version === version);
    if (!release) throw new Error("Release not found");

    for (let p = 15; p <= 100; p += 25) {
      await new Promise((r) => setTimeout(r, 180));
      for (const cb of previewListeners) {
        cb({
          appId,
          version,
          stage: p < 100 ? "downloading" : "verifying",
          downloadedBytes: p * 1_000_000,
          totalBytes: 100_000_000,
          percent: Math.min(p, 100),
          message: p === 100 ? "Verifying SHA-256 checksum..." : undefined
        });
      }
    }
    await new Promise((r) => setTimeout(r, 200));
    const rec: InstalledAppRecord = {
      appId,
      version,
      channel: release.channel,
      installedAt: new Date().toISOString(),
      installPath: `C:\\DFGaming\\Apps\\${appId}`,
      kind: manifest.kind,
      parentAppId: manifest.parentAppId,
      androidPackageId: manifest.androidPackageId
    };
    const existing = readLocal<InstalledAppRecord[]>("installed", []).filter((i) => i.appId !== appId);
    writeLocal("installed", [...existing, rec]);
    for (const cb of previewListeners) {
      cb({
        appId,
        version,
        stage: "completed",
        downloadedBytes: 100_000_000,
        totalBytes: 100_000_000,
        percent: 100,
        message: "Installed successfully (preview mode)"
      });
    }
    return { record: rec, message: `Simulated install of ${appId} (browser preview mode).` };
  },

  async cancelDownload(appId: string): Promise<void> {
    if (isTauriRuntime()) return invoke("cancel_download", { appId });
  },

  async launchApp(appId: string, record?: InstalledAppRecord): Promise<ActionResult> {
    const android = getAndroidBridge();
    if (android) {
      const pkgId = record?.androidPackageId ?? record?.launchTarget ?? "";
      const launchRes = JSON.parse(android.launchPackage(pkgId)) as {
        ok: boolean;
        notInstalled?: boolean;
        error?: string;
      };
      if (launchRes.ok) {
        return { message: `Launching ${appId}...` };
      }
      // If APK was downloaded but Android install wasn't completed yet, open the APK installer automatically
      if (launchRes.notInstalled && record?.installPath?.toLowerCase().endsWith(".apk")) {
        const instRes = JSON.parse(android.installApk(record.installPath)) as {
          ok: boolean;
          message?: string;
          error?: string;
        };
        if (instRes.ok) {
          return {
            message:
              instRes.message ??
              "APK was downloaded but not yet installed on Android — opening installer now."
          };
        }
        throw new Error(instRes.error ?? launchRes.error ?? "Failed to open Android installer.");
      }
      throw new Error(launchRes.error ?? `Unable to launch ${appId} on Android.`);
    }

    if (isTauriRuntime()) {
      await invoke("launch_app", { appId });
      return { message: `Launched ${appId}.` };
    }
    return {
      message: `Preview mode: native launch for ${appId} runs inside the Windows/macOS/Android app.`
    };
  },

  async uninstallApp(appId: string, record?: InstalledAppRecord): Promise<ActionResult> {
    const android = getAndroidBridge();
    if (android) {
      const pkgId = record?.androidPackageId ?? record?.launchTarget;
      if (pkgId && this.isAndroidPackageInstalled(pkgId)) {
        android.uninstallPackage(pkgId);
      }
    }
    if (isTauriRuntime()) {
      await invoke("uninstall_app", { appId });
      return { message: `Removed ${appId}.` };
    }
    const next = readLocal<InstalledAppRecord[]>("installed", []).filter((i) => i.appId !== appId);
    writeLocal("installed", next);
    return { message: `Removed ${appId} (preview mode).` };
  },

  async checkManagerUpdate(): Promise<ManagerUpdateStatus> {
    if (isTauriRuntime()) return invoke<ManagerUpdateStatus>("check_manager_update");
    return {
      currentVersion: "1.0.1",
      latestVersion: "1.0.1",
      updateAvailable: false,
      channel: "stable"
    };
  },

  async installManagerSelfUpdate(): Promise<string> {
    if (isTauriRuntime()) return invoke<string>("install_manager_self_update");
    return "Self-update runs inside the native Windows/macOS/Android Tauri app.";
  },

  async onDownloadProgress(cb: ProgressListener): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<DownloadProgressEvent>("download-progress", (e) => cb(e.payload));
    }
    previewListeners.add(cb);
    return () => {
      previewListeners.delete(cb);
    };
  }
};
