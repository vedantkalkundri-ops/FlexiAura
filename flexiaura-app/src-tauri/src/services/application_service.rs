use serde::Deserialize;
use serde::Serialize;
use std::process::Command;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyPlayResult {
    pub played_directly: bool,
    pub launched: String,
    pub message: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct StartApp {
    name: Option<String>,
    #[serde(rename = "AppID")]
    app_id: Option<String>,
}

fn normalize_app_key(raw: &str) -> String {
    raw.trim()
        .to_ascii_lowercase()
        .replace(['-', '_'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn is_valid_spotify_uri(uri: &str) -> bool {
    let parts: Vec<&str> = uri.split(':').collect();
    if parts.len() != 3 || parts[0] != "spotify" {
        return false;
    }
    let kind_ok = matches!(parts[1], "track" | "album" | "playlist" | "artist");
    let id_ok = !parts[2].is_empty()
        && parts[2].len() <= 40
        && parts[2].chars().all(|c| c.is_ascii_alphanumeric());
    kind_ok && id_ok
}

fn percent_encode(input: &str) -> String {
    let mut encoded = String::with_capacity(input.len() * 2);
    for byte in input.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

fn is_valid_http_url(url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed.len() > 2048 || trimmed.chars().any(|c| c.is_control() || c == ' ') {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    lower.starts_with("https://") || lower.starts_with("http://")
}

#[cfg(target_os = "windows")]
fn known_alias_targets(key: &str) -> (&'static [&'static str], &'static [&'static str]) {
    // Returns (candidate executable/URI targets, candidate Start Menu search names)
    match key {
        "notepad" => (&["notepad.exe"], &["Notepad"]),
        "calculator" | "calc" => (&["calc.exe"], &["Calculator"]),
        "paint" | "ms paint" | "mspaint" => (&["mspaint.exe"], &["Paint"]),
        "explorer" | "file explorer" | "files" | "my computer" => (&["explorer.exe"], &["File Explorer"]),
        "cmd" | "command prompt" | "command line" => (&["cmd.exe"], &["Command Prompt"]),
        "powershell" | "windows powershell" => (&["powershell.exe"], &["Windows PowerShell"]),
        "terminal" | "windows terminal" => (&["wt.exe"], &["Terminal", "Windows Terminal"]),
        "task manager" | "taskmgr" => (&["taskmgr.exe"], &["Task Manager"]),
        "control panel" | "control" => (&["control.exe"], &["Control Panel"]),
        "settings" | "windows settings" => (&["ms-settings:"], &["Settings"]),
        "snipping tool" | "screenshot tool" => (&["SnippingTool.exe"], &["Snipping Tool"]),
        "chrome" | "google chrome" => (&["chrome.exe"], &["Google Chrome"]),
        "edge" | "microsoft edge" => (&["msedge.exe"], &["Microsoft Edge"]),
        "firefox" | "mozilla firefox" => (&["firefox.exe"], &["Firefox"]),
        "vscode" | "vs code" | "visual studio code" | "code" => (&["code.cmd", "code.exe"], &["Visual Studio Code"]),
        "spotify" => (&["spotify:"], &["Spotify"]),
        "word" | "ms word" | "microsoft word" | "winword" => (&["winword.exe"], &["Word"]),
        "excel" | "ms excel" | "microsoft excel" => (&["excel.exe"], &["Excel"]),
        "powerpoint" | "ms powerpoint" | "microsoft powerpoint" | "powerpnt" => (&["powerpnt.exe"], &["PowerPoint"]),
        "outlook" | "microsoft outlook" => (&["outlook.exe"], &["Outlook"]),
        "discord" => (&[], &["Discord"]),
        "whatsapp" => (&[], &["WhatsApp"]),
        "telegram" => (&[], &["Telegram"]),
        "teams" | "microsoft teams" => (&[], &["Microsoft Teams", "Teams"]),
        "zoom" => (&[], &["Zoom"]),
        "vlc" | "vlc media player" => (&["vlc.exe"], &["VLC media player"]),
        "steam" => (&[], &["Steam"]),
        "obs" | "obs studio" => (&[], &["OBS Studio"]),
        "notion" => (&[], &["Notion"]),
        "slack" => (&[], &["Slack"]),
        "postman" => (&[], &["Postman"]),
        _ => (&[], &[]),
    }
}

#[cfg(target_os = "windows")]
fn try_spawn_target(target: &str) -> bool {
    if target.ends_with(':') {
        return open::that_detached(target).is_ok();
    }
    Command::new(target).spawn().is_ok()
}

#[cfg(target_os = "windows")]
fn list_start_apps() -> Vec<StartApp> {
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress",
        ])
        .output();

    let Ok(output) = output else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let trimmed = stdout.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }

    if trimmed.starts_with('[') {
        serde_json::from_str::<Vec<StartApp>>(trimmed).unwrap_or_default()
    } else {
        serde_json::from_str::<StartApp>(trimmed)
            .map(|item| vec![item])
            .unwrap_or_default()
    }
}

#[cfg(target_os = "windows")]
fn find_best_start_app(apps: &[StartApp], queries: &[String]) -> Option<(String, String)> {
    let mut best: Option<(i32, usize, String, String)> = None;

    for app in apps {
        let Some(name) = app.name.as_deref() else { continue };
        let Some(app_id) = app.app_id.as_deref() else { continue };
        if name.trim().is_empty() || app_id.trim().is_empty() {
            continue;
        }
        let norm_name = normalize_app_key(name);
        let words: Vec<&str> = norm_name.split_whitespace().collect();

        for query in queries {
            let norm_query = normalize_app_key(query);
            if norm_query.is_empty() {
                continue;
            }
            let score = if norm_name == norm_query {
                100
            } else if norm_name.starts_with(&norm_query) {
                80
            } else if words.contains(&norm_query.as_str()) {
                65
            } else if norm_name.contains(&norm_query) {
                50
            } else if norm_name.len() >= 4 && norm_query.contains(&norm_name) {
                30
            } else {
                0
            };

            if score == 0 {
                continue;
            }

            let candidate_len = norm_name.len();
            let replace = match &best {
                None => true,
                Some((best_score, best_len, _, _)) => {
                    score > *best_score || (score == *best_score && candidate_len < *best_len)
                }
            };
            if replace {
                best = Some((score, candidate_len, name.to_string(), app_id.to_string()));
            }
        }
    }

    best.map(|(_, _, name, app_id)| (name, app_id))
}

#[cfg(target_os = "windows")]
fn try_launch_via_where(key: &str) -> Option<String> {
    let safe_name = key.replace(' ', "");
    if safe_name.is_empty()
        || !safe_name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return None;
    }

    let candidate_exe = if safe_name.to_ascii_lowercase().ends_with(".exe") {
        safe_name.clone()
    } else {
        format!("{safe_name}.exe")
    };

    let output = Command::new("where.exe").arg(&candidate_exe).output().ok()?;
    if !output.status.success() {
        return None;
    }
    let first_line = String::from_utf8_lossy(&output.stdout)
        .lines()
        .next()?
        .trim()
        .to_string();
    if first_line.is_empty() {
        return None;
    }
    Command::new(&first_line).spawn().ok()?;
    Some(candidate_exe)
}

pub fn launch_application(app_id: &str) -> Result<String, String> {
    let raw = app_id.trim();
    if raw.is_empty() {
        return Err("Please specify an application name to open.".to_string());
    }
    if raw.len() > 120 || raw.chars().any(|c| c.is_control()) {
        return Err("Invalid application name.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        let key = normalize_app_key(raw);
        let (targets, search_names) = known_alias_targets(&key);

        for target in targets {
            if try_spawn_target(target) {
                return Ok(format!("Successfully launched {raw}."));
            }
        }

        let mut queries: Vec<String> = search_names.iter().map(|s| (*s).to_string()).collect();
        queries.push(raw.to_string());

        let apps = list_start_apps();
        if let Some((display_name, start_app_id)) = find_best_start_app(&apps, &queries) {
            let folder_target = format!(r"shell:AppsFolder\{start_app_id}");
            Command::new("explorer.exe")
                .arg(folder_target)
                .spawn()
                .map_err(|error| format!("Failed to launch {display_name}: {error}"))?;
            return Ok(format!("Successfully launched {display_name}."));
        }

        if let Some(exe) = try_launch_via_where(&key) {
            return Ok(format!("Successfully launched {exe}."));
        }

        return Err(format!(
            "Could not find an installed application matching '{raw}'."
        ));
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = raw;
        Err("Application launching is not yet supported on this platform.".to_string())
    }
}

pub fn play_spotify(query: &str, uri: Option<&str>) -> Result<SpotifyPlayResult, String> {
    let clean_query = query.trim();
    if clean_query.is_empty() && uri.unwrap_or("").trim().is_empty() {
        return Err("Please provide a song, artist, or playlist to play on Spotify.".to_string());
    }

    if let Some(raw_uri) = uri.map(str::trim).filter(|s| !s.is_empty()) {
        if !is_valid_spotify_uri(raw_uri) {
            return Err("Invalid Spotify URI.".to_string());
        }
        open::that_detached(raw_uri)
            .map_err(|error| format!("Could not open Spotify to play '{clean_query}': {error}"))?;
        return Ok(SpotifyPlayResult {
            played_directly: true,
            launched: raw_uri.to_string(),
            message: format!("Playing \"{clean_query}\" on Spotify."),
        });
    }

    let search_uri = format!("spotify:search:{}", percent_encode(clean_query));
    open::that_detached(&search_uri)
        .map_err(|error| format!("Could not open Spotify for '{clean_query}': {error}"))?;

    Ok(SpotifyPlayResult {
        played_directly: false,
        launched: search_uri,
        message: format!(
            "Opened Spotify search for \"{clean_query}\". Click Play to start it (add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET to backend/.env for automatic direct playback)."
        ),
    })
}

pub fn open_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if !is_valid_http_url(trimmed) {
        return Err("Only valid http:// and https:// URLs can be opened.".to_string());
    }
    open::that_detached(trimmed)
        .map_err(|error| format!("Could not open URL '{trimmed}': {error}"))?;
    Ok(format!("Opened {trimmed}."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_spotify_uris() {
        assert!(is_valid_spotify_uri("spotify:track:2WjO8esLemTbsqMEak07B9"));
        assert!(is_valid_spotify_uri("spotify:playlist:37i9dQZF1DZ06evO1SeOS4"));
        assert!(!is_valid_spotify_uri("spotify:track:../bad"));
        assert!(!is_valid_spotify_uri("javascript:alert(1)"));
    }

    #[test]
    fn percent_encodes_queries() {
        assert_eq!(percent_encode("laavan song"), "laavan%20song");
        assert_eq!(percent_encode("a&b=c"), "a%26b%3Dc");
    }

    #[test]
    fn validates_http_urls() {
        assert!(is_valid_http_url("https://www.youtube.com/results?search_query=laavan"));
        assert!(!is_valid_http_url("file:///C:/Windows/System32"));
        assert!(!is_valid_http_url("javascript:alert(1)"));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn matches_start_apps_intelligently() {
        let apps = vec![
            StartApp {
                name: Some("Google Chrome".to_string()),
                app_id: Some("Chrome".to_string()),
            },
            StartApp {
                name: Some("Spotify".to_string()),
                app_id: Some("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify".to_string()),
            },
        ];
        assert_eq!(
            find_best_start_app(&apps, &["spotify".to_string()]).map(|(n, _)| n),
            Some("Spotify".to_string())
        );
        assert_eq!(
            find_best_start_app(&apps, &["chrome".to_string()]).map(|(n, _)| n),
            Some("Google Chrome".to_string())
        );
    }
}
