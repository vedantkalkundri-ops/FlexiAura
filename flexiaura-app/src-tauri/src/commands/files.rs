
use tauri::State;

use crate::models::file_info::FileInfo;
use crate::services::file_service;
use crate::services::permission_service::ApprovedDirectories;
use crate::models::image_preview::ImagePreview;

#[tauri::command]
pub fn list_directory(
    path: String,
    approved: State<'_, ApprovedDirectories>,
) -> Result<Vec<FileInfo>, String> {
    file_service::list_directory(&path, approved.inner())
}

#[tauri::command]
pub fn search_files(
    path: String,
    query: String,
    approved: State<'_, ApprovedDirectories>,
) -> Result<Vec<FileInfo>, String> {
    file_service::search_files(
        &path,
        &query,
        approved.inner(),
    )
}

#[tauri::command]
pub fn read_text_preview(
    path: String,
    approved: State<'_, ApprovedDirectories>,
) -> Result<String, String> {
    file_service::read_text_preview(&path, approved.inner())
}

#[tauri::command]
pub fn read_image_preview(
    path: String,
    approved: State<'_, ApprovedDirectories>,
) -> Result<ImagePreview, String> {
    file_service::read_image_preview(&path, approved.inner())
}
