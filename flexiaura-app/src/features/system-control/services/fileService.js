
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";

export async function selectFolder() {
  try {
    const selectedPath = await open({
      directory: true,
      multiple: false,
      title: "Select a folder for FlexiAura"
    });

    return selectedPath;
  } catch (error) {
    console.error("Folder selection failed:", error);
    throw error;
  }
}

export async function getDirectoryContents(path) {
  try {
    return await invoke("list_directory", { path });
  } catch (error) {
    console.error("Failed to read directory:", error);
    throw error;
  }
}

export async function approveDirectory(path) {
  try {
    return await invoke("approve_directory", { path });
  } catch (error) {
    console.error("Directory approval failed:", error);
    throw error;
  }
}

export async function revokeDirectory(path) {
  try {
    return await invoke("revoke_directory", { path });
  } catch (error) {
    console.error("Directory revocation failed:", error);
    throw error;
  }
}

export async function openFile(path) {
  try {
    return await invoke("open_file", { path });
  } catch (error) {
    console.error("File opening failed:", error);
    throw error;
  }
}

export async function searchFiles(path, query) {
  try {
    return await invoke("search_files", {
      path,
      query
    });
  } catch (error) {
    console.error("File search failed:", error);
    throw error;
  }
}

export async function searchUserFiles(query, scope = null) {
  try {
    return await invoke("search_user_files", { query, scope });
  } catch (error) {
    console.error("Assistant file search failed:", error);
    throw error;
  }
}

export async function readTextPreview(path) {
  try {
    return await invoke("read_text_preview", { path });
  } catch (error) {
    console.error("Text preview failed:", error);
    throw error;
  }
}

export async function readImagePreview(path) {
  try {
    return await invoke("read_image_preview", { path });
  } catch (error) {
    console.error("Image preview failed:", error);
    throw error;
  }
}

export async function createFile({
  fileName,
  location = null,
  content = "",
  overwrite = false,
}) {
  try {
    return await invoke("create_file", {
      fileName,
      location,
      content,
      overwrite,
    });
  } catch (error) {
    console.error("File creation failed:", error);
    throw error;
  }
}

export async function openDesktopFile({ fileName, location = null }) {
  try {
    return await invoke("open_desktop_file", {
      fileName,
      location,
    });
  } catch (error) {
    console.error("Desktop file opening failed:", error);
    throw error;
  }
}

export async function readDesktopFile({ fileName, location = null }) {
  try {
    return await invoke("read_desktop_file", {
      fileName,
      location,
    });
  } catch (error) {
    console.error("Desktop file reading failed:", error);
    throw error;
  }
}
