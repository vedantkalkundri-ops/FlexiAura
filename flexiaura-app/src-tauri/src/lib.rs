use tauri::{Emitter, Manager};

mod commands {
    pub mod system;
    pub mod memory;
    pub mod cpu;
    pub mod applications;
    pub mod files;
    pub mod permissions;
    pub mod file_open;
    pub mod screen_vision;
}

mod models {
    pub mod system_info;
    pub mod memory_info;
    pub mod cpu_info;
    pub mod file_info;
    pub mod screen_capture_info;
    pub mod image_preview;
}

mod services {
    pub mod system_service;
    pub mod memory_service;
    pub mod cpu_service;
    pub mod application_service;
    pub mod document_builder;
    pub mod document_reader;
    pub mod file_service;
    pub mod permission_service;
    pub mod file_open_service;
    pub mod screen_vision_service;
    pub mod screen_permission_service;
}

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]

fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[tauri::command]
fn set_desktop_orb_expanded(app: tauri::AppHandle, expanded: bool) -> Result<(), String> {
    let orb = app
        .get_webview_window("orb")
        .ok_or_else(|| "Desktop orb window was not found".to_string())?;
    let (width, height) = if expanded { (380.0, 560.0) } else { (76.0, 76.0) };
    let monitor = orb
        .current_monitor()
        .map_err(|error| error.to_string())?
        .or(app.primary_monitor().map_err(|error| error.to_string())?);

    if let Some(monitor) = monitor {
        let scale = monitor.scale_factor();
        let monitor_position = monitor.position();
        let monitor_size = monitor.size();
        let x = (monitor_position.x as f64 + monitor_size.width as f64
            - width * scale - 14.0 * scale)
            / scale;
        let y = (monitor_position.y as f64 + monitor_size.height as f64
            - height * scale - 14.0 * scale)
            / scale;
        orb.set_position(tauri::LogicalPosition::new(x, y))
            .map_err(|error| error.to_string())?;
    }

    orb.set_size(tauri::LogicalSize::new(width, height))
        .map_err(|error| error.to_string())?;
    orb.show().map_err(|error| error.to_string())?;

    if expanded {
        orb.set_focus().map_err(|error| error.to_string())?;
        app.emit_to("main", "assistant-popup-opened", ())
            .map_err(|error| error.to_string())?;
    } else {
        app.emit_to("main", "assistant-popup-closed", ())
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(std::sync::Mutex::new(
            Vec::<std::path::PathBuf>::new()
        ))
        .manage(std::sync::Mutex::new(false))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let (x, y) = if let Some(monitor) = app.primary_monitor()? {
                let scale = monitor.scale_factor();
                let monitor_position = monitor.position();
                let monitor_size = monitor.size();
                (
                    (monitor_position.x as f64 + monitor_size.width as f64 - 90.0 * scale)
                        / scale,
                    (monitor_position.y as f64 + monitor_size.height as f64 - 110.0 * scale)
                        / scale,
                )
            } else {
                (900.0, 700.0)
            };

            tauri::WebviewWindowBuilder::new(
                app,
                "orb",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .title("FlexiAura Orb")
            .inner_size(76.0, 76.0)
            .position(x, y)
            .decorations(false)
            .transparent(true)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .shadow(false)
            .build()?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            set_desktop_orb_expanded,
            commands::system::get_system_info,
            commands::memory::get_memory_info,
            commands::cpu::get_cpu_info,
            commands::applications::launch_application,
            commands::applications::play_spotify,
            commands::applications::open_url,
            commands::files::list_directory,
            commands::files::search_files,
            commands::files::search_user_files,
            commands::files::read_text_preview,
            commands::files::read_image_preview,
            commands::files::create_file,
            commands::files::open_desktop_file,
            commands::files::read_desktop_file,
            commands::permissions::approve_directory,
            commands::permissions::revoke_directory,
            commands::file_open::open_file,
            commands::screen_vision::capture_screen,
            commands::screen_vision::set_screen_capture_permission,
            commands::screen_vision::get_screen_capture_permission,
            
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                if let Ok(cache_dir) = app_handle.path().app_cache_dir() {
                    if let Err(error) =
                        services::screen_vision_service::cleanup_all_screenshots(&cache_dir)
                    {
                        eprintln!("Screenshot cleanup failed: {error}");
                    }
                }
            }
        });
}
