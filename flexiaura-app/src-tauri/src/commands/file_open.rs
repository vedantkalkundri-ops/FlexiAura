use tauri::State;

use crate::services::file_open_service;
use crate::services::permission_service::ApprovedDirectories;

#[tauri::command]
pub fn open_file(
    path: String,
    approved: State<'_, ApprovedDirectories>,
) -> Result<String, String> {
    file_open_service::open_file(&path, approved.inner())
}