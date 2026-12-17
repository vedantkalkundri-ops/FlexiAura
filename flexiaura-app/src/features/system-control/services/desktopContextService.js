import { getCpuInfo } from "./cpuService.js";
import { getMemoryInfo } from "./memoryService.js";
import { getSystemInfo } from "./systemService.js";

const overviewPattern =
  /\b(?:system|computer|pc|machine|device|hardware)\b.{0,40}\b(?:specs?|details?|information|info|configuration|setup|running|using)\b|\b(?:my|this)\s+(?:system|computer|pc|machine|device)?\s*specs?\b|\bwhat am i running\b|\bwhat(?:'s| is) this (?:computer|pc|machine)\b/i;

export function selectDesktopTools(message) {
  const text = message.toLowerCase();
  const overview = overviewPattern.test(text);
  const wantsSystemInfo =
    overview ||
    /\b(?:hostname|computer name|system name|device name|operating system|architecture|os version|what computer am i using|what machine am i using)\b|\b(?:my|this|the)\s+(?:system|computer|pc|machine|device)(?:'s)?\s+name\b/i.test(text);
  const wantsMemoryInfo = overview || /\b(?:ram|memory)\b/i.test(text);
  const wantsCpuInfo = overview || /\b(?:cpu|processor|cores?|threads?|clock speed|frequency|ghz)\b/i.test(text);

  if (!wantsSystemInfo && !wantsMemoryInfo && !wantsCpuInfo) {
    return null;
  }

  return { wantsSystemInfo, wantsMemoryInfo, wantsCpuInfo };
}

export async function collectDesktopContext(message) {
  const requested = selectDesktopTools(message);
  if (!requested) return null;

  const tasks = [
    requested.wantsSystemInfo ? getSystemInfo() : null,
    requested.wantsMemoryInfo ? getMemoryInfo() : null,
    requested.wantsCpuInfo ? getCpuInfo() : null,
  ];
  const [systemResult, memoryResult, cpuResult] = await Promise.allSettled(tasks);
  const context = {};
  const unavailable = [];

  if (requested.wantsSystemInfo) {
    if (systemResult.status === "fulfilled") context.systemInfo = systemResult.value;
    else unavailable.push("systemInfo");
  }
  if (requested.wantsMemoryInfo) {
    if (memoryResult.status === "fulfilled") context.memoryInfo = memoryResult.value;
    else unavailable.push("memoryInfo");
  }
  if (requested.wantsCpuInfo) {
    if (cpuResult.status === "fulfilled") context.cpuInfo = cpuResult.value;
    else unavailable.push("cpuInfo");
  }

  context.unavailable = unavailable;

  if (!context.systemInfo && !context.memoryInfo && !context.cpuInfo) {
    throw new Error(
      "I couldn't read your system information. Open FlexiAura as the Tauri desktop app and try again.",
    );
  }

  return context;
}

function formatBytes(bytes) {
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function formatDesktopContextReply(context) {
  const lines = [];

  if (context.systemInfo) {
    const info = context.systemInfo;
    if (info.hostname) lines.push(`System name: ${info.hostname}`);
    if (info.operatingSystem) lines.push(`Operating system: ${info.operatingSystem}`);
    if (info.architecture) lines.push(`Architecture: ${info.architecture}`);
  }

  if (context.memoryInfo) {
    const memory = context.memoryInfo;
    lines.push(`RAM: ${formatBytes(memory.usedMemory)} used of ${formatBytes(memory.totalMemory)} (${memory.usagePercentage.toFixed(1)}%); ${formatBytes(memory.availableMemory)} available.`);
  }

  if (context.cpuInfo) {
    const cpu = context.cpuInfo;
    lines.push(`CPU: ${cpu.cpuName}; ${cpu.cpuUsage.toFixed(1)}% current usage; ${cpu.coreCount} logical processors; ${(cpu.frequency / 1000).toFixed(2)} GHz.`);
  }

  for (const tool of context.unavailable || []) {
    const labels = { systemInfo: "system details", memoryInfo: "RAM details", cpuInfo: "CPU details" };
    lines.push(`${labels[tool] || tool}: unavailable.`);
  }

  return lines.join("\n");
}
