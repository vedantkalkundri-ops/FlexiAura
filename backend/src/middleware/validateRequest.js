import { randomUUID } from "node:crypto";
import { getAppConfig } from "../config/app.js";
import { createHttpError } from "../utils/errors.js";

const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

function validateSessionId(value, { required }) {
  if (value === undefined || value === null || value === "") {
    if (required) {
      throw createHttpError(
        400,
        "INVALID_SESSION_ID",
        "A valid sessionId is required.",
      );
    }

    return randomUUID();
  }

  if (typeof value !== "string" || !SESSION_ID_PATTERN.test(value)) {
    throw createHttpError(
      400,
      "INVALID_SESSION_ID",
      "sessionId must be 1-100 characters using letters, numbers, hyphens or underscores.",
    );
  }

  return value;
}

function validateMessage(value) {
  const { maxMessageLength } = getAppConfig();

  if (typeof value !== "string" || !value.trim()) {
    throw createHttpError(
      400,
      "INVALID_MESSAGE",
      "message is required and must be a non-empty string.",
    );
  }

  const message = value.trim();

  if (message.length > maxMessageLength) {
    throw createHttpError(
      400,
      "MESSAGE_TOO_LONG",
      `message must be ${maxMessageLength} characters or fewer.`,
    );
  }

  return message;
}

function validateContextObject(value, field) {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw createHttpError(400, "INVALID_DESKTOP_CONTEXT", `${field} must be an object.`);
  }
  return value;
}

function validateContextString(value, field, maxLength = 128) {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw createHttpError(400, "INVALID_DESKTOP_CONTEXT", `${field} must be a non-empty string of at most ${maxLength} characters.`);
  }
  return value.trim();
}

function validateContextNumber(value, field, { integer = false, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max || (integer && !Number.isInteger(value))) {
    throw createHttpError(400, "INVALID_DESKTOP_CONTEXT", `${field} must be a valid non-negative number.`);
  }
  return value;
}

function validateDesktopContext(value) {
  if (value === undefined || value === null) return null;
  const input = validateContextObject(value, "desktopContext");
  const result = {};

  if (input.systemInfo !== undefined) {
    const system = validateContextObject(input.systemInfo, "desktopContext.systemInfo");
    result.systemInfo = {
      operatingSystem: validateContextString(system.operatingSystem, "operatingSystem", 80),
      architecture: validateContextString(system.architecture, "architecture", 80),
      hostname: validateContextString(system.hostname, "hostname", 255),
    };
  }

  if (input.memoryInfo !== undefined) {
    const memory = validateContextObject(input.memoryInfo, "desktopContext.memoryInfo");
    result.memoryInfo = {
      totalMemory: validateContextNumber(memory.totalMemory, "totalMemory"),
      usedMemory: validateContextNumber(memory.usedMemory, "usedMemory"),
      availableMemory: validateContextNumber(memory.availableMemory, "availableMemory"),
      usagePercentage: validateContextNumber(memory.usagePercentage, "usagePercentage", { max: 100 }),
    };
  }

  if (input.cpuInfo !== undefined) {
    const cpu = validateContextObject(input.cpuInfo, "desktopContext.cpuInfo");
    result.cpuInfo = {
      cpuName: validateContextString(cpu.cpuName, "cpuName", 160),
      cpuUsage: validateContextNumber(cpu.cpuUsage, "cpuUsage", { max: 100 }),
      coreCount: validateContextNumber(cpu.coreCount, "coreCount", { integer: true, max: 4096 }),
      frequency: validateContextNumber(cpu.frequency, "frequency"),
    };
  }

  if (input.unavailable !== undefined) {
    const allowedUnavailable = new Set(["systemInfo", "memoryInfo", "cpuInfo"]);
    if (!Array.isArray(input.unavailable) || input.unavailable.length > 3 || input.unavailable.some((item) => !allowedUnavailable.has(item))) {
      throw createHttpError(400, "INVALID_DESKTOP_CONTEXT", "desktopContext.unavailable contains an unsupported tool name.");
    }
    result.unavailable = [...new Set(input.unavailable)];
  }

  return Object.keys(result).length > 0 ? result : null;
}

function validateScreenshot(value) {
  if (value === undefined || value === null) return null;
  const input = validateContextObject(value, "screenshot");
  const allowedMimeTypes = new Set(["image/png"]);
  const mimeType = validateContextString(input.mimeType, "screenshot.mimeType", 32);
  const data = input.data;
  const maxBase64Length = 14 * 1024 * 1024;

  if (!allowedMimeTypes.has(mimeType)) {
    throw createHttpError(400, "INVALID_SCREENSHOT", "Only PNG screenshots are supported.");
  }
  if (
    typeof data !== "string" ||
    data.length === 0 ||
    data.length > maxBase64Length ||
    data.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(data)
  ) {
    throw createHttpError(400, "INVALID_SCREENSHOT", "Screenshot data is invalid or too large.");
  }

  return { mimeType, data };
}

export function validateChatRequest(req, res, next) {
  try {
    const body = req.body || {};
    const sessionId = validateSessionId(body.sessionId, { required: false });
    const message = validateMessage(body.message);
    const desktopContext = validateDesktopContext(body.desktopContext);
    const screenshot = validateScreenshot(body.screenshot);

    req.validated = { sessionId, message, desktopContext, screenshot };
    return next();
  } catch (error) {
    return next(error);
  }
}

export function validateResetRequest(req, res, next) {
  try {
    const body = req.body || {};
    const sessionId = validateSessionId(body.sessionId, { required: true });

    req.validated = { sessionId };
    return next();
  } catch (error) {
    return next(error);
  }
}

export function validateSessionIdParam(req, res, next) {
  try {
    validateSessionId(req.params.sessionId, { required: true });
    return next();
  } catch (error) {
    return next(error);
  }
}
