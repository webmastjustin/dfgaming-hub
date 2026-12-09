use crate::models::{
    AppRelease, ArtifactAsset, ManagerSettings, ManagerUpdateStatus, PlatformInfo, UnifiedCatalog,
    UserSession,
};
use reqwest::header::{ACCEPT, AUTHORIZATION, USER_AGENT};
use semver::Version;

pub fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(format!("DFGaming-Manager/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))
}

pub async fn fetch_unified_catalog(
    settings: &ManagerSettings,
    session: Option<&UserSession>,
) -> Result<UnifiedCatalog, String> {
    let client = build_http_client()?;

    // Mode 1: Invite Auth Gateway serves /catalog.json
    if settings.auth_mode == "invite-gateway" && !settings.gateway_url.trim().is_empty() {
        let base = settings.gateway_url.trim_end_matches('/');
        let mut req = client.get(format!("{base}/catalog.json"));
        if let Some(tok) = session.and_then(|s| s.token.as_ref()) {
            req = req.header(AUTHORIZATION, format!("Bearer {tok}"));
        }
        let resp = req
            .send()
            .await
            .map_err(|e| format!("Gateway catalog fetch failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Gateway returned HTTP {}", resp.status()));
        }
        return resp
            .json::<UnifiedCatalog>()
            .await
            .map_err(|e| format!("Invalid gateway catalog JSON: {e}"));
    }

    // Mode 2: Private GitHub Release via GitHub REST API + Bearer token
    if settings.auth_mode == "github-token" {
        if let Some(tok) = session.and_then(|s| s.token.as_ref()) {
            let rel_url = format!(
                "https://api.github.com/repos/{}/releases/tags/catalog-latest",
                settings.hub_repo
            );
            let rel_resp = client
                .get(&rel_url)
                .header(AUTHORIZATION, format!("Bearer {tok}"))
                .header(ACCEPT, "application/vnd.github+json")
                .header(USER_AGENT, "DFGaming-Manager")
                .send()
                .await
                .map_err(|e| format!("GitHub release API error: {e}"))?;

            if rel_resp.status().is_success() {
                let rel_json: serde_json::Value = rel_resp
                    .json()
                    .await
                    .map_err(|e| format!("Invalid GitHub release JSON: {e}"))?;
                if let Some(assets) = rel_json.get("assets").and_then(|a| a.as_array()) {
                    if let Some(asset_url) = assets
                        .iter()
                        .find(|a| a.get("name").and_then(|n| n.as_str()) == Some("catalog.json"))
                        .and_then(|a| a.get("url").and_then(|u| u.as_str()))
                    {
                        let asset_resp = client
                            .get(asset_url)
                            .header(AUTHORIZATION, format!("Bearer {tok}"))
                            .header(ACCEPT, "application/octet-stream")
                            .send()
                            .await
                            .map_err(|e| format!("Failed downloading private catalog: {e}"))?;
                        if asset_resp.status().is_success() {
                            return asset_resp
                                .json::<UnifiedCatalog>()
                                .await
                                .map_err(|e| format!("Invalid private catalog JSON: {e}"));
                        }
                    }
                }
            }
        }
    }

    // Mode 3: Public GitHub Release asset download URL (direct)
    let resp = client
        .get(&settings.catalog_url)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch catalog from {}: {e}", settings.catalog_url))?;
    if !resp.status().is_success() {
        return Err(format!(
            "Catalog endpoint returned HTTP {} ({})",
            resp.status(),
            settings.catalog_url
        ));
    }
    resp.json::<UnifiedCatalog>()
        .await
        .map_err(|e| format!("Failed to parse catalog JSON: {e}"))
}

pub fn resolve_asset_for_platform<'a>(
    release: &'a AppRelease,
    platform_target: &str,
) -> Option<&'a ArtifactAsset> {
    release
        .platforms
        .get(platform_target)
        .or_else(|| {
            if platform_target.starts_with("android-") {
                release.platforms.get("android-universal")
            } else {
                None
            }
        })
        .or_else(|| release.platforms.get("universal"))
}

pub fn check_manager_update_from_catalog(
    catalog: &UnifiedCatalog,
    channel: &str,
) -> ManagerUpdateStatus {
    let platform = PlatformInfo::current();
    let current = platform.manager_version.clone();
    let candidate = if channel == "beta" {
        catalog
            .manager
            .latest_beta
            .as_ref()
            .or(catalog.manager.latest_stable.as_ref())
    } else {
        catalog.manager.latest_stable.as_ref()
    };

    match candidate {
        Some(rel) => {
            let update_available = is_newer_version(&rel.version, &current);
            let artifact = resolve_asset_for_platform(rel, &platform.target).cloned();
            ManagerUpdateStatus {
                current_version: current,
                latest_version: Some(rel.version.clone()),
                update_available,
                channel: rel.channel.clone(),
                changelog: Some(rel.changelog.clone()),
                artifact,
            }
        }
        None => ManagerUpdateStatus {
            current_version: current,
            latest_version: None,
            update_available: false,
            channel: channel.to_string(),
            changelog: None,
            artifact: None,
        },
    }
}

pub fn is_newer_version(candidate: &str, current: &str) -> bool {
    let clean = |s: &str| s.trim().trim_start_matches(['v', 'V']).to_string();
    match (Version::parse(&clean(candidate)), Version::parse(&clean(current))) {
        (Ok(a), Ok(b)) => a > b,
        _ => candidate != current,
    }
}
