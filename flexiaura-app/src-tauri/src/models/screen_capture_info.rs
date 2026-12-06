use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenCaptureInfo {
    pub image_path: String,
    pub width: u32,
    pub height: u32,
}