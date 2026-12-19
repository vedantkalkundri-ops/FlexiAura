import { generateTranscription } from "../ai-engine/aiService.js";
import { createHttpError } from "../../utils/errors.js";

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/wav",
  "audio/x-wav",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/x-m4a",
  "audio/aac",
]);

const MAX_AUDIO_BASE64_LENGTH = 14 * 1024 * 1024;

export function isCloudSpeechConfigured() {
  return Boolean(
    (process.env.SPEECH_PROVIDER || "").trim() &&
      (process.env.SPEECH_API_KEY || "").trim(),
  );
}

export function getSpeechProvider() {
  if (isCloudSpeechConfigured()) {
    return (process.env.SPEECH_PROVIDER || "").trim();
  }

  return "web-speech-api";
}

function normalizeAudioMimeType(rawMimeType) {
  if (typeof rawMimeType !== "string") return "";
  return rawMimeType.split(";")[0].trim().toLowerCase();
}

export async function transcribeAudio({ audioBase64, mimeType, mode = "command" } = {}) {
  if (typeof audioBase64 !== "string" || !audioBase64.trim()) {
    throw createHttpError(400, "INVALID_AUDIO", "audio data is required.");
  }

  const cleanedAudio = audioBase64.trim();
  if (cleanedAudio.length > MAX_AUDIO_BASE64_LENGTH) {
    throw createHttpError(413, "AUDIO_TOO_LARGE", "Audio clip is too large.");
  }

  const baseMimeType = normalizeAudioMimeType(mimeType);
  if (!ALLOWED_AUDIO_MIME_TYPES.has(baseMimeType)) {
    throw createHttpError(
      400,
      "UNSUPPORTED_AUDIO_TYPE",
      `Unsupported audio format '${mimeType || "unknown"}'.`,
    );
  }

  const prompt =
    mode === "wake"
      ? "Transcribe the short spoken English audio clip exactly as spoken. Ignore background noise. If there is no clear human speech, reply with exactly [NO_SPEECH]. Do not add quotes or explanations."
      : "Transcribe the spoken audio accurately into plain text. Return only the spoken words with no commentary or quotes. If there is no clear speech, reply with exactly [NO_SPEECH].";

  return generateTranscription({
    audioBase64: cleanedAudio,
    mimeType: baseMimeType,
    prompt,
  });
}
