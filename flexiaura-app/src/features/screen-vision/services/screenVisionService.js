import { invoke } from "@tauri-apps/api/core";

export async function captureScreen({ includeImageData = false } = {}) {
  try {
    return await invoke("capture_screen", { includeImageData });
  } catch (error) {
    console.error("Screen capture failed:", error);
    throw error;
  }
}

export async function captureScreenForAssistant() {
  const permissionWasGranted = await getScreenCapturePermission();
  if (!permissionWasGranted) await setScreenCapturePermission(true);

  try {
    return await captureScreen({ includeImageData: true });
  } finally {
    // Assistant captures are request-scoped; revoke the temporary permission
    // and remove the cached image after its bytes have been returned.
    if (!permissionWasGranted) await setScreenCapturePermission(false);
  }
}

export async function setScreenCapturePermission(enabled) {
  return await invoke("set_screen_capture_permission", { enabled });
}

export async function getScreenCapturePermission() {
  return await invoke("get_screen_capture_permission");
}
