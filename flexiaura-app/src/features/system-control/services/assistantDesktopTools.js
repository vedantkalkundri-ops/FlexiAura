import { captureScreenForAssistant } from "../../screen-vision/services/screenVisionService.js";
import { searchUserFiles } from "./fileService.js";

const MAX_SCREENSHOT_BASE64_LENGTH = 14 * 1024 * 1024;

const screenRequestPattern =
  /\b(?:take|capture|get|analy[sz]e|describe|look at|check)\b.{0,55}\b(?:screenshot|screen|display)\b|\bwhat(?:['’]s| is|s)\b.{0,35}\b(?:on|happening on)\b.{0,18}\bscreen\b|\bwhat am i working on\b|\bcontext of (?:this|my screen)\b/i;

const fileRequestPattern =
  /\b(?:find|search(?:\s+for)?|locate|look\s+for|where\s+(?:is|can i find)|where['’]s|show\s+me)\b/i;

const scopePattern =
  /\b(?:in|inside|under|from)\s+(?:"([^"]+)"|'([^']+)'|((?:[A-Za-z]:[\\/]|\\\\)[^,;!?]+|(?:the\s+)?(?:my\s+)?(?:desktop|documents?|downloads?|pictures?|music|videos?|home|user profile)(?:\s+folder)?))[,.!?]*\s*$/i;

export function requestsScreenAnalysis(message) {
  return screenRequestPattern.test(message);
}

export function selectFileSearchRequest(message) {
  if (requestsScreenAnalysis(message)) return null;

  const action = fileRequestPattern.exec(message);
  if (!action) return null;

  const tail = message.slice(action.index + action[0].length).trim();
  const hasFileClue =
    /\b(?:file|folder|directory|document|filename|path)\b/i.test(tail) ||
    /\b[\w .()-]+\.[a-z0-9]{1,12}\b/i.test(tail);
  if (!hasFileClue) return null;

  const scopeMatch = scopePattern.exec(message);
  let scope = null;
  let queryText = tail;

  if (scopeMatch) {
    scope = (scopeMatch[1] || scopeMatch[2] || scopeMatch[3] || "")
      .trim()
      .replace(/^(?:the\s+)?/i, "")
      .replace(/\s+folder$/i, "");
    queryText = message
      .slice(action.index + action[0].length, scopeMatch.index)
      .trim();
  }

  queryText = queryText
    .replace(/^(?:for\s+)?/i, "")
    .replace(/^(?:the|a|an|my|any)\s+/i, "")
    .replace(/^(?:file|folder|directory|document|filename|path)\s+/i, "")
    .replace(/^(?:named|called)\s+/i, "")
    .replace(/\s+(?:file|folder|directory|document|filename|path)$/i, "")
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2")
    .trim();

  if (/^(?:any\s+)?(?:file|folder|directory|document|filename|path)$/i.test(queryText)) {
    queryText = "";
  }

  return { query: queryText, scope };
}

export async function captureScreenForAnalysis() {
  const capture = await captureScreenForAssistant();
  const data = capture.imageDataBase64;
  if (!data) throw new Error("The screenshot could not be prepared for analysis.");
  if (data.length > MAX_SCREENSHOT_BASE64_LENGTH) {
    throw new Error("The screenshot is too large to send for analysis. Try lowering your display resolution.");
  }

  return {
    mimeType: "image/png",
    data,
    width: capture.width,
    height: capture.height,
  };
}

export async function searchForUserFile({ query, scope }) {
  return searchUserFiles(query, scope);
}

export function formatFileSearchReply(query, results, scope) {
  const where = scope ? ` in ${scope}` : " in your common folders and approved locations";
  if (!results.length) {
    return `I couldn't find “${query}”${where}. If it is in another location, tell me the folder or drive to search.`;
  }

  const matches = results.map((file) =>
    `${file.isDirectory ? "Folder" : "File"}: ${file.name}\nLocation: ${file.path}`,
  );
  const more = results.length >= 15 ? "\n\nShowing the first 15 matches." : "";
  return `I found ${results.length === 1 ? "a match" : `${results.length} matches`} for “${query}”${where}:\n\n${matches.join("\n\n")}${more}`;
}
