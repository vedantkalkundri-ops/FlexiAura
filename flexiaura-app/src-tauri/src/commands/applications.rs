
use crate::services::application_service::{self, SpotifyPlayResult};

#[tauri::command]
pub fn launch_application(app_id: String) -> Result<String, String> {
    application_service::launch_application(&app_id)
}

#[tauri::command]
pub fn play_spotify(query: String, uri: Option<String>) -> Result<SpotifyPlayResult, String> {
    application_service::play_spotify(&query, uri.as_deref())
}

#[tauri::command]
pub fn open_url(url: String) -> Result<String, String> {
    application_service::open_url(&url)
}
