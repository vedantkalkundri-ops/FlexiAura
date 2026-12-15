
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

use crate::models::file_info::FileInfo;
use crate::services::permission_service::ApprovedDirectories;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use crate::models::image_preview::ImagePreview;

const MAX_SEARCH_RESULTS: usize = 1000;
const MAX_SEARCH_DEPTH: usize = 20;
const MAX_QUERY_LENGTH: usize = 256;
const MAX_IMAGE_PREVIEW_SIZE: u64 = 5 * 1024 * 1024;

// Extract a file extension safely.
fn get_extension(path: &Path, is_directory: bool) -> Option<String> {
    if is_directory {
        return None;
    }

    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.to_lowercase())
}

// Convert the last-modified time into Unix timestamp seconds.
fn get_modified_time(metadata: &fs::Metadata) -> Option<u64> {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs())
}

pub fn list_directory(
    path: &str,
    approved: &ApprovedDirectories,
) -> Result<Vec<FileInfo>, String> {
    let canonical_path = fs::canonicalize(path)
        .map_err(|error| format!("Invalid directory: {error}"))?;

    if !canonical_path.is_dir() {
        return Err("The selected path is not a directory.".to_string());
    }

    let approved_path = canonical_path
        .to_str()
        .ok_or("Invalid directory path.")?;

    let is_approved =
        crate::services::permission_service::is_directory_approved(
            approved_path,
            approved,
        )?;

    if !is_approved {
        return Err(
            "Access denied: directory has not been approved.".to_string()
        );
    }

    let entries = fs::read_dir(&canonical_path)
        .map_err(|error| format!("Unable to read directory: {error}"))?;

    let mut files = Vec::new();

    for entry in entries {
        let entry = entry
            .map_err(|error| format!("Unable to read entry: {error}"))?;

        // Never follow symbolic links.
        let file_type = entry
            .file_type()
            .map_err(|error| format!("Unable to read file type: {error}"))?;

        if file_type.is_symlink() {
            continue;
        }

        let canonical_entry = match fs::canonicalize(entry.path()) {
            Ok(path) => path,
            Err(_) => continue,
        };

        // Ensure the entry remains inside the approved directory.
        if !canonical_entry.starts_with(&canonical_path) {
            continue;
        }

        let metadata = match fs::metadata(&canonical_entry) {
            Ok(metadata) => metadata,
            Err(_) => continue,
        };

        let is_directory = metadata.is_dir();

        files.push(FileInfo {
            name: entry.file_name().to_string_lossy().into_owned(),
            path: canonical_entry.to_string_lossy().into_owned(),
            is_directory,
            size: if metadata.is_file() {
                Some(metadata.len())
            } else {
                None
            },
            extension: get_extension(&canonical_entry, is_directory),
            modified_at: get_modified_time(&metadata),
        });
    }

    files.sort_by(|a, b| {
        b.is_directory
            .cmp(&a.is_directory)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(files)
}

// Recursively search inside an approved directory.

pub fn search_files(
    path: &str,
    query: &str,
    approved: &ApprovedDirectories,
) -> Result<Vec<FileInfo>, String> {
    let query = query.trim();

    if query.is_empty() {
        return Err("Please enter a search term.".to_string());
    }

    if query.chars().count() > MAX_QUERY_LENGTH {
        return Err("Search term is too long.".to_string());
    }

    let canonical_root = fs::canonicalize(path)
        .map_err(|error| format!("Invalid search directory: {error}"))?;

    if !canonical_root.is_dir() {
        return Err("The selected path is not a directory.".to_string());
    }

    let approved_path = canonical_root
        .to_str()
        .ok_or("Invalid directory path.")?;

    if !crate::services::permission_service::is_directory_approved(
        approved_path,
        approved,
    )? {
        return Err(
            "Access denied: directory has not been approved.".to_string()
        );
    }

    let mut results = Vec::new();

    search_directory(
        &canonical_root,
        &canonical_root,
        &query.to_lowercase(),
        0,
        &mut results,
    )?;

    results.sort_by(|a, b| {
        b.is_directory
            .cmp(&a.is_directory)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(results)
}

fn search_directory(
    directory: &Path,
    approved_root: &Path,
    query: &str,
    depth: usize,
    results: &mut Vec<FileInfo>,
) -> Result<(), String> {
    if depth > MAX_SEARCH_DEPTH || results.len() >= MAX_SEARCH_RESULTS {
        return Ok(());
    }

    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if depth == 0 => {
            return Err(format!("Unable to search directory: {error}"));
        }
        Err(_) => return Ok(()),
    };

    for entry in entries {
        if results.len() >= MAX_SEARCH_RESULTS {
            break;
        }

        let Ok(entry) = entry else {
            continue;
        };

        let Ok(file_type) = entry.file_type() else {
            continue;
        };

        // Never follow symbolic links.
        if file_type.is_symlink() {
            continue;
        }

        let Ok(canonical_entry) = fs::canonicalize(entry.path()) else {
            continue;
        };

        // Verify every discovered entry remains inside the approved root.
        if !canonical_entry.starts_with(approved_root) {
            continue;
        }

        let Ok(metadata) = fs::metadata(&canonical_entry) else {
            continue;
        };

        let name = entry.file_name().to_string_lossy().into_owned();
        let is_directory = metadata.is_dir();

        if name.to_lowercase().contains(query) {
            results.push(FileInfo {
                name,
                path: canonical_entry.to_string_lossy().into_owned(),
                is_directory,
                size: if metadata.is_file() {
                    Some(metadata.len())
                } else {
                    None
                },
                extension: get_extension(&canonical_entry, is_directory),
                modified_at: get_modified_time(&metadata),
            });
        }

        if is_directory && depth < MAX_SEARCH_DEPTH {
            search_directory(
                &canonical_entry,
                approved_root,
                query,
                depth + 1,
                results,
            )?;
        }
    }

    Ok(())
}

const MAX_PREVIEW_SIZE: u64 = 512 * 1024;

const ALLOWED_TEXT_EXTENSIONS: &[&str] = &[
    "txt",
    "md",
    "json",
    "csv",
    "log",
];

pub fn read_text_preview(
    path: &str,
    approved: &ApprovedDirectories,
) -> Result<String, String> {
    let file_path = Path::new(path);

    // Reject symbolic links.
    let file_type = fs::symlink_metadata(file_path)
        .map_err(|error| format!("Unable to access file: {error}"))?;

    if file_type.file_type().is_symlink() {
        return Err("Access denied: symbolic links are not supported.".to_string());
    }

    if !file_type.is_file() {
        return Err("Selected path is not a regular file.".to_string());
    }

    // Resolve the actual file path.
    let canonical_path = fs::canonicalize(file_path)
        .map_err(|error| format!("Invalid file path: {error}"))?;

    let canonical_string = canonical_path
        .to_str()
        .ok_or("Invalid file path.")?;

    // Verify the file belongs to an approved directory.
    if !crate::services::permission_service::is_directory_approved(
        canonical_string,
        approved,
    )? {
        return Err("Access denied: file is outside approved folders.".to_string());
    }

    // Allow only supported text formats.
    let extension = canonical_path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_lowercase())
        .ok_or("File extension is not supported.")?;

    if !ALLOWED_TEXT_EXTENSIONS.contains(&extension.as_str()) {
        return Err("Preview is not supported for this file type.".to_string());
    }

    // Check size before reading.
    let metadata = fs::metadata(&canonical_path)
        .map_err(|error| format!("Unable to read file metadata: {error}"))?;

    if metadata.len() > MAX_PREVIEW_SIZE {
        return Err("File is too large. Maximum preview size is 512 KB.".to_string());
    }

    // Read as UTF-8 text.
    fs::read_to_string(&canonical_path)
        .map_err(|_| "Unable to preview file. It may not contain valid UTF-8 text.".to_string())
}

pub fn read_image_preview(
    path: &str,
    approved: &ApprovedDirectories,
) -> Result<ImagePreview, String> {
    let file_path = Path::new(path);

    // Reject symbolic links.
    let file_type = fs::symlink_metadata(file_path)
        .map_err(|error| format!("Unable to access image: {error}"))?;

    if file_type.file_type().is_symlink() {
        return Err("Access denied: symbolic links are not supported.".to_string());
    }

    if !file_type.is_file() {
        return Err("Selected path is not a regular file.".to_string());
    }

    // Resolve and validate the actual path.
    let canonical_path = fs::canonicalize(file_path)
        .map_err(|error| format!("Invalid image path: {error}"))?;

    let canonical_string = canonical_path
        .to_str()
        .ok_or("Invalid image path.")?;

    if !crate::services::permission_service::is_directory_approved(
        canonical_string,
        approved,
    )? {
        return Err("Access denied: image is outside approved folders.".to_string());
    }

    // Allow only supported image formats.
    let extension = canonical_path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_lowercase())
        .ok_or("Image format is not supported.")?;

    let mime_type = match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        _ => return Err("Image preview is not supported for this format.".to_string()),
    };

    // Check image size before reading.
    let metadata = fs::metadata(&canonical_path)
        .map_err(|error| format!("Unable to read image metadata: {error}"))?;

    if metadata.len() > MAX_IMAGE_PREVIEW_SIZE {
        return Err("Image is too large. Maximum preview size is 5 MB.".to_string());
    }

    // Read image bytes.
    let image_bytes = fs::read(&canonical_path)
        .map_err(|error| format!("Unable to read image: {error}"))?;

    if image_bytes.len() as u64 > MAX_IMAGE_PREVIEW_SIZE {
        return Err("Image is too large. Maximum preview size is 5 MB.".to_string());
    }

    // Encode image as Base64.
    let encoded_data = STANDARD.encode(&image_bytes);

    Ok(ImagePreview {
        mime_type: mime_type.to_string(),
        data: encoded_data,
    })
}