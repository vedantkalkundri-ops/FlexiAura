import test from "node:test";
import assert from "node:assert/strict";
import {
  DESKTOP_ACTION_TOOL_DECLARATIONS,
  enrichDesktopActions,
  normalizeDesktopActions,
  resolveSpotifyTrack,
  summarizeRequestedActions,
} from "../src/modules/ai-engine/desktopActions.js";

test("tool declarations expose all supported desktop actions", () => {
  const names = DESKTOP_ACTION_TOOL_DECLARATIONS.map((tool) => tool.name);
  assert.deepEqual(names, [
    "create_file",
    "read_file",
    "open_file",
    "open_application",
    "play_spotify",
    "open_url",
  ]);
});

test("normalizeDesktopActions validates and sanitizes Gemini function calls", () => {
  const actions = normalizeDesktopActions([
    {
      name: "create_file",
      args: { fileName: " vedant.txt ", location: "", content: "hello world" },
    },
    {
      name: "read_file",
      args: { fileName: " TLS_Report " },
    },
    {
      name: "open_file",
      args: { fileName: " vedant.txt ", location: "desktop" },
    },
    {
      name: "open_application",
      args: { appName: " Spotify " },
    },
    {
      name: "play_spotify",
      args: { query: "laavan" },
    },
    {
      name: "open_url",
      args: { url: "javascript:alert(1)" },
    },
    {
      name: "open_url",
      args: { url: "https://example.com" },
    },
    {
      name: "unknown_tool",
      args: { foo: "bar" },
    },
  ]);

  assert.deepEqual(actions, [
    {
      type: "create_file",
      fileName: "vedant.txt",
      location: "desktop",
      content: "hello world",
      overwrite: false,
    },
    {
      type: "read_file",
      fileName: "TLS_Report",
      location: "",
    },
    {
      type: "open_file",
      fileName: "vedant.txt",
      location: "desktop",
    },
    {
      type: "open_application",
      appName: "Spotify",
    },
    {
      type: "play_spotify",
      query: "laavan",
    },
  ]);

  const urlActions = normalizeDesktopActions([
    { name: "open_url", args: { url: "javascript:alert(1)" } },
    { name: "open_url", args: { url: "https://example.com" } },
  ]);
  assert.deepEqual(urlActions, [
    { type: "open_url", url: "https://example.com" },
  ]);
});

test("resolveSpotifyTrack returns null when Spotify credentials are missing", async () => {
  const origId = process.env.SPOTIFY_CLIENT_ID;
  const origSecret = process.env.SPOTIFY_CLIENT_SECRET;
  delete process.env.SPOTIFY_CLIENT_ID;
  delete process.env.SPOTIFY_CLIENT_SECRET;

  try {
    const result = await resolveSpotifyTrack("laavan");
    assert.equal(result, null);
  } finally {
    if (origId !== undefined) process.env.SPOTIFY_CLIENT_ID = origId;
    if (origSecret !== undefined) process.env.SPOTIFY_CLIENT_SECRET = origSecret;
  }
});

test("enrichDesktopActions resolves exact Spotify track URI when configured", async () => {
  const origId = process.env.SPOTIFY_CLIENT_ID;
  const origSecret = process.env.SPOTIFY_CLIENT_SECRET;
  process.env.SPOTIFY_CLIENT_ID = "test-id";
  process.env.SPOTIFY_CLIENT_SECRET = "test-secret";

  const fakeFetch = async (url) => {
    if (String(url).includes("accounts.spotify.com/api/token")) {
      return {
        ok: true,
        json: async () => ({ access_token: "fake-token", expires_in: 3600 }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        tracks: {
          items: [
            {
              id: "2WjO8esLemTbsqMEak07B9",
              name: "Laavan",
              artists: [{ name: "Test Artist" }],
            },
          ],
        },
      }),
    };
  };

  try {
    const actions = await enrichDesktopActions(
      [{ type: "play_spotify", query: "laavan" }],
      fakeFetch,
    );
    assert.deepEqual(actions, [
      {
        type: "play_spotify",
        query: "laavan",
        trackUri: "spotify:track:2WjO8esLemTbsqMEak07B9",
        trackName: "Laavan",
        artist: "Test Artist",
      },
    ]);
    assert.equal(
      summarizeRequestedActions(actions),
      'Playing "Laavan" by Test Artist on Spotify...',
    );
  } finally {
    if (origId === undefined) delete process.env.SPOTIFY_CLIENT_ID;
    else process.env.SPOTIFY_CLIENT_ID = origId;
    if (origSecret === undefined) delete process.env.SPOTIFY_CLIENT_SECRET;
    else process.env.SPOTIFY_CLIENT_SECRET = origSecret;
  }
});
