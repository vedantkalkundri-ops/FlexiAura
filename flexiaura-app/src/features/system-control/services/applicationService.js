
import { invoke } from "@tauri-apps/api/core";

export async function launchApplication(appId) {
  try {
    return await invoke("launch_application", { appId });
  } catch (error) {
    console.error("Failed to launch application:", error);
    throw error;
  }
}

export async function playSpotify({ query, uri = null }) {
  try {
    return await invoke("play_spotify", { query, uri });
  } catch (error) {
    console.error("Failed to play on Spotify:", error);
    throw error;
  }
}

export async function openUrl(url) {
  try {
    return await invoke("open_url", { url });
  } catch (error) {
    console.error("Failed to open URL:", error);
    throw error;
  }
}
