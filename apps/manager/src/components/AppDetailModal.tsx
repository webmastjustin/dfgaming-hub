import React, { useState } from "react";
import { Download, Play, ShieldCheck, Trash2, X, Lock, Layers } from "lucide-react";
import type {
  AppManifest,
  InstalledAppRecord,
  PlatformTarget,
  ReleaseChannel
} from "@dfg/shared";
import { resolveArtifactForPlatform } from "@dfg/shared";
import type { DownloadProgressEvent } from "../services/bridge";
import { formatBytes, formatRelativeDate } from "../utils/format";

interface AppDetailModalProps {
  app: AppManifest;
  installed?: InstalledAppRecord;
  parentInstalled?: InstalledAppRecord;
  platformTarget: PlatformTarget;
  effectiveChannel: ReleaseChannel;
  perAppChannelOverride?: ReleaseChannel;
  progress?: DownloadProgressEvent;
  onClose: () => void;
  onInstall: (appId: string, version: string) => void;
  onCancel: (appId: string) => void;
  onLaunch: (appId: string) => void;
  onUninstall: (appId: string) => void;
  onSetAppChannel: (appId: string, channel: ReleaseChannel | "inherit") => void;
}

export const AppDetailModal: React.FC<AppDetailModalProps> = ({
  app,
  installed,
  parentInstalled,
  platformTarget,
  effectiveChannel,
  perAppChannelOverride,
  progress,
  onClose,
  onInstall,
  onCancel,
  onLaunch,
  onUninstall,
  onSetAppChannel
}) => {
  const compatibleReleases = app.releases.filter((r) =>
    Boolean(resolveArtifactForPlatform(r, platformTarget))
  );
  const [selectedVersion, setSelectedVersion] = useState(
    compatibleReleases[0]?.version ?? app.releases[0]?.version ?? ""
  );

  const selectedRelease =
    app.releases.find((r) => r.version === selectedVersion) ?? app.releases[0];
  const asset = selectedRelease
    ? resolveArtifactForPlatform(selectedRelease, platformTarget)
    : null;

  const isBusy =
    progress &&
    (progress.stage === "downloading" ||
      progress.stage === "verifying" ||
      progress.stage === "installing");

  const missingParent = Boolean(app.parentAppId && !parentInstalled);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
            <div className="app-avatar">{app.name.slice(0, 2).toUpperCase()}</div>
            <div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <h2 style={{ margin: 0, fontSize: 20 }}>{app.name}</h2>
                <span className="pill pill-accent">{app.kind}</span>
                {app.privateAccess && (
                  <span className="pill pill-beta">
                    <Lock size={11} /> Invite-Only
                  </span>
                )}
              </div>
              <p className="card-tagline">
                {app.developer} · {app.sourceRepo}
              </p>
            </div>
          </div>
          <button className="btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <p style={{ margin: 0, lineHeight: 1.6, color: "#cbd5e1", fontSize: 14 }}>
          {app.description}
        </p>

        {missingParent && (
          <div
            style={{
              padding: "10px 14px",
              borderRadius: 10,
              background: "rgba(251, 191, 36, 0.12)",
              border: "1px solid rgba(251, 191, 36, 0.35)",
              color: "#fde68a",
              fontSize: 13,
              display: "flex",
              alignItems: "center",
              gap: 8
            }}
          >
            <Layers size={16} />
            Install parent app <strong>{app.parentAppId}</strong> first before installing this mod
            or asset pack.
          </div>
        )}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: 12
          }}
        >
          <div className="field">
            <label>Release Channel for {app.name}</label>
            <select
              value={perAppChannelOverride ?? "inherit"}
              onChange={(e) =>
                onSetAppChannel(app.id, e.target.value as ReleaseChannel | "inherit")
              }
            >
              <option value="inherit">Inherit Global ({effectiveChannel})</option>
              <option value="stable">Stable only</option>
              <option value="beta">Beta & Stable</option>
            </select>
          </div>
          <div className="field">
            <label>Version to Install</label>
            <select
              value={selectedVersion}
              onChange={(e) => setSelectedVersion(e.target.value)}
            >
              {app.releases.map((r) => (
                <option key={r.version} value={r.version}>
                  v{r.version} ({r.channel}) — {formatRelativeDate(r.publishedAt)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {asset && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 10,
              fontSize: 12,
              color: "#94a3b8",
              padding: "10px 12px",
              borderRadius: 10,
              background: "rgba(8, 12, 20, 0.65)",
              border: "1px solid var(--border)"
            }}
          >
            <span>
              <strong>Package:</strong> {asset.fileName} ({asset.format})
            </span>
            <span>
              <strong>Size:</strong> {formatBytes(asset.size)}
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <ShieldCheck size={13} color="#34d399" />
              SHA-256: <code>{asset.sha256.slice(0, 14)}…</code>
            </span>
          </div>
        )}

        {progress?.stage === "error" && progress.message && (
          <div
            style={{
              padding: "10px 14px",
              borderRadius: 10,
              background: "rgba(248, 113, 113, 0.14)",
              border: "1px solid rgba(248, 113, 113, 0.35)",
              color: "#fecaca",
              fontSize: 13
            }}
          >
            {progress.message}
          </div>
        )}

        {isBusy && progress && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
              <span>
                {progress.message ?? `${progress.stage} (${Math.round(progress.percent)}%)`}
              </span>
              <span>
                {formatBytes(progress.downloadedBytes)} / {formatBytes(progress.totalBytes)}
              </span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progress.percent}%` }} />
            </div>
          </div>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          {isBusy ? (
            <button className="btn btn-danger" onClick={() => onCancel(app.id)}>
              Cancel Download
            </button>
          ) : (
            <>
              {installed && app.kind !== "mod" && app.kind !== "asset-pack" && (
                <button className="btn btn-primary" onClick={() => onLaunch(app.id)}>
                  <Play size={15} /> Launch v{installed.version}
                </button>
              )}
              <button
                className={installed ? "btn" : "btn btn-primary"}
                disabled={!asset || missingParent}
                onClick={() => selectedRelease && onInstall(app.id, selectedRelease.version)}
              >
                <Download size={15} />
                {!asset
                  ? `No ${platformTarget} build`
                  : installed
                  ? installed.version === selectedRelease?.version
                    ? "Reinstall"
                    : `Install v${selectedRelease?.version}`
                  : `Install v${selectedRelease?.version}`}
              </button>
              {installed && (
                <button className="btn btn-danger" onClick={() => onUninstall(app.id)}>
                  <Trash2 size={15} /> Uninstall
                </button>
              )}
            </>
          )}
        </div>

        <div>
          <h3 style={{ margin: "0 0 8px", fontSize: 14, color: "#94a3b8" }}>
            Changelog — v{selectedRelease?.version}
          </h3>
          <div className="changelog-box">{selectedRelease?.changelog || "No release notes."}</div>
        </div>
      </div>
    </div>
  );
};
