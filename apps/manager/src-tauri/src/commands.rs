use crate::auth;
use crate::catalog::{
    check_manager_update_from_catalog, fetch_unified_catalog, resolve_asset_for_platform,
};
use crate::installer;
use crate::models::{
    DownloadProgressEvent, GitHubDeviceCodeResponse, InstalledAppRecord, ManagerSettings,
    ManagerUpdateStatus, PlatformInfo, UnifiedCatalog, UserSession,
};
use crate::state::AppState;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

#[tauri::command]
pub fn get_platform_info() -> PlatformInfo {
    PlatformInfo::current()
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<ManagerSettings, String> {
    state
        .settings
        .lock()
        .map(|s| s.clone())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_settings(
    state: State<'_, AppState>,
    settings: ManagerSettings,
) -> Result<ManagerSettings, String> {
    state.save_settings(&settings)?;
    let mut guard = state.settings.lock().map_err(|e| e.to_string())?;
    *guard = settings.clone();
    Ok(settings)
}

#[tauri::command]
pub fn get_session(state: State<'_, AppState>) -> Result<Option<UserSession>, String> {
    state
        .session
        .lock()
        .map(|s| s.clone())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn logout(state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = state.session.lock().map_err(|e| e.to_string())?;
    *guard = None;
    state.save_session(&None)
}

#[tauri::command]
pub async fn login_github_token(
    state: State<'_, AppState>,
    token: String,
) -> Result<UserSession, String> {
    let session = auth::login_with_github_token(token).await?;
    {
        let mut guard = state.session.lock().map_err(|e| e.to_string())?;
        *guard = Some(session.clone());
    }
    state.save_session(&Some(session.clone()))?;
    Ok(session)
}

#[tauri::command]
pub async fn start_github_device_login(
    client_id: String,
) -> Result<GitHubDeviceCodeResponse, String> {
    auth::start_github_device_flow(client_id).await
}

#[tauri::command]
pub async fn poll_github_device_login(
    state: State<'_, AppState>,
    client_id: String,
    device_code: String,
) -> Result<Option<UserSession>, String> {
    let maybe_session = auth::poll_github_device_flow(client_id, device_code).await?;
    if let Some(ref session) = maybe_session {
        {
            let mut guard = state.session.lock().map_err(|e| e.to_string())?;
            *guard = Some(session.clone());
        }
        state.save_session(&Some(session.clone()))?;
    }
    Ok(maybe_session)
}

#[tauri::command]
pub async fn login_gateway(
    state: State<'_, AppState>,
    gateway_url: String,
    identifier: String,
    password: String,
) -> Result<UserSession, String> {
    let session = auth::login_invite_gateway(gateway_url, identifier, password).await?;
    {
        let mut guard = state.session.lock().map_err(|e| e.to_string())?;
        *guard = Some(session.clone());
    }
    state.save_session(&Some(session.clone()))?;
    Ok(session)
}

#[tauri::command]
pub async fn register_gateway(
    state: State<'_, AppState>,
    gateway_url: String,
    username: String,
    email: String,
    password: String,
    invite_code: String,
) -> Result<UserSession, String> {
    let session =
        auth::register_invite_gateway(gateway_url, username, email, password, invite_code).await?;
    {
        let mut guard = state.session.lock().map_err(|e| e.to_string())?;
        *guard = Some(session.clone());
    }
    state.save_session(&Some(session.clone()))?;
    Ok(session)
}

#[tauri::command]
pub async fn fetch_catalog(state: State<'_, AppState>) -> Result<UnifiedCatalog, String> {
    let settings = state
        .settings
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let session = state
        .session
        .lock()
        .map_err(|e| e.to_string())?
        .clone();

    match fetch_unified_catalog(&settings, session.as_ref()).await {
        Ok(catalog) => {
            let _ = state.save_catalog_cache(&catalog);
            if let Ok(mut cache) = state.cached_catalog.lock() {
                *cache = Some(catalog.clone());
            }
            Ok(catalog)
        }
        Err(err) => {
            if let Ok(cache) = state.cached_catalog.lock() {
                if let Some(cached) = cache.clone() {
                    return Ok(cached);
                }
            }
            Err(err)
        }
    }
}

#[tauri::command]
pub fn get_installed_apps(state: State<'_, AppState>) -> Result<Vec<InstalledAppRecord>, String> {
    let guard = state.installed.lock().map_err(|e| e.to_string())?;
    Ok(guard.values().cloned().collect())
}

#[tauri::command]
pub async fn install_app(
    app_handle: AppHandle,
    state: State<'_, AppState>,
    app_id: String,
    version: String,
) -> Result<InstalledAppRecord, String> {
    let catalog = state
        .cached_catalog
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Catalog has not been loaded yet")?;

    let manifest = catalog
        .apps
        .into_iter()
        .find(|a| a.id == app_id)
        .ok_or_else(|| format!("App '{app_id}' not found in catalog"))?;

    let release = manifest
        .releases
        .iter()
        .find(|r| r.version == version)
        .ok_or_else(|| format!("Release v{version} not found for '{app_id}'"))?
        .clone();

    let platform = PlatformInfo::current();
    let asset = resolve_asset_for_platform(&release, &platform.target)
        .ok_or_else(|| format!("No build available for platform '{}'", platform.target))?
        .clone();

    let settings = state
        .settings
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let session = state
        .session
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let parent_record = manifest.parent_app_id.as_ref().and_then(|pid| {
        state
            .installed
            .lock()
            .ok()
            .and_then(|m| m.get(pid).cloned())
    });

    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut cancels = state
            .active_cancellations
            .lock()
            .map_err(|e| e.to_string())?;
        cancels.insert(app_id.clone(), cancel_flag.clone());
    }

    let result = installer::download_and_install(
        &app_handle,
        &state.data_dir,
        &settings,
        session.as_ref(),
        &manifest,
        &release,
        &asset,
        parent_record.as_ref(),
        cancel_flag,
    )
    .await;

    if let Ok(mut cancels) = state.active_cancellations.lock() {
        cancels.remove(&app_id);
    }

    let record = match result {
        Ok(rec) => rec,
        Err(err) => {
            if err != "Download cancelled" {
                let _ = app_handle.emit(
                    "download-progress",
                    DownloadProgressEvent {
                        app_id: app_id.clone(),
                        version: version.clone(),
                        stage: "error".to_string(),
                        downloaded_bytes: 0,
                        total_bytes: asset.size,
                        percent: 0.0,
                        message: Some(err.clone()),
                    },
                );
            }
            return Err(err);
        }
    };
    {
        let mut installed = state.installed.lock().map_err(|e| e.to_string())?;
        installed.insert(app_id, record.clone());
        state.save_installed(&installed)?;
    }

    Ok(record)
}

#[tauri::command]
pub fn cancel_download(state: State<'_, AppState>, app_id: String) -> Result<(), String> {
    let cancels = state
        .active_cancellations
        .lock()
        .map_err(|e| e.to_string())?;
    if let Some(flag) = cancels.get(&app_id) {
        flag.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
pub fn launch_app(state: State<'_, AppState>, app_id: String) -> Result<(), String> {
    let record = {
        let installed = state.installed.lock().map_err(|e| e.to_string())?;
        installed
            .get(&app_id)
            .cloned()
            .ok_or_else(|| format!("App '{app_id}' is not installed"))?
    };
    installer::launch_installed_app(&record)
}

#[tauri::command]
pub fn uninstall_app(state: State<'_, AppState>, app_id: String) -> Result<(), String> {
    let record = {
        let installed = state.installed.lock().map_err(|e| e.to_string())?;
        installed
            .get(&app_id)
            .cloned()
            .ok_or_else(|| format!("App '{app_id}' is not installed"))?
    };
    installer::uninstall_installed_app(&record)?;
    let mut installed = state.installed.lock().map_err(|e| e.to_string())?;
    installed.remove(&app_id);
    state.save_installed(&installed)?;
    Ok(())
}

#[tauri::command]
pub async fn check_manager_update(
    state: State<'_, AppState>,
) -> Result<ManagerUpdateStatus, String> {
    let channel = state
        .settings
        .lock()
        .map_err(|e| e.to_string())?
        .default_channel
        .clone();
    let catalog = state
        .cached_catalog
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Catalog not loaded")?;

    Ok(check_manager_update_from_catalog(&catalog, &channel))
}

#[tauri::command]
pub async fn install_manager_self_update(app_handle: AppHandle) -> Result<String, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        use tauri_plugin_updater::UpdaterExt;
        let updater = app_handle
            .updater()
            .map_err(|e| format!("Updater plugin unavailable: {e}"))?;
        if let Some(update) = updater
            .check()
            .await
            .map_err(|e| format!("Update check failed: {e}"))?
        {
            update
                .download_and_install(|_, _| {}, || {})
                .await
                .map_err(|e| format!("Failed applying update: {e}"))?;
            app_handle.restart();
        }
        return Ok("Already up to date".to_string());
    }

    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app_handle;
        Ok("Use the Android APK installer prompt from the manager update card.".to_string())
    }
}
