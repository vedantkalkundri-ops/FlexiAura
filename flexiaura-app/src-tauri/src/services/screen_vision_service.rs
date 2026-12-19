use std::path::Path;
use xcap::Monitor;
use std::fs;
use base64::{engine::general_purpose::STANDARD, Engine as _};

use crate::models::screen_capture_info::ScreenCaptureInfo;

fn cleanup_old_screenshots(output_path: &Path) -> Result<(), String> {
    let directory = output_path
        .parent()
        .ok_or("Invalid screenshot directory.")?;

    let current_name = output_path
        .file_name()
        .ok_or("Invalid screenshot filename.")?
        .to_string_lossy()
        .into_owned();

    let entries = fs::read_dir(directory)
        .map_err(|error| format!("Unable to read screenshot directory: {error}"))?;

    for entry in entries {
        let entry = entry
            .map_err(|error| format!("Unable to read directory entry: {error}"))?;

        let file_type = entry
            .file_type()
            .map_err(|error| format!("Unable to check file type: {error}"))?;

        if !file_type.is_file() {
            continue;
        }

        let filename = entry.file_name();
        let filename = filename.to_string_lossy();

        let is_old_screenshot =
            filename.starts_with("flexiaura-screenshot-")
            && filename.ends_with(".png")
            && filename != current_name;

        if is_old_screenshot {
            fs::remove_file(entry.path())
                .map_err(|error| format!("Unable to delete old screenshot: {error}"))?;
        }
    }

    Ok(())
}


pub fn capture_primary_screen(
    output_path: &Path,
    include_image_data: bool,
) -> Result<ScreenCaptureInfo, String> {

    let monitors = Monitor::all()
        .map_err(|error| format!("Unable to detect monitors: {error}"))?;

    let monitor = monitors
        .iter()
        .find(|monitor| monitor.is_primary().unwrap_or(false))
        .or_else(|| monitors.first())
        .ok_or("No monitor found.")?;

    let image = monitor
        .capture_image()
        .map_err(|error| format!("Screenshot capture failed: {error}"))?;

    let width = image.width();
    let height = image.height();

    image
        .save(output_path)
        .map_err(|error| format!("Unable to save screenshot: {error}"))?;
    cleanup_old_screenshots(output_path)?;

    let image_data_base64 = if include_image_data {
        let image_bytes = fs::read(output_path)
            .map_err(|error| format!("Unable to read screenshot for analysis: {error}"))?;
        Some(STANDARD.encode(image_bytes))
    } else {
        None
    };

    Ok(ScreenCaptureInfo {
        image_path: output_path.to_string_lossy().into_owned(),
        width,
        height,
        image_data_base64,
    })
}

pub fn cleanup_all_screenshots(directory: &Path) -> Result<(), String> {
    let entries = fs::read_dir(directory)
        .map_err(|error| format!("Unable to read cache directory: {error}"))?;

    for entry in entries {
        let entry = entry
            .map_err(|error| format!("Unable to read cache entry: {error}"))?;

        let file_type = entry
            .file_type()
            .map_err(|error| format!("Unable to check file type: {error}"))?;

        if !file_type.is_file() {
            continue;
        }

        let filename = entry.file_name();
        let filename = filename.to_string_lossy();

        if filename.starts_with("flexiaura-screenshot-")
            && filename.ends_with(".png")
        {
            fs::remove_file(entry.path())
                .map_err(|error| format!("Unable to delete screenshot: {error}"))?;
        }
    }

    Ok(())
}
