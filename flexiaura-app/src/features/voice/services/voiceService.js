import { API_BASE_URL } from "../../ai-assistant/services/aiService.js";

export function isTauriWebView() {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

export function isMediaRecorderSupported() {
  return (
    typeof window !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== "undefined"
  );
}

export function pickSupportedAudioMimeType() {
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) {
    return "";
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

export async function blobToBase64(blob) {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function transcribeAudioBlob(blob, { mode = "command", signal } = {}) {
  if (!blob || blob.size === 0) {
    return "";
  }

  const audio = await blobToBase64(blob);
  const mimeType = blob.type || pickSupportedAudioMimeType() || "audio/webm";

  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/voice/transcribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ audio, mimeType, mode }),
      signal,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("Unable to reach the FlexiAura backend for voice transcription.");
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    throw new Error(
      data?.error?.message || `Voice transcription failed (${response.status}).`,
    );
  }

  return typeof data?.transcript === "string" ? data.transcript.trim() : "";
}

function writeAscii(view, offset, text) {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function encodePcmChunksToWav(chunks, inputSampleRate, targetSampleRate = 16000) {
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  if (totalLength === 0) return null;

  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  let samples = merged;
  let sampleRate = inputSampleRate;

  if (inputSampleRate > targetSampleRate) {
    const ratio = inputSampleRate / targetSampleRate;
    const outputLength = Math.floor(merged.length / ratio);
    samples = new Float32Array(outputLength);
    for (let i = 0; i < outputLength; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(merged.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      const count = Math.max(1, end - start);
      for (let j = start; j < end; j += 1) {
        sum += merged[j];
      }
      samples[i] = sum / count;
    }
    sampleRate = targetSampleRate;
  }

  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, "data");
  view.setUint32(40, samples.length * 2, true);

  let writeOffset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(writeOffset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    writeOffset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export function getSpeechRecognitionConstructor() {
  if (typeof window === "undefined") {
    return null;
  }

  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported() {
  return Boolean(getSpeechRecognitionConstructor());
}

export function isSpeechSynthesisSupported() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function getAvailableVoices() {
  if (!isSpeechSynthesisSupported()) {
    return [];
  }

  return window.speechSynthesis.getVoices();
}

export function createSpeechRecognition({
  lang = "en-US",
  continuous = false,
  interimResults = true,
} = {}) {
  const SpeechRecognition = getSpeechRecognitionConstructor();

  if (!SpeechRecognition) {
    return null;
  }

  const recognition = new SpeechRecognition();
  recognition.lang = lang;
  recognition.continuous = continuous;
  recognition.interimResults = interimResults;
  recognition.maxAlternatives = 1;

  return recognition;
}

export function speakText(
  text,
  {
    lang = "en-US",
    rate = 1,
    pitch = 1,
    volume = 1,
    voice = null,
    onStart,
    onEnd,
    onError,
  } = {},
) {
  if (!text || !text.trim()) {
    return null;
  }

  if (!isSpeechSynthesisSupported()) {
    onError?.(new Error("Speech synthesis is not supported in this environment."));
    return null;
  }

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = lang;
  utterance.rate = rate;
  utterance.pitch = pitch;
  utterance.volume = volume;

  const availableVoice =
    voice ||
    getAvailableVoices().find((candidate) =>
      candidate.lang.toLowerCase().startsWith(lang.toLowerCase().slice(0, 2)),
    );

  if (availableVoice) {
    utterance.voice = availableVoice;
  }

  utterance.onstart = () => onStart?.();
  utterance.onend = () => onEnd?.();
  utterance.onerror = (event) => onError?.(event.error || event);

  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);

  return utterance;
}

export function stopSpeaking() {
  if (isSpeechSynthesisSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function isSpeaking() {
  return isSpeechSynthesisSupported() && window.speechSynthesis.speaking;
}

// Coordinates exclusive microphone access between continuous wake-word listening
// and push-to-talk speech recognition in the same webview/tab.
const wakeWordController = {
  isListening: () => false,
  pause: (onStopped) => onStopped?.(),
  resume: () => {},
};

export function registerWakeWordController(controller) {
  wakeWordController.isListening = controller.isListening;
  wakeWordController.pause = controller.pause;
  wakeWordController.resume = controller.resume;

  return () => {
    if (wakeWordController.isListening === controller.isListening) {
      wakeWordController.isListening = () => false;
      wakeWordController.pause = (onStopped) => onStopped?.();
      wakeWordController.resume = () => {};
    }
  };
}

export function requestMicrophoneForSpeech(onReady) {
  if (!wakeWordController.isListening()) {
    onReady();
    return false;
  }

  let started = false;
  let timerId = null;
  const finish = () => {
    if (started) return;
    started = true;
    if (timerId !== null) window.clearTimeout(timerId);
    onReady();
  };

  timerId = window.setTimeout(finish, 400);
  wakeWordController.pause(finish);
  return true;
}

export function releaseMicrophoneAfterSpeech() {
  wakeWordController.resume();
}
