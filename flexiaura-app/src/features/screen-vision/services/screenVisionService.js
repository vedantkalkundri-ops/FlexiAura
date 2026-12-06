import { invoke } from "@tauri-apps/api/core";

export async function captureScreen() {
  try {
    return await invoke("capture_screen");
  } catch (error) {
    console.error("Screen capture failed:", error);
    throw error;
  }
}

export async function setScreenCapturePermission(enabled) {
  return await invoke("set_screen_capture_permission", { enabled });
}

export async function getScreenCapturePermission() {
  return await invoke("get_screen_capture_permission");
}