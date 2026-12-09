mod auth;
mod catalog;
mod commands;
mod installer;
mod models;
mod state;

use state::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default().plugin(tauri_plugin_opener::init());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("dfgaming-manager"));
            app.manage(AppState::load(data_dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_platform_info,
            commands::get_settings,
            commands::save_settings,
            commands::get_session,
            commands::logout,
            commands::login_github_token,
            commands::start_github_device_login,
            commands::poll_github_device_login,
            commands::login_gateway,
            commands::register_gateway,
            commands::fetch_catalog,
            commands::get_installed_apps,
            commands::install_app,
            commands::cancel_download,
            commands::launch_app,
            commands::uninstall_app,
            commands::check_manager_update,
            commands::install_manager_self_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running DFGaming Manager");
}
