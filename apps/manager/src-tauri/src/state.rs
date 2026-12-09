use crate::models::{InstalledAppRecord, ManagerSettings, UnifiedCatalog, UserSession};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

pub struct AppState {
    pub data_dir: PathBuf,
    pub settings: Mutex<ManagerSettings>,
    pub installed: Mutex<HashMap<String, InstalledAppRecord>>,
    pub session: Mutex<Option<UserSession>>,
    pub cached_catalog: Mutex<Option<UnifiedCatalog>>,
    pub active_cancellations: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl AppState {
    pub fn load(data_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&data_dir);
        let default_install_root = data_dir.join("apps").to_string_lossy().to_string();

        let settings: ManagerSettings = read_json(&data_dir.join("settings.json"))
            .unwrap_or_else(|| ManagerSettings::default_with_install_root(default_install_root));

        let installed_list: Vec<InstalledAppRecord> =
            read_json(&data_dir.join("installed.json")).unwrap_or_default();
        let installed = installed_list
            .into_iter()
            .map(|r| (r.app_id.clone(), r))
            .collect();

        let session: Option<UserSession> = read_json(&data_dir.join("session.json"));
        let cached_catalog: Option<UnifiedCatalog> = read_json(&data_dir.join("catalog-cache.json"));

        Self {
            data_dir,
            settings: Mutex::new(settings),
            installed: Mutex::new(installed),
            session: Mutex::new(session),
            cached_catalog: Mutex::new(cached_catalog),
            active_cancellations: Mutex::new(HashMap::new()),
        }
    }

    pub fn save_settings(&self, settings: &ManagerSettings) -> Result<(), String> {
        write_json(&self.data_dir.join("settings.json"), settings)
    }

    pub fn save_installed(&self, map: &HashMap<String, InstalledAppRecord>) -> Result<(), String> {
        let list: Vec<&InstalledAppRecord> = map.values().collect();
        write_json(&self.data_dir.join("installed.json"), &list)
    }

    pub fn save_session(&self, session: &Option<UserSession>) -> Result<(), String> {
        let path = self.data_dir.join("session.json");
        match session {
            Some(s) => write_json(&path, s),
            None => {
                if path.exists() {
                    fs::remove_file(&path).map_err(|e| e.to_string())?;
                }
                Ok(())
            }
        }
    }

    pub fn save_catalog_cache(&self, catalog: &UnifiedCatalog) -> Result<(), String> {
        write_json(&self.data_dir.join("catalog-cache.json"), catalog)
    }
}

fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> Option<T> {
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

fn write_json<T: serde::Serialize>(path: &Path, value: &T) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let body = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    fs::write(path, body).map_err(|e| e.to_string())
}
