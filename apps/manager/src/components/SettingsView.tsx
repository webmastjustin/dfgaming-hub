import React, { useState } from "react";
import { Save } from "lucide-react";
import type { ManagerSettings, ReleaseChannel } from "@dfg/shared";
import { getAndroidBridge, isTauriRuntime, type PlatformInfo } from "../services/bridge";

interface SettingsViewProps {
  settings: ManagerSettings;
  platform: PlatformInfo;
  onSave: (settings: ManagerSettings) => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ settings, platform, onSave }) => {
  const [draft, setDraft] = useState<ManagerSettings>(settings);
  const [savedBanner, setSavedBanner] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave(draft);
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 2500);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 720 }}>
      <div>
        <h2 style={{ margin: "0 0 6px" }}>Hub & Manager Settings</h2>
        <p style={{ margin: 0, color: "var(--text-muted)", fontSize: 14 }}>
          Point every platform to the exact same GitHub Releases hub so pushing updates refreshes
          Windows, macOS, and Android simultaneously.
        </p>
      </div>

      <form className="card form-grid" onSubmit={handleSubmit}>
        <div className="field">
          <label>GitHub Hub Repository (owner/repo)</label>
          <input
            value={draft.hubRepo}
            onChange={(e) => {
              const repo = e.target.value;
              setDraft({
                ...draft,
                hubRepo: repo,
                catalogUrl: `https://github.com/${repo}/releases/download/catalog-latest/catalog.json`
              });
            }}
          />
        </div>

        <div className="field">
          <label>Unified Catalog Feed URL</label>
          <input
            value={draft.catalogUrl}
            onChange={(e) => setDraft({ ...draft, catalogUrl: e.target.value })}
          />
        </div>

        <div className="field">
          <label>Invite Auth Gateway URL (optional)</label>
          <input
            value={draft.gatewayUrl}
            onChange={(e) => setDraft({ ...draft, gatewayUrl: e.target.value })}
            placeholder="https://auth.dfgaming.gg"
          />
        </div>

        <div className="field">
          <label>Default Release Channel</label>
          <select
            value={draft.defaultChannel}
            onChange={(e) =>
              setDraft({ ...draft, defaultChannel: e.target.value as ReleaseChannel })
            }
          >
            <option value="stable">Stable (Recommended)</option>
            <option value="beta">Beta (Early previews & pre-releases)</option>
          </select>
        </div>

        {!platform.isMobile && (
          <div className="field">
            <label>Desktop Install Root Directory</label>
            <input
              value={draft.installRoot}
              onChange={(e) => setDraft({ ...draft, installRoot: e.target.value })}
            />
          </div>
        )}

        <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14 }}>
          <input
            type="checkbox"
            checked={draft.autoCheckUpdates}
            onChange={(e) => setDraft({ ...draft, autoCheckUpdates: e.target.checked })}
          />
          Automatically check for App Manager & game updates on launch
        </label>

        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button className="btn btn-primary" type="submit">
            <Save size={15} /> Save Settings
          </button>
          {savedBanner && <span className="pill pill-success">Saved</span>}
        </div>
      </form>

      <div className="card" style={{ fontSize: 13, color: "var(--text-muted)" }}>
        <strong>Device Runtime Diagnostics</strong>
        <div>
          OS: <code>{platform.os}</code> · Arch: <code>{platform.arch}</code> · Target:{" "}
          <code>{platform.target}</code> · Manager: <code>v{platform.managerVersion}</code>
        </div>
        <div>
          Runtime: <code>{isTauriRuntime() ? "Native Tauri v2" : "Web Preview"}</code> · Android
          Bridge: <code>{getAndroidBridge() ? "Active (DFGAndroid)" : "Not present"}</code>
        </div>
      </div>
    </div>
  );
};
