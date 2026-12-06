use std::path::Path;
use std::process::Command;

use crate::services::permission_service::ApprovedDirectories;

pub fn open_file(
    path: &str,
    approved: &ApprovedDirectories,
) -> Result<String, String> {
    let canonical_path = std::fs::canonicalize(path)
        .map_err(|error| format!("Invalid file path: {error}"))?;

    if !canonical_path.is_file() {
        return Err("Selected path is not a file.".to_string());
    }

    let is_approved = crate::services::permission_service::is_directory_approved(
        canonical_path.parent()
            .and_then(Path::to_str)
            .ok_or("Invalid parent directory.")?,
        approved,
    )?;

    if !is_approved {
        return Err("Access denied: file is outside approved directories.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "", canonical_path.to_str().unwrap()])
            .spawn()
            .map_err(|error| format!("Unable to open file: {error}"))?;
    }

    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(&canonical_path)
            .spawn()
            .map_err(|error| format!("Unable to open file: {error}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&canonical_path)
            .spawn()
            .map_err(|error| format!("Unable to open file: {error}"))?;
    }

    Ok("File opened successfully.".to_string())
}