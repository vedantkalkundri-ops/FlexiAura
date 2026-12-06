
use tauri::State;

use crate::models::file_info::FileInfo;
use crate::services::file_service;
use crate::services::permission_service::ApprovedDirectories;

#[tauri::command]
pub fn list_directory(
    path: String,
    approved: State<'_, ApprovedDirectories>,
) -> Result<Vec<FileInfo>, String> {
    file_service::list_directory(&path, approved.inner())
}
