use std::sync::Mutex;

pub type ScreenCapturePermission = Mutex<bool>;

pub fn set_permission(
    enabled: bool,
    permission: &ScreenCapturePermission,
) -> Result<bool, String> {
    let mut status = permission
        .lock()
        .map_err(|_| "Permission lock failed.".to_string())?;

    *status = enabled;

    Ok(*status)
}

pub fn check_permission(
    permission: &ScreenCapturePermission,
) -> Result<(), String> {
    let status = permission
        .lock()
        .map_err(|_| "Permission lock failed.".to_string())?;

    if !*status {
        return Err("Screen capture permission has not been granted.".to_string());
    }

    Ok(())
}