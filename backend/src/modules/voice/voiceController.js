import { getVoiceStatus } from "./voiceService.js";
import { transcribeAudio } from "./speechProcessor.js";

export function getStatus(req, res) {
  return res.json(getVoiceStatus());
}

export async function transcribe(req, res, next) {
  try {
    const body = req.body || {};
    const result = await transcribeAudio({
      audioBase64: body.audio,
      mimeType: body.mimeType,
      mode: body.mode === "wake" ? "wake" : "command",
    });

    return res.json({
      success: true,
      transcript: result.text,
      model: result.model,
    });
  } catch (error) {
    return next(error);
  }
}
