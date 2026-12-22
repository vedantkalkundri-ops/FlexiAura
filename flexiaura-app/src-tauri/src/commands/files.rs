
use tauri::State;

use crate::models::file_info::{CreatedFileInfo, FileInfo, ReadFileResult};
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
pub fn search_user_files(
    query: String,
    scope: Option<String>,
    approved: State<'_, ApprovedDirectories>,
) -> Result<Vec<FileInfo>, String> {
    file_service::search_user_files(&query, scope.as_deref(), approved.inner())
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

#[tauri::command]
pub fn create_file(
    file_name: String,
    location: Option<String>,
    content: Option<String>,
    overwrite: Option<bool>,
) -> Result<CreatedFileInfo, String> {
    file_service::create_file(
        &file_name,
        location.as_deref(),
        content.as_deref(),
        overwrite,
    )
}

#[tauri::command]
pub fn open_desktop_file(
    file_name: String,
    location: Option<String>,
) -> Result<String, String> {
    file_service::open_desktop_file(&file_name, location.as_deref())
}

#[tauri::command]
pub fn read_desktop_file(
    file_name: String,
    location: Option<String>,
) -> Result<ReadFileResult, String> {
    file_service::read_desktop_file(&file_name, location.as_deref())
}
