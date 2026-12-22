import { Type } from "@google/genai";
import { logger } from "../../utils/logger.js";

const MAX_ACTIONS_PER_TURN = 5;
const MAX_FILE_NAME_LENGTH = 255;
const MAX_LOCATION_LENGTH = 512;
const MAX_CONTENT_LENGTH = 200_000;
const MAX_APP_NAME_LENGTH = 120;
const MAX_QUERY_LENGTH = 200;
const MAX_URL_LENGTH = 2048;

export const DESKTOP_ACTION_TOOL_DECLARATIONS = [
  {
    name: "create_file",
    description:
      "Create a file on the user's computer (for example .txt, .docx, .doc, .rtf, .pdf, .md, .csv, .json, .html, .py, .js, etc.) at a specified folder, named location (Desktop, Documents, Downloads, Pictures, Music, Videos), drive (e.g. 'E:\\' or 'e drive'), or absolute path.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        fileName: {
          type: Type.STRING,
          description:
            "Exact file name including extension, e.g. 'vedant.txt', 'abc.txt', 'report.docx', or 'notes.pdf'.",
        },
        location: {
          type: Type.STRING,
          description:
            "Target directory such as 'desktop', 'documents', 'downloads', 'E:\\', 'E:\\folder', or 'desktop/notes'. Defaults to 'desktop' if omitted.",
        },
        content: {
          type: Type.STRING,
          description:
            "Optional file contents. Use the exact text requested by the user, or write requested content (essay, notes, code, etc.). Leave empty if the user only asked for an empty file.",
        },
        overwrite: {
          type: Type.BOOLEAN,
          description:
            "Set true only if the user explicitly asks to overwrite or replace an existing file.",
        },
      },
      required: ["fileName"],
    },
  },
  {
    name: "read_file",
    description:
      "Read and return the contents of a file on the user's computer (supports .txt, .docx, .doc, .rtf, .pdf, .md, .csv, .json, code files, etc.). Use this whenever the user asks to read, show, or check what is inside a file. The file name may omit the extension (for example 'TLS_Report' or 'vdd'). Leave location empty if the user did not specify one so Desktop, Documents, and Downloads are all searched.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        fileName: {
          type: Type.STRING,
          description:
            "File name with or without extension (e.g. 'vdd.txt', 'TLS_Report', 'notes.docx') or full absolute file path if provided.",
        },
        location: {
          type: Type.STRING,
          description:
            "Optional folder containing the file such as 'desktop', 'documents', 'downloads', 'E:\\', 'e drive', 'desktop/notes', or a full folder path. Leave empty if the user did not specify a location.",
        },
      },
      required: ["fileName"],
    },
  },
  {
    name: "open_file",
    description:
      "Open an existing file on the user's computer (such as vedant.txt, report.docx, notes.pdf, image.png, etc.) with its default application. Always use open_file instead of open_application when the user names a file (especially anything with a file extension like .txt, .docx, .pdf, .csv, .jpg, etc.).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        fileName: {
          type: Type.STRING,
          description:
            "Exact file name including extension (e.g. 'vedant.txt', 'report.docx') or full absolute file path if provided.",
        },
        location: {
          type: Type.STRING,
          description:
            "Folder containing the file such as 'desktop', 'documents', 'downloads', 'E:\\', 'e drive', 'desktop/notes', or a full folder path. Defaults to 'desktop' if omitted.",
        },
      },
      required: ["fileName"],
    },
  },
  {
    name: "open_application",
    description:
      "Open or launch an installed desktop application on the user's computer (for example Spotify, Chrome, Edge, VS Code, Notepad, Calculator, WhatsApp, Discord, Word, Excel, PowerPoint, VLC, File Explorer, Settings, etc.).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: {
          type: Type.STRING,
          description: "The application name to open, e.g. 'Spotify', 'Google Chrome', 'VS Code', or 'Notepad'.",
        },
      },
      required: ["appName"],
    },
  },
  {
    name: "play_spotify",
    description:
      "Play a song, artist, album, or playlist on the Spotify desktop app. Use this when the user asks to play on Spotify or asks to play music without specifying another platform such as YouTube.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "The song title, artist name, album, or playlist to play on Spotify, e.g. 'laavan' or 'kesariya arijit singh'.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "open_url",
    description:
      "Open an http:// or https:// website URL in the user's default web browser when explicitly requested (including YouTube search URLs like https://www.youtube.com/results?search_query=... when the user asks to open or play something on YouTube).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: {
          type: Type.STRING,
          description: "A valid http:// or https:// URL.",
        },
      },
      required: ["url"],
    },
  },
];

function cleanString(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function isValidHttpUrl(value) {
  if (typeof value !== "string") return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function normalizeDesktopActions(functionCalls = []) {
  if (!Array.isArray(functionCalls) || functionCalls.length === 0) {
    return [];
  }

  const actions = [];

  for (const call of functionCalls) {
    if (actions.length >= MAX_ACTIONS_PER_TURN) break;
    const name = call?.name;
    const args = call?.args && typeof call.args === "object" ? call.args : {};

    if (name === "create_file") {
      const fileName = cleanString(args.fileName, MAX_FILE_NAME_LENGTH);
      if (!fileName) continue;
      const location = cleanString(args.location, MAX_LOCATION_LENGTH) || "desktop";
      const content =
        typeof args.content === "string"
          ? args.content.slice(0, MAX_CONTENT_LENGTH)
          : "";
      actions.push({
        type: "create_file",
        fileName,
        location,
        content,
        overwrite: Boolean(args.overwrite),
      });
      continue;
    }

    if (name === "read_file") {
      const fileName = cleanString(args.fileName, MAX_FILE_NAME_LENGTH);
      if (!fileName) continue;
      const location = cleanString(args.location, MAX_LOCATION_LENGTH);
      actions.push({
        type: "read_file",
        fileName,
        location,
      });
      continue;
    }

    if (name === "open_file") {
      const fileName = cleanString(args.fileName, MAX_FILE_NAME_LENGTH);
      if (!fileName) continue;
      const location = cleanString(args.location, MAX_LOCATION_LENGTH);
      actions.push({
        type: "open_file",
        fileName,
        location,
      });
      continue;
    }

    if (name === "open_application") {
      const appName = cleanString(args.appName, MAX_APP_NAME_LENGTH);
      if (!appName) continue;
      actions.push({
        type: "open_application",
        appName,
      });
      continue;
    }

    if (name === "play_spotify") {
      const query = cleanString(args.query, MAX_QUERY_LENGTH);
      if (!query) continue;
      actions.push({
        type: "play_spotify",
        query,
      });
      continue;
    }

    if (name === "open_url") {
      const url = cleanString(args.url, MAX_URL_LENGTH);
      if (!url || !isValidHttpUrl(url)) continue;
      actions.push({
        type: "open_url",
        url,
      });
    }
  }

  return actions;
}

let cachedSpotifyToken = null;
let cachedSpotifyTokenExpiresAt = 0;

function getSpotifyCredentials() {
  const clientId = process.env.SPOTIFY_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim() || "";
  if (!clientId || !clientSecret) {
    return null;
  }
  return { clientId, clientSecret };
}

async function getSpotifyAccessToken(fetchImpl = fetch) {
  const credentials = getSpotifyCredentials();
  if (!credentials) return null;

  if (cachedSpotifyToken && Date.now() < cachedSpotifyTokenExpiresAt) {
    return cachedSpotifyToken;
  }

  const basic = Buffer.from(
    `${credentials.clientId}:${credentials.clientSecret}`,
  ).toString("base64");

  const response = await fetchImpl("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${basic}`,
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });

  if (!response.ok) {
    throw new Error(`Spotify token request failed with ${response.status}`);
  }

  const data = await response.json();
  if (!data?.access_token) {
    return null;
  }

  cachedSpotifyToken = data.access_token;
  const expiresInMs = Math.max(60, Number(data.expires_in) || 3600) * 1000;
  cachedSpotifyTokenExpiresAt = Date.now() + expiresInMs - 30_000;
  return cachedSpotifyToken;
}

export async function resolveSpotifyTrack(query, fetchImpl = fetch) {
  const cleanQuery = cleanString(query, MAX_QUERY_LENGTH);
  if (!cleanQuery || !getSpotifyCredentials()) {
    return null;
  }

  try {
    const token = await getSpotifyAccessToken(fetchImpl);
    if (!token) return null;

    const url = `https://api.spotify.com/v1/search?q=${encodeURIComponent(cleanQuery)}&type=track&limit=1`;
    const response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!response.ok) {
      throw new Error(`Spotify search failed with ${response.status}`);
    }

    const data = await response.json();
    const track = data?.tracks?.items?.[0];
    if (!track?.id) {
      return null;
    }

    return {
      trackUri: `spotify:track:${track.id}`,
      trackName: track.name || cleanQuery,
      artist: Array.isArray(track.artists)
        ? track.artists.map((a) => a.name).filter(Boolean).join(", ")
        : "",
    };
  } catch (error) {
    logger.warn(`Could not resolve Spotify track for "${cleanQuery}": ${error.message}`);
    return null;
  }
}

export async function enrichDesktopActions(actions = [], fetchImpl = fetch) {
  const enriched = [];

  for (const action of actions) {
    if (action.type === "play_spotify") {
      const resolved = await resolveSpotifyTrack(action.query, fetchImpl);
      if (resolved) {
        enriched.push({
          ...action,
          trackUri: resolved.trackUri,
          trackName: resolved.trackName,
          artist: resolved.artist,
        });
        continue;
      }
    }

    enriched.push(action);
  }

  return enriched;
}

export function summarizeRequestedActions(actions = []) {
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
