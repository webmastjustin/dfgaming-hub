use crate::catalog::build_http_client;
use crate::models::{
    AppManifest, AppRelease, ArtifactAsset, DownloadProgressEvent, InstalledAppRecord,
    ManagerSettings, UserSession,
};
use chrono::Utc;
use futures_util::StreamExt;
use reqwest::header::{ACCEPT, AUTHORIZATION};
use sha2::{Digest, Sha256};
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;

fn emit_progress(app: &AppHandle, evt: DownloadProgressEvent) {
    let _ = app.emit("download-progress", evt);
}

fn build_download_request(
    client: &reqwest::Client,
    asset: &ArtifactAsset,
    settings: &ManagerSettings,
    session: Option<&UserSession>,
) -> reqwest::RequestBuilder {
    let token = session.and_then(|s| s.token.as_deref());

    if settings.auth_mode == "invite-gateway" && !settings.gateway_url.trim().is_empty() {
        if let (Some(repo), Some(asset_id)) = (&asset.github_repo, asset.github_asset_id) {
            let base = settings.gateway_url.trim_end_matches('/');
            let url = format!("{base}/download?repo={repo}&assetId={asset_id}");
            let mut req = client.get(url);
            if let Some(tok) = token {
                req = req.header(AUTHORIZATION, format!("Bearer {tok}"));
            }
            return req;
        }
    }

    if settings.auth_mode == "github-token" {
        if let (Some(repo), Some(asset_id), Some(tok)) =
            (&asset.github_repo, asset.github_asset_id, token)
        {
            let url = format!("https://api.github.com/repos/{repo}/releases/assets/{asset_id}");
            return client
                .get(url)
                .header(AUTHORIZATION, format!("Bearer {tok}"))
                .header(ACCEPT, "application/octet-stream");
        }
    }

    let mut req = client.get(&asset.url);
    if settings.auth_mode == "github-token" {
        if let Some(tok) = token {
            req = req.header(AUTHORIZATION, format!("Bearer {tok}"));
        }
    }
    req
}

pub async fn download_and_install(
    app_handle: &AppHandle,
    data_dir: &Path,
    settings: &ManagerSettings,
    session: Option<&UserSession>,
    manifest: &AppManifest,
    release: &AppRelease,
    asset: &ArtifactAsset,
    parent_record: Option<&InstalledAppRecord>,
    cancel_flag: Arc<AtomicBool>,
) -> Result<InstalledAppRecord, String> {
    let downloads_dir = data_dir.join("downloads");
    fs::create_dir_all(&downloads_dir).map_err(|e| format!("Failed creating downloads dir: {e}"))?;
    let archive_path = downloads_dir.join(&asset.file_name);

    let client = build_http_client()?;
    let response = build_download_request(&client, asset, settings, session)
        .send()
        .await
        .map_err(|e| format!("Download request failed: {e}"))?;

    if !response.status().is_success() {
        return Err(format!(
            "Download server returned HTTP {} for {}",
            response.status(),
            asset.file_name
        ));
    }

    let total_bytes = response.content_length().unwrap_or(asset.size);
    let mut file = tokio::fs::File::create(&archive_path)
        .await
        .map_err(|e| format!("Failed creating temp file: {e}"))?;

    let mut stream = response.bytes_stream();
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut last_percent: f64 = -1.0;

    while let Some(chunk_res) = stream.next().await {
        if cancel_flag.load(Ordering::Relaxed) {
            drop(file);
            let _ = tokio::fs::remove_file(&archive_path).await;
            emit_progress(
                app_handle,
                DownloadProgressEvent {
                    app_id: manifest.id.clone(),
                    version: release.version.clone(),
                    stage: "cancelled".to_string(),
                    downloaded_bytes: downloaded,
                    total_bytes,
                    percent: 0.0,
                    message: Some("Download cancelled by user".to_string()),
                },
            );
            return Err("Download cancelled".to_string());
        }

        let chunk = chunk_res.map_err(|e| format!("Network stream error: {e}"))?;
        hasher.update(&chunk);
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Disk write error: {e}"))?;
        downloaded += chunk.len() as u64;

        let percent = if total_bytes > 0 {
            ((downloaded as f64 / total_bytes as f64) * 100.0).min(100.0)
        } else {
            0.0
        };

        if (percent - last_percent).abs() >= 1.0 || downloaded == total_bytes {
            last_percent = percent;
            emit_progress(
                app_handle,
                DownloadProgressEvent {
                    app_id: manifest.id.clone(),
                    version: release.version.clone(),
                    stage: "downloading".to_string(),
                    downloaded_bytes: downloaded,
                    total_bytes,
                    percent,
                    message: None,
                },
            );
        }
    }
    file.flush().await.map_err(|e| format!("Disk flush error: {e}"))?;
    file.sync_all().await.map_err(|e| format!("Disk sync error: {e}"))?;
    drop(file);

    // Stage 2: SHA-256 verification (already computed on the fly while streaming — zero extra file-open lock)
    emit_progress(
        app_handle,
        DownloadProgressEvent {
            app_id: manifest.id.clone(),
            version: release.version.clone(),
            stage: "verifying".to_string(),
            downloaded_bytes: downloaded,
            total_bytes,
            percent: 100.0,
            message: Some("Verifying SHA-256 integrity...".to_string()),
        },
    );

    let actual_sha = hex::encode(hasher.finalize());
    if !actual_sha.eq_ignore_ascii_case(&asset.sha256) {
        let _ = tokio::fs::remove_file(&archive_path).await;
        return Err(format!(
            "SHA-256 checksum mismatch! Expected {}, got {}. Click 'Sync Hub' to refresh the catalog and retry.",
            asset.sha256, actual_sha
        ));
    }

    // Stage 3: Install according to format & platform
    emit_progress(
        app_handle,
        DownloadProgressEvent {
            app_id: manifest.id.clone(),
            version: release.version.clone(),
            stage: "installing".to_string(),
            downloaded_bytes: downloaded,
            total_bytes,
            percent: 100.0,
            message: Some(format!("Installing {}...", manifest.name)),
        },
    );

    let target_dir = resolve_install_directory(data_dir, settings, manifest, asset, parent_record)?;
    let mut installed_files: Vec<String> = Vec::new();
    let final_install_path: PathBuf;

    match asset.format.as_str() {
        "zip" => {
            let arch = archive_path.clone();
            let dest = target_dir.clone();
            installed_files = tokio::task::spawn_blocking(move || extract_zip_safe_retry(&arch, &dest))
                .await
                .map_err(|e| format!("Zip extraction task failed: {e}"))??;
            let _ = tokio::fs::remove_file(&archive_path).await;
            final_install_path = target_dir;
        }
        "app-tar-gz" => {
            let arch = archive_path.clone();
            let dest = target_dir.clone();
            installed_files = tokio::task::spawn_blocking(move || extract_tar_gz_safe(&arch, &dest))
                .await
                .map_err(|e| format!("Archive extraction task failed: {e}"))??;
            let _ = tokio::fs::remove_file(&archive_path).await;
            final_install_path = target_dir;
        }
        "pak" => {
            fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
            let dest = target_dir.join(&asset.file_name);
            fs::copy(&archive_path, &dest).map_err(|e| format!("Failed copying pak: {e}"))?;
            let _ = fs::remove_file(&archive_path);
            installed_files.push(asset.file_name.clone());
            final_install_path = target_dir;
        }
        "apk" => {
            #[cfg(target_os = "android")]
            let apks_dir = if data_dir.file_name().and_then(|n| n.to_str()) == Some("files") {
                data_dir.join("apks")
            } else {
                data_dir.join("files").join("apks")
            };
            #[cfg(not(target_os = "android"))]
            let apks_dir = data_dir.join("apks");
            fs::create_dir_all(&apks_dir).map_err(|e| e.to_string())?;
            let dest_apk = apks_dir.join(&asset.file_name);
            fs::rename(&archive_path, &dest_apk)
                .or_else(|_| fs::copy(&archive_path, &dest_apk).map(|_| ()))
                .map_err(|e| format!("Failed staging APK: {e}"))?;
            // Notify frontend / Android ApkInstallerPlugin to open Android's native installer sheet
            let _ = app_handle.emit(
                "android-apk-ready",
                serde_json::json!({
                    "appId": manifest.id,
                    "apkPath": dest_apk.to_string_lossy(),
                    "packageId": manifest.android_package_id.clone().or(asset.launch_target.clone())
                }),
            );
            final_install_path = dest_apk;
        }
        "exe" | "msi" => {
            fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
            let dest_installer = target_dir.join(&asset.file_name);
            fs::rename(&archive_path, &dest_installer)
                .or_else(|_| fs::copy(&archive_path, &dest_installer).map(|_| ()))
                .map_err(|e| format!("Failed staging installer: {e}"))?;
            run_windows_installer(&dest_installer, &asset.format, asset.install_args.as_deref())?;
            final_install_path = target_dir;
        }
        "dmg" => {
            fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
            install_macos_dmg(&archive_path, &target_dir)?;
            let _ = fs::remove_file(&archive_path);
            final_install_path = target_dir;
        }
        other => {
            return Err(format!("Unsupported package format: {other}"));
        }
    }

    let record = InstalledAppRecord {
        app_id: manifest.id.clone(),
        version: release.version.clone(),
        channel: release.channel.clone(),
        installed_at: Utc::now().to_rfc3339(),
        install_path: final_install_path.to_string_lossy().to_string(),
        launch_target: asset
            .launch_target
            .clone()
            .or_else(|| manifest.android_package_id.clone()),
        android_package_id: manifest.android_package_id.clone(),
        kind: manifest.kind.clone(),
        parent_app_id: manifest.parent_app_id.clone(),
        installed_files,
    };

    emit_progress(
        app_handle,
        DownloadProgressEvent {
            app_id: manifest.id.clone(),
            version: release.version.clone(),
            stage: "completed".to_string(),
            downloaded_bytes: total_bytes,
            total_bytes,
            percent: 100.0,
            message: Some("Installation complete".to_string()),
        },
    );

    Ok(record)
}

fn resolve_install_directory(
    data_dir: &Path,
    settings: &ManagerSettings,
    manifest: &AppManifest,
    asset: &ArtifactAsset,
    parent_record: Option<&InstalledAppRecord>,
) -> Result<PathBuf, String> {
    if manifest.kind == "mod" || manifest.kind == "asset-pack" {
        let parent = parent_record.ok_or_else(|| {
            format!(
                "Parent app '{}' must be installed before installing this mod/pack.",
                manifest.parent_app_id.as_deref().unwrap_or("unknown")
            )
        })?;
        let mut base = PathBuf::from(&parent.install_path);
        if let Some(sub) = &asset.mod_target_subdir {
            base = base.join(sanitize_relative_path(sub)?);
        }
        return Ok(base);
    }

    let root = if settings.install_root.trim().is_empty() {
        data_dir.join("apps")
    } else {
        PathBuf::from(&settings.install_root)
    };
    Ok(root.join(&manifest.id))
}

fn sanitize_relative_path(raw: &str) -> Result<PathBuf, String> {
    let mut clean = PathBuf::new();
    for comp in Path::new(raw).components() {
        match comp {
            Component::Normal(p) => clean.push(p),
            Component::CurDir => {}
            _ => return Err(format!("Unsafe relative path rejected: {raw}")),
        }
    }
    Ok(clean)
}

fn extract_zip_safe_retry(archive_path: &Path, target_dir: &Path) -> Result<Vec<String>, String> {
    let mut last_err = String::new();
    for attempt in 0..5 {
        match extract_zip_safe(archive_path, target_dir) {
            Ok(files) => return Ok(files),
            Err(e) => {
                last_err = e;
                if attempt < 4 {
                    std::thread::sleep(std::time::Duration::from_millis(250 * (attempt + 1) as u64));
                }
            }
        }
    }
    Err(last_err)
}

fn extract_zip_safe(archive_path: &Path, target_dir: &Path) -> Result<Vec<String>, String> {
    fs::create_dir_all(target_dir).map_err(|e| e.to_string())?;
    let file = fs::File::open(archive_path).map_err(|e| format!("Open zip failed: {e}"))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("Invalid zip archive: {e}"))?;
    let mut extracted_files = Vec::new();

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let Some(rel_path) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            return Err("Zip archive contains unsafe path traversal entry".to_string());
        };
        let out_path = target_dir.join(&rel_path);
        if entry.is_dir() {
            fs::create_dir_all(&out_path).map_err(|e| e.to_string())?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut out_file = fs::File::create(&out_path).map_err(|e| e.to_string())?;
            io::copy(&mut entry, &mut out_file).map_err(|e| e.to_string())?;
            extracted_files.push(rel_path.to_string_lossy().to_string());
        }
    }
    Ok(extracted_files)
}

fn extract_tar_gz_safe(archive_path: &Path, target_dir: &Path) -> Result<Vec<String>, String> {
    fs::create_dir_all(target_dir).map_err(|e| e.to_string())?;
    let file = fs::File::open(archive_path).map_err(|e| e.to_string())?;
    let dec = flate2::read::GzDecoder::new(file);
    let mut tar = tar::Archive::new(dec);
    let mut extracted = Vec::new();

    for entry_res in tar.entries().map_err(|e| e.to_string())? {
        let mut entry = entry_res.map_err(|e| e.to_string())?;
        let rel = entry.path().map_err(|e| e.to_string())?.into_owned();
        let safe_rel = sanitize_relative_path(&rel.to_string_lossy())?;
        let dest = target_dir.join(&safe_rel);
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        entry.unpack(&dest).map_err(|e| e.to_string())?;
        if dest.is_file() {
            extracted.push(safe_rel.to_string_lossy().to_string());
        }
    }
    Ok(extracted)
}

#[cfg(target_os = "windows")]
fn run_windows_installer(
    installer_path: &Path,
    format: &str,
    install_args: Option<&[String]>,
) -> Result<(), String> {
    use std::process::Command;
    let mut cmd = if format == "msi" {
        let mut c = Command::new("msiexec");
        c.arg("/i").arg(installer_path);
        c
    } else {
        Command::new(installer_path)
    };
    if let Some(args) = install_args {
        cmd.args(args);
    }
    cmd.spawn()
        .map_err(|e| format!("Failed launching installer: {e}"))?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn run_windows_installer(
    _installer_path: &Path,
    _format: &str,
    _install_args: Option<&[String]>,
) -> Result<(), String> {
    Err("Windows installers (.exe/.msi) can only be executed on Windows.".to_string())
}

#[cfg(target_os = "macos")]
fn install_macos_dmg(dmg_path: &Path, target_dir: &Path) -> Result<(), String> {
    use std::process::Command;
    let mount_point = target_dir.join(".dmg-mount");
    fs::create_dir_all(&mount_point).map_err(|e| e.to_string())?;

    let attach = Command::new("hdiutil")
        .args(["attach", "-nobrowse", "-quiet", "-mountpoint"])
        .arg(&mount_point)
        .arg(dmg_path)
        .status()
        .map_err(|e| format!("Failed invoking hdiutil attach: {e}"))?;

    if !attach.success() {
        return Err("Failed to mount macOS .dmg image".to_string());
    }

    let copy_res = (|| -> Result<(), String> {
        for entry in fs::read_dir(&mount_point).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) == Some("app") {
                let dest = target_dir.join(entry.file_name());
                if dest.exists() {
                    let _ = fs::remove_dir_all(&dest);
                }
                let cp = Command::new("cp")
                    .args(["-R"])
                    .arg(&path)
                    .arg(&dest)
                    .status()
                    .map_err(|e| format!("Failed copying .app bundle: {e}"))?;
                if !cp.success() {
                    return Err("Copying .app bundle out of DMG failed".to_string());
                }
            }
        }
        Ok(())
    })();

    let _ = Command::new("hdiutil")
        .args(["detach", "-quiet"])
        .arg(&mount_point)
        .status();
    let _ = fs::remove_dir_all(&mount_point);
    copy_res
}

#[cfg(not(target_os = "macos"))]
fn install_macos_dmg(_dmg_path: &Path, _target_dir: &Path) -> Result<(), String> {
    Err("macOS .dmg images can only be installed on macOS.".to_string())
}

pub fn launch_installed_app(record: &InstalledAppRecord) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        let base = PathBuf::from(&record.install_path);
        let exe = record
            .launch_target
            .as_ref()
            .map(|t| base.join(t))
            .unwrap_or(base);
        Command::new(&exe)
            .current_dir(exe.parent().unwrap_or_else(|| Path::new(&record.install_path)))
            .spawn()
            .map_err(|e| format!("Failed launching {}: {e}", exe.display()))?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        use std::process::Command;
        let base = PathBuf::from(&record.install_path);
        let app_bundle = record
            .launch_target
            .as_ref()
            .map(|t| base.join(t))
            .unwrap_or(base);
        Command::new("open")
            .arg("-a")
            .arg(&app_bundle)
            .spawn()
            .map_err(|e| format!("Failed launching {}: {e}", app_bundle.display()))?;
        return Ok(());
    }

    #[cfg(target_os = "android")]
    {
        Err(format!(
            "Android launch must run through the native DFGAndroid WebView bridge (package: {}).",
            record
                .android_package_id
                .as_deref()
                .or(record.launch_target.as_deref())
                .unwrap_or("unknown")
        ))
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "android")))]
    {
        let _ = record;
        Err("Launching is not supported on this OS target".to_string())
    }
}

pub fn uninstall_installed_app(record: &InstalledAppRecord) -> Result<(), String> {
    let base = PathBuf::from(&record.install_path);

    // Mods & asset packs only delete the exact tracked files so the parent game remains intact
    if record.kind == "mod" || record.kind == "asset-pack" {
        for rel in &record.installed_files {
            if let Ok(safe) = sanitize_relative_path(rel) {
                let target = base.join(safe);
                if target.is_file() {
                    let _ = fs::remove_file(target);
                }
            }
        }
        return Ok(());
    }

    if base.is_dir() {
        fs::remove_dir_all(&base).map_err(|e| format!("Failed removing {}: {e}", base.display()))?;
    } else if base.is_file() {
        fs::remove_file(&base).map_err(|e| format!("Failed removing {}: {e}", base.display()))?;
    }
    Ok(())
}
