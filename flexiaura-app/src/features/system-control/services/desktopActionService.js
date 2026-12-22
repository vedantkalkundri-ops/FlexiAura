import { launchApplication, openUrl, playSpotify } from "./applicationService.js";
import { createFile, openDesktopFile, readDesktopFile } from "./fileService.js";

export function isTauriRuntime() {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

function getErrorMessage(error) {
  if (typeof error === "string") return error;
  if (error?.message) return error.message;
  return String(error);
}

function buildPendingSummary(actions = []) {
  return actions
    .map((action) => {
      if (action.type === "create_file") {
        return "Creating file...";
      }
      if (action.type === "read_file") {
        return "Reading file...";
      }
      if (action.type === "open_file") {
        return "Opening file...";
      }
      if (action.type === "open_application") {
        return `Opening ${action.appName}...`;
      }
      if (action.type === "play_spotify") {
        const label = action.trackName
          ? `"${action.trackName}"${action.artist ? ` by ${action.artist}` : ""}`
          : `"${action.query}"`;
        return `Playing ${label} on Spotify...`;
      }
      if (action.type === "open_url") {
        return "Opening website...";
      }
      return "";
    })
    .filter(Boolean)
    .join(" ");
}

export async function executeDesktopActions(actions = []) {
  if (!Array.isArray(actions) || actions.length === 0) {
    return [];
  }

  if (!isTauriRuntime()) {
    return actions.map((action) => ({
      ok: false,
      action,
      message: "Open FlexiAura as the desktop app (Tauri) to run desktop actions.",
    }));
  }

  const results = [];

  for (const action of actions) {
    try {
      if (action.type === "create_file") {
        const created = await createFile({
          fileName: action.fileName,
          location: action.location,
          content: action.content,
          overwrite: Boolean(action.overwrite),
        });
        results.push({
          ok: true,
          action,
          message: created.message || "File created successfully.",
        });
        continue;
      }

      if (action.type === "read_file") {
        const result = await readDesktopFile({
          fileName: action.fileName,
          location: action.location || null,
        });
        const text = (result?.content || "").trim();
        const message = !text
          ? "This file is empty."
          : result?.truncated
            ? `${text}\n\n(Content truncated because the file is long.)`
            : text;
        results.push({
          ok: true,
          action,
          message,
        });
        continue;
      }

      if (action.type === "open_file") {
        const message = await openDesktopFile({
          fileName: action.fileName,
          location: action.location || null,
        });
        results.push({
          ok: true,
          action,
          message: typeof message === "string" ? message : "File opened successfully.",
        });
        continue;
      }

      if (action.type === "open_application") {
        const message = await launchApplication(action.appName);
        results.push({
          ok: true,
          action,
          message: typeof message === "string" ? message : "Opened successfully.",
        });
        continue;
      }

      if (action.type === "play_spotify") {
        const label = action.trackName
          ? `${action.trackName}${action.artist ? ` by ${action.artist}` : ""}`
          : action.query;
        const result = await playSpotify({
          query: label,
          uri: action.trackUri || null,
        });
        results.push({
          ok: true,
          action,
          message: result?.message || `Opened Spotify for "${label}".`,
        });
        continue;
      }

      if (action.type === "open_url") {
        const message = await openUrl(action.url);
        results.push({
          ok: true,
          action,
          message: typeof message === "string" ? message : "Opened successfully.",
        });
      }
    } catch (error) {
      results.push({
        ok: false,
        action,
        message: getErrorMessage(error),
      });
    }
  }

  return results;
}

export function formatActionReply(aiAnswer, actionResults = [], rawActions = []) {
  if (!actionResults.length) {
    return aiAnswer;
  }

  const resultLines = actionResults.map((result) => result.message).filter(Boolean);
  const uniqueLines = [...new Set(resultLines)];
  const trimmedAnswer = (aiAnswer || "").trim();
  const pendingSummary = buildPendingSummary(rawActions).trim();

  if (!trimmedAnswer || trimmedAnswer === pendingSummary) {
    return uniqueLines.join("\n");
  }

  return `${uniqueLines.join("\n")}\n\n${trimmedAnswer}`;
}
