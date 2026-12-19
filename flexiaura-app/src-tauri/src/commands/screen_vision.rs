use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;

use crate::models::screen_capture_info::ScreenCaptureInfo;
use crate::services::screen_vision_service;

use tauri::State;

use crate::services::screen_permission_service::{
    self,
    ScreenCapturePermission,
};

#[tauri::command]
pub fn capture_screen(permission: State<'_, ScreenCapturePermission>,
    app: tauri::AppHandle,
    include_image_data: Option<bool>,
) -> Result<ScreenCaptureInfo, String> {
    
    screen_permission_service::check_permission(permission.inner())?;

    let capture_dir = app
        .path()
        .app_cache_dir()
        .map_err(|error| format!("Unable to access cache directory: {error}"))?;

    std::fs::create_dir_all(&capture_dir)
        .map_err(|error| format!("Unable to create screenshot directory: {error}"))?;

    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_secs();

    let output_path = capture_dir.join(
        format!("flexiaura-screenshot-{timestamp}.png")
    );

    screen_vision_service::capture_primary_screen(
        &output_path,
        include_image_data.unwrap_or(false),
    )
}

use tauri::AppHandle;

#[tauri::command]
pub fn set_screen_capture_permission(
    enabled: bool,
    permission: State<'_, ScreenCapturePermission>,
    app: AppHandle,
) -> Result<bool, String> {

    let result = screen_permission_service::set_permission(
        enabled,
        permission.inner(),
    )?;

    if !enabled {
        let cache_dir = app
            .path()
            .app_cache_dir()
            .map_err(|error| error.to_string())?;

        screen_vision_service::cleanup_all_screenshots(&cache_dir)?;
    }

    Ok(result)
}

#[tauri::command]
pub fn get_screen_capture_permission(
    permission: State<'_, ScreenCapturePermission>,
) -> Result<bool, String> {
    let permission = permission
        .lock()
        .map_err(|error| error.to_string())?;

    Ok(*permission)
}
