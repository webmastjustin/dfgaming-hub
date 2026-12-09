use crate::catalog::build_http_client;
use crate::models::{GitHubDeviceCodeResponse, UserSession};
use reqwest::header::{ACCEPT, AUTHORIZATION};
use serde_json::json;

/// Validate a GitHub Personal Access Token (PAT) or OAuth token against /user
pub async fn login_with_github_token(token: String) -> Result<UserSession, String> {
    let client = build_http_client()?;
    let resp = client
        .get("https://api.github.com/user")
        .header(AUTHORIZATION, format!("Bearer {}", token.trim()))
        .header(ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("GitHub auth network error: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("GitHub rejected token (HTTP {})", resp.status()));
    }

    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid GitHub user response: {e}"))?;

    let username = body
        .get("login")
        .and_then(|v| v.as_str())
        .ok_or("Missing GitHub login username")?
        .to_string();
    let email = body
        .get("email")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    Ok(UserSession {
        mode: "github-token".to_string(),
        username,
        email,
        role: "member".to_string(),
        token: Some(token.trim().to_string()),
        expires_at: None,
    })
}

/// Start GitHub OAuth Device Flow (works seamlessly on Windows, macOS, and Android)
pub async fn start_github_device_flow(
    client_id: String,
) -> Result<GitHubDeviceCodeResponse, String> {
    let client = build_http_client()?;
    let resp = client
        .post("https://github.com/login/device/code")
        .header(ACCEPT, "application/json")
        .form(&[("client_id", client_id.as_str()), ("scope", "repo read:user")])
        .send()
        .await
        .map_err(|e| format!("Failed to start GitHub device flow: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("GitHub device flow failed (HTTP {})", resp.status()));
    }

    resp.json::<GitHubDeviceCodeResponse>()
        .await
        .map_err(|e| format!("Invalid device flow response: {e}"))
}

/// Poll GitHub OAuth Device Flow until authorized
pub async fn poll_github_device_flow(
    client_id: String,
    device_code: String,
) -> Result<Option<UserSession>, String> {
    let client = build_http_client()?;
    let resp = client
        .post("https://github.com/login/oauth/access_token")
        .header(ACCEPT, "application/json")
        .form(&[
            ("client_id", client_id.as_str()),
            ("device_code", device_code.as_str()),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ])
        .send()
        .await
        .map_err(|e| format!("Polling error: {e}"))?;

    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid token poll JSON: {e}"))?;

    if let Some(access_token) = body.get("access_token").and_then(|v| v.as_str()) {
        let session = login_with_github_token(access_token.to_string()).await?;
        return Ok(Some(session));
    }

    match body.get("error").and_then(|v| v.as_str()) {
        Some("authorization_pending") | Some("slow_down") => Ok(None),
        Some(err) => Err(format!("GitHub OAuth error: {err}")),
        None => Err("Unexpected GitHub OAuth response".to_string()),
    }
}

/// Sign in to DFGaming Invite-Only Auth Gateway
pub async fn login_invite_gateway(
    gateway_url: String,
    identifier: String,
    password: String,
) -> Result<UserSession, String> {
    let client = build_http_client()?;
    let base = gateway_url.trim_end_matches('/');
    let resp = client
        .post(format!("{base}/auth/login"))
        .json(&json!({ "identifier": identifier, "password": password }))
        .send()
        .await
        .map_err(|e| format!("Gateway login failed: {e}"))?;

    let status = resp.status();
    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid gateway login response: {e}"))?;

    if !status.is_success() {
        let msg = body
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("Login failed");
        return Err(msg.to_string());
    }

    parse_gateway_session(body)
}

/// Register a new account with an invite code on DFGaming Auth Gateway
pub async fn register_invite_gateway(
    gateway_url: String,
    username: String,
    email: String,
    password: String,
    invite_code: String,
) -> Result<UserSession, String> {
    let client = build_http_client()?;
    let base = gateway_url.trim_end_matches('/');
    let resp = client
        .post(format!("{base}/auth/register"))
        .json(&json!({
            "username": username,
            "email": email,
            "password": password,
            "inviteCode": invite_code
        }))
        .send()
        .await
        .map_err(|e| format!("Gateway registration failed: {e}"))?;

    let status = resp.status();
    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid gateway registration response: {e}"))?;

    if !status.is_success() {
        let msg = body
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("Registration failed");
        return Err(msg.to_string());
    }

    parse_gateway_session(body)
}

fn parse_gateway_session(body: serde_json::Value) -> Result<UserSession, String> {
    let token = body
        .get("token")
        .and_then(|v| v.as_str())
        .ok_or("Missing session token")?
        .to_string();
    let expires_at = body
        .get("expiresAt")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let user = body.get("user").ok_or("Missing user object")?;

    Ok(UserSession {
        mode: "invite-gateway".to_string(),
        username: user
            .get("username")
            .and_then(|v| v.as_str())
            .unwrap_or("member")
            .to_string(),
        email: user
            .get("email")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        role: user
            .get("role")
            .and_then(|v| v.as_str())
            .unwrap_or("member")
            .to_string(),
        token: Some(token),
        expires_at,
    })
}
