
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

use crate::models::file_info::{CreatedFileInfo, FileInfo, ReadFileResult};
use crate::services::document_builder;
use crate::services::document_reader;
use crate::services::permission_service::ApprovedDirectories;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use crate::models::image_preview::ImagePreview;

const MAX_SEARCH_RESULTS: usize = 1000;
const MAX_SEARCH_DEPTH: usize = 20;
const MAX_SEARCH_ENTRIES_VISITED: usize = 100_000;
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

    let mut visited = 0;
    search_directory(
        &canonical_root,
        &canonical_root,
        &query.to_lowercase(),
        0,
        &mut results,
        &mut visited,
    )?;

    results.sort_by(|a, b| {
        b.is_directory
            .cmp(&a.is_directory)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(results)
}

/// Search a user-requested directory, or common user folders plus folders
/// already approved in the file manager. Only file and folder names are read.
pub fn search_user_files(
    query: &str,
    scope: Option<&str>,
    approved: &ApprovedDirectories,
) -> Result<Vec<FileInfo>, String> {
    let mut roots = Vec::new();

    if let Some(scope) = scope.map(str::trim).filter(|scope| !scope.is_empty()) {
        let requested = resolve_known_folder(scope)
            .or_else(|| parse_drive_shorthand(scope))
            .unwrap_or_else(|| Path::new(scope).to_path_buf());
        let canonical = fs::canonicalize(&requested)
            .map_err(|error| format!("Unable to open search folder: {error}"))?;
        if !canonical.is_dir() {
            return Err("The requested search location is not a folder.".to_string());
        }
        roots.push(canonical);
    } else {
        if let Some(path) = resolve_known_folder("home") {
            if let Ok(canonical) = fs::canonicalize(path) {
                if canonical.is_dir() && !roots.contains(&canonical) {
                    roots.push(canonical);
                }
            }
        }

        for alias in ["desktop", "documents", "downloads", "pictures", "music", "videos"] {
            if let Some(path) = resolve_known_folder(alias) {
                if let Ok(canonical) = fs::canonicalize(path) {
                    if canonical.is_dir() && !roots.contains(&canonical) {
                        roots.push(canonical);
                    }
                }
            }
        }

        let approved_roots = approved
            .lock()
            .map_err(|_| "Permission lock failed.".to_string())?
            .clone();
        for path in approved_roots {
            if let Ok(canonical) = fs::canonicalize(path) {
                if canonical.is_dir() && !roots.contains(&canonical) {
                    roots.push(canonical);
                }
            }
        }
    }

    if roots.is_empty() {
        return Err("No searchable folders are available. Select a folder or specify a search location.".to_string());
    }

    let search_permissions = std::sync::Mutex::new(roots.clone());
    let mut results = Vec::new();
    let mut seen_paths = std::collections::HashSet::new();

    for root in &roots {
        let root_string = root
            .to_str()
            .ok_or("Invalid search folder path.")?;
        let Ok(found) = search_files(root_string, query, &search_permissions) else {
            continue;
        };

        for file in found {
            if seen_paths.insert(file.path.to_lowercase()) {
                results.push(file);
                if results.len() >= 15 {
                    break;
                }
            }
        }
        if results.len() >= 15 {
            break;
        }
    }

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
    visited: &mut usize,
) -> Result<(), String> {
    if depth > MAX_SEARCH_DEPTH
        || results.len() >= MAX_SEARCH_RESULTS
        || *visited >= MAX_SEARCH_ENTRIES_VISITED
    {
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
        if results.len() >= MAX_SEARCH_RESULTS || *visited >= MAX_SEARCH_ENTRIES_VISITED {
            break;
        }

        *visited += 1;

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

        if is_directory
            && matches!(
                name.to_lowercase().as_str(),
                "appdata" | ".cache" | "$recycle.bin" | "system volume information"
            )
        {
            continue;
        }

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
                visited,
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

const MAX_CREATE_FILE_SIZE: usize = 5 * 1024 * 1024;
const BLOCKED_CREATE_EXTENSIONS: &[&str] = &[
    "exe", "dll", "sys", "msi", "scr", "com", "pif", "reg", "cpl", "vbs",
];
const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL",
    "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
    "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

fn validate_file_name(raw: &str) -> Result<String, String> {
    let name = raw.trim().trim_matches('"').trim_matches('\'').trim();

    if name.is_empty() {
        return Err("Please provide a file name.".to_string());
    }

    if name.chars().count() > 255 {
        return Err("File name is too long (maximum 255 characters).".to_string());
    }

    if name == "." || name == ".." {
        return Err("Invalid file name.".to_string());
    }

    if name.ends_with('.') || name.ends_with(' ') {
        return Err("File name cannot end with a dot or space.".to_string());
    }

    if name.chars().any(|ch| {
        ch == '\0'
            || ch.is_control()
            || matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
    }) {
        return Err("File name contains invalid characters.".to_string());
    }

    let stem = name.split('.').next().unwrap_or(name).to_ascii_uppercase();
    if WINDOWS_RESERVED_NAMES.contains(&stem.as_str()) {
        return Err(format!("'{name}' is a reserved Windows file name."));
    }

    if let Some(ext) = Path::new(name).extension().and_then(|e| e.to_str()) {
        let lower = ext.to_ascii_lowercase();
        if BLOCKED_CREATE_EXTENSIONS.contains(&lower.as_str()) {
            return Err(format!(
                "Creating '.{lower}' files is blocked for safety."
            ));
        }
    }

    Ok(name.to_string())
}

#[cfg(target_os = "windows")]
fn expand_user_profile(raw: &str) -> String {
    if let Ok(profile) = std::env::var("USERPROFILE") {
        raw.replace("%USERPROFILE%", &profile)
            .replace("%userprofile%", &profile)
    } else {
        raw.to_string()
    }
}

#[cfg(target_os = "windows")]
fn query_windows_shell_folder(value_name: &str) -> Option<std::path::PathBuf> {
    let output = std::process::Command::new("reg")
        .args([
            "query",
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders",
            "/v",
            value_name,
        ])
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    for line in stdout.lines() {
        let trimmed = line.trim();
        if !trimmed.to_ascii_lowercase().starts_with(&value_name.to_ascii_lowercase()) {
            continue;
        }
        let mut parts = trimmed.splitn(3, "    ");
        let _name = parts.next()?;
        let _kind = parts.next()?;
        let raw_path = parts.next()?.trim();
        if raw_path.is_empty() {
            continue;
        }
        let expanded = expand_user_profile(raw_path);
        let candidate = std::path::PathBuf::from(expanded);
        if candidate.is_dir() {
            return Some(candidate);
        }
    }

    None
}

fn resolve_known_folder(alias: &str) -> Option<std::path::PathBuf> {
    let key = alias.trim().to_ascii_lowercase();

    #[cfg(target_os = "windows")]
    {
        let home = std::env::var("USERPROFILE").ok().map(std::path::PathBuf::from);
        let onedrive = std::env::var("OneDrive").ok().map(std::path::PathBuf::from);

        let pick = |shell_key: Option<&str>, subfolder: &str| -> Option<std::path::PathBuf> {
            if let Some(sk) = shell_key {
                if let Some(found) = query_windows_shell_folder(sk) {
                    return Some(found);
                }
            }
            if let Some(h) = &home {
                let direct = h.join(subfolder);
                if direct.is_dir() {
                    return Some(direct);
                }
                let od_home = h.join("OneDrive").join(subfolder);
                if od_home.is_dir() {
                    return Some(od_home);
                }
            }
            if let Some(od) = &onedrive {
                let od_path = od.join(subfolder);
                if od_path.is_dir() {
                    return Some(od_path);
                }
            }
            home.as_ref().map(|h| h.join(subfolder))
        };

        return match key.as_str() {
            "desktop" | "my desktop" => pick(Some("Desktop"), "Desktop"),
            "documents" | "document" | "docs" | "my documents" => pick(Some("Personal"), "Documents"),
            "downloads" | "download" | "my downloads" => pick(Some("{374DE290-123F-4565-9164-39C4925E467B}"), "Downloads"),
            "pictures" | "picture" | "photos" | "images" | "my pictures" => pick(Some("My Pictures"), "Pictures"),
            "music" | "my music" => pick(Some("My Music"), "Music"),
            "videos" | "video" | "my videos" => pick(Some("My Video"), "Videos"),
            "home" | "user" | "userprofile" | "profile" => home,
            _ => None,
        };
    }

    #[cfg(not(target_os = "windows"))]
    {
        let home = std::env::var("HOME").ok().map(std::path::PathBuf::from)?;
        match key.as_str() {
            "desktop" | "my desktop" => Some(home.join("Desktop")),
            "documents" | "document" | "docs" | "my documents" => Some(home.join("Documents")),
            "downloads" | "download" | "my downloads" => Some(home.join("Downloads")),
            "pictures" | "picture" | "photos" | "images" | "my pictures" => Some(home.join("Pictures")),
            "music" | "my music" => Some(home.join("Music")),
            "videos" | "video" | "my videos" => Some(home.join("Videos")),
            "home" | "user" | "profile" => Some(home),
            _ => None,
        }
    }
}

fn parse_drive_shorthand(raw: &str) -> Option<std::path::PathBuf> {
    let trimmed = raw.trim().to_ascii_lowercase();
    let bytes = trimmed.as_bytes();

    // Matches "e", "e:", "e:\", "e:/"
    if (bytes.len() == 1 && bytes[0].is_ascii_alphabetic())
        || (bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':')
        || (bytes.len() == 3
            && bytes[0].is_ascii_alphabetic()
            && bytes[1] == b':'
            && (bytes[2] == b'\\' || bytes[2] == b'/'))
    {
        let letter = (bytes[0] as char).to_ascii_uppercase();
        return Some(std::path::PathBuf::from(format!("{letter}:\\")));
    }

    // Matches "e drive", "e: drive", "drive e", "local disk e", "e drive/folder"
    let normalized = raw.trim().replace('/', "\\");
    let lower = normalized.to_ascii_lowercase();

    for prefix in ["drive ", "local disk "] {
        if let Some(rest) = lower.strip_prefix(prefix) {
            let mut chars = rest.chars();
            if let Some(letter) = chars.next() {
                if letter.is_ascii_alphabetic() {
                    let tail = rest[1..].trim_start_matches(':').trim_start_matches('\\').trim();
                    let root = std::path::PathBuf::from(format!("{}:\\", letter.to_ascii_uppercase()));
                    return if tail.is_empty() {
                        Some(root)
                    } else {
                        let original_tail = &normalized[normalized.len() - tail.len()..];
                        Some(root.join(original_tail))
                    };
                }
            }
        }
    }

    if let Some(idx) = lower.find(" drive") {
        let head = lower[..idx].trim().trim_end_matches(':');
        if head.len() == 1 && head.as_bytes()[0].is_ascii_alphabetic() {
            let letter = head.chars().next()?.to_ascii_uppercase();
            let after = normalized[idx + " drive".len()..]
                .trim_start_matches('\\')
                .trim();
            let root = std::path::PathBuf::from(format!("{letter}:\\"));
            return if after.is_empty() {
                Some(root)
            } else {
                Some(root.join(after))
            };
        }
    }

    None
}

fn validate_subpath_components(subpath: &str) -> Result<std::path::PathBuf, String> {
    let mut clean = std::path::PathBuf::new();
    for segment in subpath.replace('/', "\\").split('\\') {
        let part = segment.trim();
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            return Err("Parent directory traversal ('..') is not allowed in target location.".to_string());
        }
        if part.chars().any(|ch| {
            ch == '\0'
                || ch.is_control()
                || matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
        }) {
            return Err(format!("Invalid folder name '{part}' in target location."));
        }
        clean.push(part);
    }
    Ok(clean)
}

fn resolve_target_directory(location: Option<&str>) -> Result<std::path::PathBuf, String> {
    let raw = location
        .unwrap_or("")
        .trim()
        .trim_matches('"')
        .trim_matches('\'')
        .trim();

    if raw.is_empty() {
        return resolve_known_folder("desktop")
            .ok_or_else(|| "Could not locate your Desktop folder.".to_string());
    }

    // Direct known folder alias (e.g., "desktop", "documents")
    if let Some(known) = resolve_known_folder(raw) {
        return Ok(known);
    }

    // Known folder alias with subpath (e.g., "desktop/notes" or "documents\\school")
    let normalized = raw.replace('/', "\\");
    if let Some((first, rest)) = normalized.split_once('\\') {
        if let Some(base) = resolve_known_folder(first) {
            let subpath = validate_subpath_components(rest)?;
            return Ok(base.join(subpath));
        }
    }

    // Drive shorthand (e.g., "e drive", "E:", "drive e/projects")
    if let Some(drive_path) = parse_drive_shorthand(raw) {
        return Ok(drive_path);
    }

    // Explicit absolute path (e.g., "E:\\projects\\notes" or "C:\\Users\\Me\\Desktop")
    let candidate = std::path::PathBuf::from(&normalized);
    if candidate.is_absolute() {
        if normalized.contains("..") {
            return Err("Parent directory traversal ('..') is not allowed in target location.".to_string());
        }
        return Ok(candidate);
    }

    Err(format!(
        "Could not resolve location '{raw}'. Try a folder name like Desktop, Documents, Downloads, a drive like E:\\, or a full folder path."
    ))
}

#[cfg(target_os = "windows")]
fn is_protected_system_path(path: &Path) -> bool {
    let normalized = path
        .to_string_lossy()
        .replace('/', "\\")
        .to_ascii_lowercase();
    let trimmed = normalized.strip_prefix(r"\\?\").unwrap_or(&normalized);

    let mut protected = vec![
        r"c:\windows".to_string(),
        r"c:\program files".to_string(),
        r"c:\program files (x86)".to_string(),
        r"c:\programdata".to_string(),
    ];

    for var in ["WINDIR", "SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramData"] {
        if let Ok(value) = std::env::var(var) {
            protected.push(value.replace('/', "\\").to_ascii_lowercase());
        }
    }

    protected.iter().any(|root| {
        let root = root.trim_end_matches('\\');
        trimmed == root || trimmed.starts_with(&format!(r"{root}\"))
    })
}

#[cfg(not(target_os = "windows"))]
fn is_protected_system_path(path: &Path) -> bool {
    let s = path.to_string_lossy();
    ["/System", "/bin", "/sbin", "/usr/bin", "/usr/sbin", "/etc"]
        .iter()
        .any(|root| s == *root || s.starts_with(&format!("{root}/")))
}

fn build_file_bytes(file_name: &str, content: &str) -> (Vec<u8>, String) {
    let ext = Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        "docx" => (document_builder::build_docx(content), "Word document (.docx)".to_string()),
        "doc" => (document_builder::build_rtf(content), "Word-compatible document (.doc)".to_string()),
        "rtf" => (document_builder::build_rtf(content), "Rich Text document (.rtf)".to_string()),
        "pdf" => (document_builder::build_pdf(content), "PDF document (.pdf)".to_string()),
        "" => (content.as_bytes().to_vec(), "file".to_string()),
        other => (content.as_bytes().to_vec(), format!(".{other} file")),
    }
}

pub fn create_file(
    file_name: &str,
    location: Option<&str>,
    content: Option<&str>,
    overwrite: Option<bool>,
) -> Result<CreatedFileInfo, String> {
    let clean_name = validate_file_name(file_name)?;
    let raw_content = content.unwrap_or("");

    if raw_content.len() > MAX_CREATE_FILE_SIZE {
        return Err("File content is too large (maximum 5 MB).".to_string());
    }

    let target_dir = resolve_target_directory(location)?;

    if is_protected_system_path(&target_dir) {
        return Err(format!(
            "Refusing to create files inside a protected system folder: {}",
            target_dir.display()
        ));
    }

    // Verify drive root exists before creating subdirectories (e.g., E:\)
    #[cfg(target_os = "windows")]
    {
        if let Some(prefix) = target_dir.components().next() {
            let root = std::path::PathBuf::from(prefix.as_os_str()).join("\\");
            if !root.exists() {
                return Err(format!(
                    "Drive {} does not exist on this computer.",
                    root.display()
                ));
            }
        }
    }

    if !target_dir.exists() {
        fs::create_dir_all(&target_dir)
            .map_err(|error| format!("Could not create folder '{}': {error}", target_dir.display()))?;
    }

    if !target_dir.is_dir() {
        return Err(format!("'{}' is not a folder.", target_dir.display()));
    }

    let target_path = target_dir.join(&clean_name);

    if is_protected_system_path(&target_path) {
        return Err("Refusing to write inside a protected system folder.".to_string());
    }

    if target_path.exists() && !overwrite.unwrap_or(false) {
        return Err(format!(
            "A file named '{clean_name}' already exists at {}.",
            target_path.display()
        ));
    }

    let (bytes, file_type) = build_file_bytes(&clean_name, raw_content);
    let bytes_written = bytes.len() as u64;

    fs::write(&target_path, &bytes)
        .map_err(|error| format!("Could not write '{}': {error}", target_path.display()))?;

    let display_path = target_path.to_string_lossy().into_owned();
    let display_dir = target_dir.to_string_lossy().into_owned();

    Ok(CreatedFileInfo {
        name: clean_name.clone(),
        path: display_path.clone(),
        directory: display_dir,
        file_type,
        bytes_written,
        message: "File created successfully.".to_string(),
    })
}

const MAX_READ_FILE_BYTES: u64 = 15 * 1024 * 1024;
const MAX_READ_OUTPUT_CHARS: usize = 12_000;
const SENSITIVE_READ_EXTENSIONS: &[&str] = &[
    "env", "pem", "key", "pfx", "p12", "kdbx",
];

fn normalize_lookup_key(raw: &str) -> String {
    raw.trim()
        .to_ascii_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect()
}

fn extension_priority(ext: &str) -> i32 {
    match ext {
        "docx" => 10,
        "pdf" => 9,
        "txt" => 8,
        "doc" => 7,
        "rtf" => 6,
        "md" => 5,
        "csv" => 4,
        "json" => 3,
        _ => 1,
    }
}

fn find_matching_file_in_dir(dir: &Path, query: &str) -> Option<std::path::PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    let wanted_lower = query.trim().to_ascii_lowercase();
    let wanted_stem = Path::new(query.trim())
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(query.trim())
        .to_ascii_lowercase();
    let wanted_norm = normalize_lookup_key(&wanted_stem);
    let has_explicit_ext = Path::new(query.trim()).extension().is_some();

    let mut best: Option<(i32, i32, std::path::PathBuf)> = None;

    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_file() {
            continue;
        }
        let path = entry.path();
        let file_name = entry.file_name().to_string_lossy().into_owned();
        let file_lower = file_name.to_ascii_lowercase();
        let stem_lower = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&file_name)
            .to_ascii_lowercase();
        let ext_lower = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();

        let score = if file_lower == wanted_lower {
            100
        } else if !has_explicit_ext && stem_lower == wanted_lower {
            90
        } else if !wanted_norm.is_empty() && normalize_lookup_key(&stem_lower) == wanted_norm {
            80
        } else if !has_explicit_ext
            && !wanted_norm.is_empty()
            && wanted_norm.len() >= 3
            && normalize_lookup_key(&stem_lower).contains(&wanted_norm)
        {
            50
        } else {
            0
        };

        if score == 0 {
            continue;
        }

        let ext_score = extension_priority(&ext_lower);
        let replace = match &best {
            None => true,
            Some((best_score, best_ext, _)) => {
                score > *best_score || (score == *best_score && ext_score > *best_ext)
            }
        };
        if replace {
            best = Some((score, ext_score, path));
        }
    }

    best.map(|(_, _, path)| path)
}

fn resolve_desktop_file(
    file_name: &str,
    location: Option<&str>,
) -> Result<(std::path::PathBuf, String), String> {
    let raw_name = file_name.trim().trim_matches('"').trim_matches('\'').trim();
    if raw_name.is_empty() {
        return Err("Please provide a file name.".to_string());
    }

    let raw_path = Path::new(raw_name);
    if raw_path.is_absolute() {
        let name = raw_path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| "Invalid file path.".to_string())?;
        let clean_name = validate_file_name(name)?;
        if is_protected_system_path(raw_path) {
            return Err("Refusing to access files inside a protected system folder.".to_string());
        }
        if raw_path.is_file() {
            return Ok((raw_path.to_path_buf(), clean_name));
        }
        if let Some(parent) = raw_path.parent() {
            if let Some(matched) = find_matching_file_in_dir(parent, &clean_name) {
                let matched_name = matched
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(&clean_name)
                    .to_string();
                return Ok((matched, matched_name));
            }
        }
        return Err("Could not find that file.".to_string());
    }

    let clean_name = validate_file_name(raw_name)?;
    let explicit_location = location
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let candidate_dirs = if let Some(loc) = explicit_location {
        vec![resolve_target_directory(Some(loc))?]
    } else {
        let mut dirs = Vec::new();
        for alias in ["desktop", "documents", "downloads"] {
            if let Some(dir) = resolve_known_folder(alias) {
                if !dirs.contains(&dir) {
                    dirs.push(dir);
                }
            }
        }
        if dirs.is_empty() {
            return Err("Could not locate your Desktop, Documents, or Downloads folder.".to_string());
        }
        dirs
    };

    for dir in &candidate_dirs {
        if is_protected_system_path(dir) {
            return Err("Refusing to access files inside a protected system folder.".to_string());
        }
        let exact = dir.join(&clean_name);
        if exact.is_file() {
            return Ok((exact, clean_name));
        }
        if let Some(matched) = find_matching_file_in_dir(dir, &clean_name) {
            let matched_name = matched
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(&clean_name)
                .to_string();
            return Ok((matched, matched_name));
        }
    }

    Err(format!("Could not find '{clean_name}' in the requested folder."))
}

pub fn open_desktop_file(
    file_name: &str,
    location: Option<&str>,
) -> Result<String, String> {
    let (resolved_path, display_name) = resolve_desktop_file(file_name, location)?;

    let metadata = fs::symlink_metadata(&resolved_path)
        .map_err(|error| format!("Could not access '{display_name}': {error}"))?;
    if metadata.file_type().is_symlink() {
        return Err("Opening symbolic links is not supported.".to_string());
    }
    if !metadata.is_file() {
        return Err(format!("'{display_name}' is not a file."));
    }

    open::that_detached(&resolved_path)
        .map_err(|error| format!("Could not open '{display_name}': {error}"))?;

    Ok("File opened successfully.".to_string())
}

pub fn read_desktop_file(
    file_name: &str,
    location: Option<&str>,
) -> Result<ReadFileResult, String> {
    let (resolved_path, display_name) = resolve_desktop_file(file_name, location)?;

    let metadata = fs::symlink_metadata(&resolved_path)
        .map_err(|error| format!("Could not access file: {error}"))?;
    if metadata.file_type().is_symlink() {
        return Err("Reading symbolic links is not supported.".to_string());
    }
    if !metadata.is_file() {
        return Err("Selected path is not a file.".to_string());
    }
    if metadata.len() > MAX_READ_FILE_BYTES {
        return Err("This file is too large to read aloud (maximum 15 MB).".to_string());
    }

    let ext = resolved_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();

    let lower_name = display_name.to_ascii_lowercase();
    if lower_name == ".env"
        || lower_name.starts_with(".env.")
        || SENSITIVE_READ_EXTENSIONS.contains(&ext.as_str())
    {
        return Err("Refusing to read sensitive credential or key files.".to_string());
    }
    if BLOCKED_CREATE_EXTENSIONS.contains(&ext.as_str()) {
        return Err("Cannot read binary executable files.".to_string());
    }

    let bytes = fs::read(&resolved_path)
        .map_err(|error| format!("Could not read file: {error}"))?;

    let (raw_text, file_type) = match ext.as_str() {
        "docx" => (
            document_reader::extract_docx_text(&bytes)?,
            "Word document".to_string(),
        ),
        "rtf" => (
            document_reader::extract_rtf_text(&bytes)?,
            "RTF document".to_string(),
        ),
        "doc" => {
            if bytes.starts_with(b"{\\rtf") {
                (
                    document_reader::extract_rtf_text(&bytes)?,
                    "Word document".to_string(),
                )
            } else {
                return Err(
                    "Legacy binary .doc files cannot be read directly. Save it as .docx or open it in Word.".to_string(),
                );
            }
        }
        "pdf" => (
            document_reader::extract_pdf_text(&bytes)?,
            "PDF document".to_string(),
        ),
        _ => {
            let sample = &bytes[..bytes.len().min(4096)];
            if sample.contains(&0) {
                return Err("This file appears to be binary and cannot be read as text.".to_string());
            }
            let text = match String::from_utf8(bytes) {
                Ok(utf8) => utf8,
                Err(err) => String::from_utf8_lossy(&err.into_bytes()).into_owned(),
            };
            let label = if ext.is_empty() {
                "file".to_string()
            } else {
                format!(".{ext} file")
            };
            (text, label)
        }
    };

    let mut truncated = false;
    let content = if raw_text.chars().count() > MAX_READ_OUTPUT_CHARS {
        truncated = true;
        raw_text.chars().take(MAX_READ_OUTPUT_CHARS).collect::<String>()
    } else {
        raw_text
    };

    Ok(ReadFileResult {
        name: display_name,
        file_type,
        content,
        truncated,
    })
}

#[cfg(test)]
mod create_file_tests {
    use super::*;

    #[test]
    fn validates_file_names() {
        assert_eq!(validate_file_name("vedant.txt").unwrap(), "vedant.txt");
        assert_eq!(validate_file_name(" report.docx ").unwrap(), "report.docx");
        assert!(validate_file_name("").is_err());
        assert!(validate_file_name("../secret.txt").is_err());
        assert!(validate_file_name("CON.txt").is_err());
        assert!(validate_file_name("malware.exe").is_err());
        assert!(validate_file_name("bad:name.txt").is_err());
    }

    #[test]
    fn parses_drive_shorthand() {
        assert_eq!(parse_drive_shorthand("e drive"), Some(std::path::PathBuf::from("E:\\")));
        assert_eq!(parse_drive_shorthand("E:"), Some(std::path::PathBuf::from("E:\\")));
        assert_eq!(parse_drive_shorthand("E:\\"), Some(std::path::PathBuf::from("E:\\")));
        assert_eq!(parse_drive_shorthand("drive d"), Some(std::path::PathBuf::from("D:\\")));
        assert_eq!(
            parse_drive_shorthand("e drive/notes"),
            Some(std::path::PathBuf::from("E:\\notes"))
        );
    }

    #[test]
    fn blocks_protected_system_paths() {
        #[cfg(target_os = "windows")]
        {
            assert!(is_protected_system_path(Path::new(r"C:\Windows\System32")));
            assert!(is_protected_system_path(Path::new(r"C:\Program Files\App")));
            assert!(!is_protected_system_path(Path::new(r"E:\notes")));
        }
    }

    #[test]
    fn creates_text_and_docx_files_in_temp_dir() {
        let temp_dir = std::env::temp_dir().join(format!(
            "flexiaura-create-file-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        let txt = create_file(
            "abc.txt",
            Some(temp_dir.to_str().unwrap()),
            Some("hello world"),
            Some(true),
        )
        .unwrap();
        assert_eq!(fs::read_to_string(&txt.path).unwrap(), "hello world");

        let docx = create_file(
            "notes.docx",
            Some(temp_dir.to_str().unwrap()),
            Some("Hello Word"),
            Some(true),
        )
        .unwrap();
        let docx_bytes = fs::read(&docx.path).unwrap();
        assert!(docx_bytes.starts_with(b"PK\x03\x04"));

        let duplicate = create_file(
            "abc.txt",
            Some(temp_dir.to_str().unwrap()),
            Some("overwrite attempt"),
            Some(false),
        );
        assert!(duplicate.is_err());

        // Smart lookup without extension and ignoring underscores/spaces
        let tls = create_file(
            "TLS_Report.docx",
            Some(temp_dir.to_str().unwrap()),
            Some("TLS handshake summary"),
            Some(true),
        )
        .unwrap();
        let read_exact_stem = read_desktop_file("TLS_Report", Some(temp_dir.to_str().unwrap())).unwrap();
        assert_eq!(read_exact_stem.content, "TLS handshake summary");
        assert_eq!(read_exact_stem.name, "TLS_Report.docx");

        let read_fuzzy = read_desktop_file("tls report", Some(temp_dir.to_str().unwrap())).unwrap();
        assert_eq!(read_fuzzy.content, "TLS handshake summary");
        assert!(Path::new(&tls.path).exists());

        let read_txt = read_desktop_file("abc.txt", Some(temp_dir.to_str().unwrap())).unwrap();
        assert_eq!(read_txt.content, "hello world");

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
