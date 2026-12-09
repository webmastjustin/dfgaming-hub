import React, { useState } from "react";
import { KeyRound, LogOut, Shield, UserPlus } from "lucide-react";
import type { AuthMode, ManagerSettings, UserSession } from "@dfg/shared";
import { managerApi } from "../services/bridge";

interface AuthViewProps {
  settings: ManagerSettings;
  session: UserSession | null;
  onSessionChange: (session: UserSession | null) => void;
  onSettingsChange: (settings: ManagerSettings) => void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  settings,
  session,
  onSessionChange,
  onSettingsChange
}) => {
  const [tab, setTab] = useState<"login" | "register">("login");
  const [identifier, setIdentifier] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [githubToken, setGithubToken] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const switchMode = async (mode: AuthMode) => {
    const updated = await managerApi.saveSettings({ ...settings, authMode: mode });
    onSettingsChange(updated);
    setStatusMsg(`Switched hub access mode to "${mode}".`);
    setErrorMsg(null);
  };

  const handleGatewaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const nextSession =
        tab === "login"
          ? await managerApi.loginGateway(settings.gatewayUrl, identifier, password)
          : await managerApi.registerGateway(
              settings.gatewayUrl,
              username,
              email,
              password,
              inviteCode
            );
      onSessionChange(nextSession);
      setStatusMsg(`Signed in as ${nextSession.username} (${nextSession.role}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGithubTokenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const nextSession = await managerApi.loginGithubToken(githubToken);
      onSessionChange(nextSession);
      setGithubToken("");
      setStatusMsg(`Connected GitHub account @${nextSession.username}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await managerApi.logout();
    onSessionChange(null);
    setStatusMsg("Signed out.");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 720 }}>
      <div>
        <h2 style={{ margin: "0 0 6px" }}>Account & Private Access</h2>
        <p style={{ margin: 0, color: "var(--text-muted)", fontSize: 14 }}>
          Control how DFGaming Manager authenticates against public or private invite-only GitHub
          Releases across Windows, macOS, and Android.
        </p>
      </div>

      <div className="card">
        <div className="field">
          <label>Access Mode</label>
          <div className="filter-row">
            {(["public", "invite-gateway", "github-token"] as AuthMode[]).map((mode) => (
              <button
                key={mode}
                className={`chip ${settings.authMode === mode ? "active" : ""}`}
                onClick={() => switchMode(mode)}
              >
                {mode === "public"
                  ? "Public Hub"
                  : mode === "invite-gateway"
                  ? "Invite-Only Gateway"
                  : "GitHub Account / PAT"}
              </button>
            ))}
          </div>
        </div>

        {session ? (
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: 14,
              borderRadius: 12,
              background: "rgba(52, 211, 153, 0.1)",
              border: "1px solid rgba(52, 211, 153, 0.3)"
            }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{session.username}</div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                {session.email ? `${session.email} · ` : ""}
                Role: {session.role} · Mode: {session.mode}
              </div>
            </div>
            <button className="btn btn-danger" onClick={handleLogout}>
              <LogOut size={15} /> Sign Out
            </button>
          </div>
        ) : null}

        {settings.authMode === "invite-gateway" && !session && (
          <form className="form-grid" onSubmit={handleGatewaySubmit}>
            <div className="segmented" style={{ width: "fit-content" }}>
              <button
                type="button"
                className={tab === "login" ? "active" : ""}
                onClick={() => setTab("login")}
              >
                Sign In
              </button>
              <button
                type="button"
                className={tab === "register" ? "active" : ""}
                onClick={() => setTab("register")}
              >
                Redeem Invite Code
              </button>
            </div>

            <div className="field">
              <label>Gateway URL</label>
              <input
                value={settings.gatewayUrl}
                onChange={(e) =>
                  onSettingsChange({ ...settings, gatewayUrl: e.target.value })
                }
                placeholder="https://auth.dfgaming.gg or http://localhost:8787"
                required
              />
            </div>

            {tab === "login" ? (
              <div className="field">
                <label>Username or Email</label>
                <input
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                />
              </div>
            ) : (
              <>
                <div className="field">
                  <label>Invite Code</label>
                  <input
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    placeholder="DFG-XXXX-XXXX"
                    required
                  />
                </div>
                <div className="field">
                  <label>Username</label>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
              </>
            )}

            <div className="field">
              <label>Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={8}
                required
              />
            </div>

            <button className="btn btn-primary" disabled={busy} type="submit">
              {tab === "login" ? <KeyRound size={15} /> : <UserPlus size={15} />}
              {busy
                ? "Authenticating..."
                : tab === "login"
                ? "Sign In to DFGaming"
                : "Create Account with Invite"}
            </button>
          </form>
        )}

        {settings.authMode === "github-token" && !session && (
          <form className="form-grid" onSubmit={handleGithubTokenSubmit}>
            <div className="field">
              <label>GitHub Fine-Grained Token (Contents: Read-only)</label>
              <input
                type="password"
                value={githubToken}
                onChange={(e) => setGithubToken(e.target.value)}
                placeholder="github_pat_..."
                required
              />
            </div>
            <button className="btn btn-primary" disabled={busy} type="submit">
              <Shield size={15} /> {busy ? "Verifying..." : "Connect GitHub Access"}
            </button>
          </form>
        )}

        {statusMsg && <div className="pill pill-success">{statusMsg}</div>}
        {errorMsg && <div className="pill pill-danger">{errorMsg}</div>}
      </div>
    </div>
  );
};
