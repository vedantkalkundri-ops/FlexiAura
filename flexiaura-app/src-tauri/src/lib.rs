use tauri::Manager;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(std::sync::Mutex::new(
            Vec::<std::path::PathBuf>::new()
        ))
        .manage(std::sync::Mutex::new(false))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::system::get_system_info,
            commands::memory::get_memory_info,
            commands::cpu::get_cpu_info,
            commands::applications::launch_application,
            commands::files::list_directory,
            commands::files::search_files,
            commands::files::read_text_preview,
            commands::files::read_image_preview,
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
