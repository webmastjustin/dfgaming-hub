use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: String,
    pub arch: String,
    pub target: String,
    pub is_mobile: bool,
    pub manager_version: String,
}

impl PlatformInfo {
    pub fn current() -> Self {
        let os = std::env::consts::OS.to_string();
        let arch = std::env::consts::ARCH.to_string();
        let target = match (os.as_str(), arch.as_str()) {
            ("windows", "x86_64") => "windows-x86_64",
            ("windows", "aarch64") => "windows-aarch64",
            ("macos", "aarch64") => "macos-aarch64",
            ("macos", "x86_64") => "macos-x86_64",
            ("android", "aarch64") => "android-arm64",
            ("android", _) => "android-universal",
            _ => "universal",
        }
        .to_string();

        Self {
            is_mobile: os == "android" || os == "ios",
            os,
            arch,
            target,
            manager_version: env!("CARGO_PKG_VERSION").to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubGithubConfig {
    pub owner: String,
    pub repo: String,
    pub catalog_release_tag: String,
    pub catalog_asset_name: String,
    pub updater_asset_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubAuthConfig {
    pub default_mode: String,
    pub supported_modes: Vec<String>,
    #[serde(default)]
    pub gateway_url: String,
    #[serde(default, alias = "githubOAuthClientId")]
    pub github_oauth_client_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactAsset {
    pub url: String,
    #[serde(default)]
    pub github_asset_id: Option<u64>,
    #[serde(default)]
    pub github_repo: Option<String>,
    pub file_name: String,
    pub format: String,
    pub size: u64,
    pub sha256: String,
    #[serde(default)]
    pub launch_target: Option<String>,
    #[serde(default)]
    pub install_args: Option<Vec<String>>,
    #[serde(default)]
    pub mod_target_subdir: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppRelease {
    pub version: String,
    pub channel: String,
    pub published_at: String,
    pub changelog: String,
    #[serde(default)]
    pub min_manager_version: Option<String>,
    pub platforms: HashMap<String, ArtifactAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppManifest {
    pub id: String,
    pub name: String,
    pub tagline: String,
    pub description: String,
    pub kind: String,
    pub developer: String,
    #[serde(default)]
    pub icon_url: Option<String>,
    #[serde(default)]
    pub banner_url: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub parent_app_id: Option<String>,
    #[serde(default)]
    pub android_package_id: Option<String>,
    pub source_repo: String,
    #[serde(default)]
    pub private_access: bool,
    pub releases: Vec<AppRelease>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagerSelfUpdateInfo {
    pub latest_stable: Option<AppRelease>,
    pub latest_beta: Option<AppRelease>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnifiedCatalog {
    pub schema_version: u32,
    pub generated_at: String,
    pub hub_name: String,
    pub github: HubGithubConfig,
    pub auth: HubAuthConfig,
    pub manager: ManagerSelfUpdateInfo,
    pub apps: Vec<AppManifest>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledAppRecord {
    pub app_id: String,
    pub version: String,
    pub channel: String,
    pub installed_at: String,
    pub install_path: String,
    #[serde(default)]
    pub launch_target: Option<String>,
    #[serde(default)]
    pub android_package_id: Option<String>,
    pub kind: String,
    #[serde(default)]
    pub parent_app_id: Option<String>,
    #[serde(default)]
    pub installed_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserSession {
    pub mode: String,
    pub username: String,
    #[serde(default)]
    pub email: Option<String>,
    pub role: String,
    #[serde(default)]
    pub token: Option<String>,
    #[serde(default)]
    pub expires_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagerSettings {
    pub hub_repo: String,
    pub catalog_url: String,
    pub auth_mode: String,
    pub gateway_url: String,
    pub default_channel: String,
    pub install_root: String,
    pub auto_check_updates: bool,
    #[serde(default)]
    pub per_app_channels: HashMap<String, String>,
}

impl ManagerSettings {
    pub fn default_with_install_root(install_root: String) -> Self {
        Self {
            hub_repo: "webmastjustin/dfgaming-hub".to_string(),
            catalog_url: "https://dfgaming.net/hub/catalog.json".to_string(),
            auth_mode: "public".to_string(),
            gateway_url: String::new(),
            default_channel: "stable".to_string(),
            install_root,
            auto_check_updates: true,
            per_app_channels: HashMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressEvent {
    pub app_id: String,
    pub version: String,
    pub stage: String, // "downloading" | "verifying" | "installing" | "completed" | "cancelled" | "error"
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: f64,
    #[serde(default)]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagerUpdateStatus {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub channel: String,
    #[serde(default)]
    pub changelog: Option<String>,
    #[serde(default)]
    pub artifact: Option<ArtifactAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubDeviceCodeResponse {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}
