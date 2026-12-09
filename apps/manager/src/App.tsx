import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Download,
  Gamepad2,
  Layers,
  Lock,
  Play,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  User,
  ArrowUpCircle
} from "lucide-react";
import type {
  AppManifest,
  InstalledAppRecord,
  ManagerSettings,
  ReleaseChannel,
  UnifiedCatalog,
  UserSession
} from "@dfg/shared";
import {
  isTauriRuntime,
  managerApi,
  type DownloadProgressEvent,
  type ManagerUpdateStatus,
  type PlatformInfo
} from "./services/bridge";
import {
  computeAppStatus,
  formatBytes,
  getSupportedPlatformBadges
} from "./utils/format";
import { AppDetailModal } from "./components/AppDetailModal";
import { AuthView } from "./components/AuthView";
import { SettingsView } from "./components/SettingsView";

type NavSection = "library" | "updates" | "downloads" | "account" | "settings";
type KindFilter = "all" | "game" | "app" | "mods" | "installed";

export const App: React.FC = () => {
  const [section, setSection] = useState<NavSection>("library");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [search, setSearch] = useState("");
  const [platform, setPlatform] = useState<PlatformInfo>({
    os: "windows",
    arch: "x86_64",
    target: "windows-x86_64",
    isMobile: false,
    managerVersion: "1.0.0"
  });
  const [settings, setSettings] = useState<ManagerSettings | null>(null);
  const [session, setSession] = useState<UserSession | null>(null);
  const [catalog, setCatalog] = useState<UnifiedCatalog | null>(null);
  const [installedList, setInstalledList] = useState<InstalledAppRecord[]>([]);
  const [managerUpdate, setManagerUpdate] = useState<ManagerUpdateStatus | null>(null);
  const [selectedApp, setSelectedApp] = useState<AppManifest | null>(null);
  const [progressMap, setProgressMap] = useState<Record<string, DownloadProgressEvent>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const installedMap = useMemo(() => {
    const map: Record<string, InstalledAppRecord> = {};
    for (const rec of installedList) map[rec.appId] = rec;
    return map;
  }, [installedList]);

  const refreshHub = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [plat, cfg, sess, installed] = await Promise.all([
        managerApi.getPlatformInfo(),
        managerApi.getSettings(),
        managerApi.getSession(),
        managerApi.getInstalledApps()
      ]);
      setPlatform(plat);
      setSettings(cfg);
      setSession(sess);
      setInstalledList(installed);

      const cat = await managerApi.fetchCatalog();
      setCatalog(cat);

      try {
        const upd = await managerApi.checkManagerUpdate();
        setManagerUpdate(upd);
      } catch {
        // non-fatal
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshHub();
    let unlisten: (() => void) | undefined;
    void managerApi.onDownloadProgress((evt) => {
      setProgressMap((prev) => ({ ...prev, [evt.appId]: evt }));
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [refreshHub]);

  const defaultChannel: ReleaseChannel = settings?.defaultChannel ?? "stable";
  const perAppChannels = settings?.perAppChannels ?? {};

  const enrichedApps = useMemo(() => {
    if (!catalog) return [];
    return catalog.apps.map((app) => ({
      app,
      status: computeAppStatus(app, installedMap, defaultChannel, perAppChannels, platform.target)
    }));
  }, [catalog, installedMap, defaultChannel, perAppChannels, platform.target]);

  const updatesCount = useMemo(
    () =>
      enrichedApps.filter((e) => e.status.hasUpdate).length +
      (managerUpdate?.updateAvailable ? 1 : 0),
    [enrichedApps, managerUpdate]
  );

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedApps.filter(({ app, status }) => {
      if (section === "updates" && !status.hasUpdate) return false;
      if (section === "library") {
        if (kindFilter === "game" && app.kind !== "game") return false;
        if (kindFilter === "app" && app.kind !== "app") return false;
        if (kindFilter === "mods" && app.kind !== "mod" && app.kind !== "asset-pack") return false;
        if (kindFilter === "installed" && !status.installed) return false;
      }
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.tagline.toLowerCase().includes(q) ||
        app.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [enrichedApps, section, kindFilter, search]);

  const handleGlobalChannel = async (ch: ReleaseChannel) => {
    if (!settings) return;
    const saved = await managerApi.saveSettings({ ...settings, defaultChannel: ch });
    setSettings(saved);
  };

  const handleSetAppChannel = async (appId: string, ch: ReleaseChannel | "inherit") => {
    if (!settings) return;
    const nextPerApp = { ...settings.perAppChannels };
    if (ch === "inherit") delete nextPerApp[appId];
    else nextPerApp[appId] = ch;
    const saved = await managerApi.saveSettings({ ...settings, perAppChannels: nextPerApp });
    setSettings(saved);
  };

  const handleInstall = async (appId: string, version: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await managerApi.installApp(appId, version);
      const updated = await managerApi.getInstalledApps();
      setInstalledList(updated);
      if (res.message) setNotice(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      setProgressMap((prev) => ({
        ...prev,
        [appId]: {
          appId,
          version,
          stage: "error",
          downloadedBytes: prev[appId]?.downloadedBytes ?? 0,
          totalBytes: prev[appId]?.totalBytes ?? 0,
          percent: 0,
          message: msg
        }
      }));
    }
  };

  const handleUninstall = async (appId: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await managerApi.uninstallApp(appId, installedMap[appId]);
      const updated = await managerApi.getInstalledApps();
      setInstalledList(updated);
      if (res.message) setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLaunch = async (appId: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await managerApi.launchApp(appId, installedMap[appId]);
      if (res.message) setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSelfUpdate = async () => {
    setError(null);
    setNotice(null);
    try {
      const msg = await managerApi.installManagerSelfUpdate();
      setNotice(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">DF</div>
          <div>
            <div className="brand-title">{catalog?.hubName ?? "DFGaming Hub"}</div>
            <div className="brand-sub">v{platform.managerVersion} · {platform.target}</div>
          </div>
        </div>

        <nav className="nav-list">
          <button
            className={`nav-btn ${section === "library" ? "active" : ""}`}
            onClick={() => setSection("library")}
          >
            <span className="nav-btn-left">
              <Gamepad2 size={17} /> Library & Store
            </span>
            <span className="pill">{catalog?.apps.length ?? 0}</span>
          </button>

          <button
            className={`nav-btn ${section === "updates" ? "active" : ""}`}
            onClick={() => setSection("updates")}
          >
            <span className="nav-btn-left">
              <ArrowUpCircle size={17} /> Updates
            </span>
            {updatesCount > 0 && <span className="pill pill-accent">{updatesCount}</span>}
          </button>

          <button
            className={`nav-btn ${section === "downloads" ? "active" : ""}`}
            onClick={() => setSection("downloads")}
          >
            <span className="nav-btn-left">
              <Download size={17} /> Downloads
            </span>
            <span className="pill">{Object.keys(progressMap).length}</span>
          </button>

          <button
            className={`nav-btn ${section === "account" ? "active" : ""}`}
            onClick={() => setSection("account")}
          >
            <span className="nav-btn-left">
              <User size={17} /> {session ? session.username : "Account & Access"}
            </span>
          </button>

          <button
            className={`nav-btn ${section === "settings" ? "active" : ""}`}
            onClick={() => setSection("settings")}
          >
            <span className="nav-btn-left">
              <Settings size={17} /> Settings
            </span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div>
            <strong>Runtime:</strong> {isTauriRuntime() ? "Native Tauri v2" : "Web Preview"}
          </div>
          <div>
            <strong>Hub:</strong> {settings?.hubRepo ?? "webmastjustin/dfgaming-hub"}
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="search-box">
            <Search size={16} color="#94a3b8" />
            <input
              placeholder="Search DFGaming games, apps, or mods..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="topbar-controls">
            <div className="segmented" title="Release channel">
              <button
                className={defaultChannel === "stable" ? "active" : ""}
                onClick={() => void handleGlobalChannel("stable")}
              >
                Stable
              </button>
              <button
                className={defaultChannel === "beta" ? "active" : ""}
                onClick={() => void handleGlobalChannel("beta")}
              >
                Beta
              </button>
            </div>

            <button className="btn" onClick={() => void refreshHub()} disabled={loading}>
              <RefreshCw size={15} /> {loading ? "Syncing..." : "Sync Hub"}
            </button>
          </div>
        </header>

        <div className="content">
          {managerUpdate?.updateAvailable && (
            <div className="banner">
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <Sparkles size={20} color="#38bdf8" />
                <div>
                  <strong>
                    DFGaming Manager v{managerUpdate.latestVersion} is available (
                    {managerUpdate.channel})
                  </strong>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    {managerUpdate.changelog}
                  </div>
                </div>
              </div>
              <button className="btn btn-primary" onClick={() => void handleSelfUpdate()}>
                Update Manager
              </button>
            </div>
          )}

          {notice && (
            <div
              style={{
                padding: "12px 16px",
                borderRadius: 12,
                background: "rgba(56, 189, 248, 0.14)",
                border: "1px solid rgba(56, 189, 248, 0.35)",
                color: "#bae6fd",
                fontSize: 13
              }}
            >
              {notice}
            </div>
          )}

          {error && (
            <div
              style={{
                padding: "12px 16px",
                borderRadius: 12,
                background: "rgba(248, 113, 113, 0.14)",
                border: "1px solid rgba(248, 113, 113, 0.35)",
                color: "#fecaca",
                fontSize: 13
              }}
            >
              {error}
            </div>
          )}

          {(section === "library" || section === "updates") && (
            <>
              {section === "library" && (
                <div className="filter-row">
                  {(
                    [
                      ["all", "All Catalog"],
                      ["game", "Games"],
                      ["app", "Apps"],
                      ["mods", "Mods & Packs"],
                      ["installed", "Installed"]
                    ] as Array<[KindFilter, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      className={`chip ${kindFilter === key ? "active" : ""}`}
                      onClick={() => setKindFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {filteredApps.length === 0 && !(section === "updates" && managerUpdate?.updateAvailable) ? (
                <div className="card" style={{ textAlign: "center", padding: 40 }}>
                  <p style={{ margin: 0, color: "var(--text-muted)" }}>
                    {section === "updates"
                      ? "All installed DFGaming apps and mods are up to date."
                      : "No apps matched your current filter."}
                  </p>
                </div>
              ) : filteredApps.length > 0 ? (
                <div className="app-grid">
                  {filteredApps.map(({ app, status }) => {
                    const prog = progressMap[app.id];
                    const busy =
                      prog &&
                      (prog.stage === "downloading" ||
                        prog.stage === "verifying" ||
                        prog.stage === "installing");
                    const osBadges = getSupportedPlatformBadges(app);

                    return (
                      <article
                        key={app.id}
                        className="card"
                        style={{ cursor: "pointer" }}
                        onClick={() => setSelectedApp(app)}
                      >
                        <div className="card-head">
                          <div style={{ display: "flex", gap: 12 }}>
                            <div className="app-avatar">{app.name.slice(0, 2).toUpperCase()}</div>
                            <div>
                              <h3 className="card-title">{app.name}</h3>
                              <p className="card-tagline">{app.tagline}</p>
                            </div>
                          </div>
                          {app.privateAccess && (
                            <span className="pill pill-beta" title="Invite-only access">
                              <Lock size={11} />
                            </span>
                          )}
                        </div>

                        <div className="meta-row">
                          <span className="pill pill-accent">
                            {app.kind === "asset-pack" || app.kind === "mod" ? (
                              <>
                                <Layers size={11} /> {app.kind}
                              </>
                            ) : (
                              app.kind
                            )}
                          </span>
                          {status.latestRelease && (
                            <span
                              className={`pill ${
                                status.latestRelease.channel === "beta" ? "pill-beta" : ""
                              }`}
                            >
                              v{status.latestRelease.version}
                            </span>
                          )}
                          {osBadges.map((os) => (
                            <span key={os} className="pill">
                              {os}
                            </span>
                          ))}
                        </div>

                        {prog?.stage === "error" && prog.message && (
                          <div style={{ fontSize: 12, color: "#fca5a5" }}>
                            Install failed: {prog.message}
                          </div>
                        )}

                        {busy && prog && (
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            <div style={{ fontSize: 12, color: "var(--accent)" }}>
                              {prog.message ?? `${prog.stage} · ${Math.round(prog.percent)}%`}
                            </div>
                            <div className="progress-track">
                              <div className="progress-fill" style={{ width: `${prog.percent}%` }} />
                            </div>
                          </div>
                        )}

                        <div className="card-actions" onClick={(e) => e.stopPropagation()}>
                          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                            {status.installed
                              ? `Installed v${status.installed.version}`
                              : status.latestArtifact
                              ? formatBytes(status.latestArtifact.size)
                              : "Unavailable on OS"}
                          </span>

                          <div style={{ display: "flex", gap: 8 }}>
                            {status.hasUpdate && status.latestRelease ? (
                              <button
                                className="btn btn-primary"
                                disabled={Boolean(busy)}
                                onClick={() =>
                                  void handleInstall(app.id, status.latestRelease!.version)
                                }
                              >
                                <ArrowUpCircle size={14} /> Update
                              </button>
                            ) : status.installed && app.kind !== "mod" && app.kind !== "asset-pack" ? (
                              <button
                                className="btn btn-primary"
                                onClick={() => void handleLaunch(app.id)}
                              >
                                <Play size={14} /> Play
                              </button>
                            ) : (
                              <button
                                className="btn btn-primary"
                                disabled={!status.isCompatible || Boolean(busy)}
                                onClick={() =>
                                  status.latestRelease &&
                                  void handleInstall(app.id, status.latestRelease.version)
                                }
                              >
                                <Download size={14} />{" "}
                                {status.installed ? "Installed" : "Install"}
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : null}
            </>
          )}

          {section === "downloads" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 760 }}>
              <h2 style={{ margin: 0 }}>Downloads & Verification Queue</h2>
              {Object.values(progressMap).length === 0 ? (
                <div className="card" style={{ color: "var(--text-muted)" }}>
                  No active or recent transfers yet. Install an app or mod from the Library to track
                  SHA-256 verified downloads here.
                </div>
              ) : (
                Object.values(progressMap).map((item) => (
                  <div key={item.appId} className="card">
                    <div className="card-head">
                      <div>
                        <strong>{item.appId}</strong> · v{item.version}
                      </div>
                      <span
                        className={`pill ${
                          item.stage === "completed"
                            ? "pill-success"
                            : item.stage === "error" || item.stage === "cancelled"
                            ? "pill-danger"
                            : "pill-accent"
                        }`}
                      >
                        {item.stage}
                      </span>
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${item.percent}%` }} />
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      {item.message ??
                        `${formatBytes(item.downloadedBytes)} / ${formatBytes(item.totalBytes)}`}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {section === "account" && settings && (
            <AuthView
              settings={settings}
              session={session}
              onSessionChange={(s) => {
                setSession(s);
                void refreshHub();
              }}
              onSettingsChange={setSettings}
            />
          )}

          {section === "settings" && settings && (
            <SettingsView
              settings={settings}
              platform={platform}
              onSave={async (next) => {
                const saved = await managerApi.saveSettings(next);
                setSettings(saved);
                await refreshHub();
              }}
            />
          )}
        </div>
      </main>

      <nav className="mobile-nav">
        <button
          className={section === "library" ? "active" : ""}
          onClick={() => setSection("library")}
        >
          <Gamepad2 size={18} />
          Library
        </button>
        <button
          className={section === "updates" ? "active" : ""}
          onClick={() => setSection("updates")}
        >
          <ArrowUpCircle size={18} />
          Updates {updatesCount > 0 ? `(${updatesCount})` : ""}
        </button>
        <button
          className={section === "downloads" ? "active" : ""}
          onClick={() => setSection("downloads")}
        >
          <Download size={18} />
          Downloads
        </button>
        <button
          className={section === "account" || section === "settings" ? "active" : ""}
          onClick={() => setSection(section === "account" ? "settings" : "account")}
        >
          <User size={18} />
          Account
        </button>
      </nav>

      {selectedApp && (
        <AppDetailModal
          app={selectedApp}
          installed={installedMap[selectedApp.id]}
          parentInstalled={
            selectedApp.parentAppId ? installedMap[selectedApp.parentAppId] : undefined
          }
          platformTarget={platform.target}
          effectiveChannel={perAppChannels[selectedApp.id] ?? defaultChannel}
          perAppChannelOverride={perAppChannels[selectedApp.id]}
          progress={progressMap[selectedApp.id]}
          onClose={() => setSelectedApp(null)}
          onInstall={(id, ver) => void handleInstall(id, ver)}
          onCancel={(id) => void managerApi.cancelDownload(id)}
          onLaunch={(id) => void handleLaunch(id)}
          onUninstall={(id) => void handleUninstall(id)}
          onSetAppChannel={(id, ch) => void handleSetAppChannel(id, ch)}
        />
      )}
    </div>
  );
};
