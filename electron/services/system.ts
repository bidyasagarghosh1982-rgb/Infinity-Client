import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface MemoryBudget {
  totalMb: number;
  freeMb: number;
  totalGb: number;
  freeGb: number;
  /** Largest heap the launcher will let you pick on this machine. */
  maxMb: number;
  /** Sensible default for a new instance. */
  recommendedMb: number;
  reserveMb: number;
}

const round512 = (mb: number) => Math.floor(mb / 512) * 512;

/**
 * Works out how much RAM the machine actually has and how much is safe to hand to the JVM.
 * The heap must leave room for Windows, the launcher and the game's non-heap memory, so we
 * reserve more on small machines and never offer more than the installed memory.
 */
export function memoryBudget(): MemoryBudget {
  const totalMb = Math.round(os.totalmem() / 1048576);
  const freeMb = Math.round(os.freemem() / 1048576);
  const totalGb = Math.round((totalMb / 1024) * 10) / 10;
  const freeGb = Math.round((freeMb / 1024) * 10) / 10;

  const totalGbRaw = totalMb / 1024;
  const reserveMb =
    totalGbRaw >= 32 ? 8192 : totalGbRaw >= 24 ? 6144 : totalGbRaw >= 16 ? 4096 : totalGbRaw >= 8 ? 2048 : 1024;

  const maxMb = Math.max(1024, Math.min(16384, round512(totalMb - reserveMb)));
  const recommendedMb = Math.max(1024, Math.min(4096, round512(totalMb * 0.5)));

  return { totalMb, freeMb, totalGb, freeGb, maxMb, recommendedMb, reserveMb };
}

/** Keeps a requested heap size inside this machine's budget. */
export function clampMemory(requestedMb: number | undefined, fallbackMb = 2048): number {
  const budget = memoryBudget();
  const wanted = Number.isFinite(requestedMb) && (requestedMb as number) > 0 ? (requestedMb as number) : fallbackMb;
  const rounded = Math.round(wanted / 512) * 512;
  return Math.max(1024, Math.min(budget.maxMb, rounded || fallbackMb));
}

export interface BedrockStatus {
  installed: boolean;
  /** Where the packaged app lives, when found. */
  path: string | null;
  note: string;
}

const BEDROCK_PACKAGES = [
  'Microsoft.MinecraftUWP_8wekyb3d8bbwe',
  'Microsoft.MinecraftWindowsBeta_8wekyb3d8bbwe',
  'Microsoft.MinecraftEducationEdition_8wekyb3d8bbwe'
];

/** Bedrock ships as a Windows app package; we can detect and open it, not install it. */
export function bedrockStatus(): BedrockStatus {
  const local = process.env.LOCALAPPDATA || '';
  for (const pkg of BEDROCK_PACKAGES) {
    if (!local) break;
    const candidate = path.join(local, 'Packages', pkg);
    if (fs.existsSync(candidate)) {
      return { installed: true, path: candidate, note: 'Installed from the Microsoft Store' };
    }
  }
  return { installed: false, path: null, note: 'Not installed on this PC' };
}

/** LAN address other players on the same network can use to reach hosted servers. */
export function lanIp(): string {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return '127.0.0.1';
}

/** GPU capability information for FSR and other GPU-dependent features. */
export interface GpuInfo {
  /** Whether GPU acceleration is available (vs software rendering). */
  hasAcceleration: boolean;
  /** Whether WebGL 2 is available (OpenGL ES 3.0+ ≈ OpenGL 3.3+ desktop). */
  hasWebgl2: boolean;
  /** Whether WebGL 1 is available (OpenGL ES 2.0 ≈ OpenGL 2.1 desktop), the FSR entry level. */
  hasWebgl1: boolean;
  /** Whether the GPU is likely too weak for FSR's OpenGL 2.1 requirement. */
  weakForFsr: boolean;
  /** Human-readable GPU description. */
  description: string;
  /** True for an old Intel GPU that must use OpenGL instead of Vulkan. */
  isLegacy: boolean;
}

/** Friendly GPU name, once the async Electron lookup has finished. */
let gpuNameCache: string | null = null;

/**
 * The card name from Electron's GPU info.
 *
 * `getGPUInfo` returns a Promise, so the old synchronous read always saw a Promise and never a
 * name. The answer is cached; Electron can take a second to answer, and the value does not change.
 */
export async function gpuName(): Promise<string | null> {
  if (gpuNameCache) return gpuNameCache;
  try {
    const info: any = await app.getGPUInfo('complete');
    const rawRenderer = String(
      info?.auxAttributes?.glRenderer || info?.auxAttributes?.glVendor || ''
    ).trim();
    // Some builds report "ANGLE (Microsoft, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0)".
    // Keep the real card name and drop the ANGLE and D3D11 wrapper.
    const angled = /^\s*ANGLE\s*\((.*)\)\s*$/i.exec(rawRenderer);
    const renderer = angled ? angled[1].split(/\s+/).slice(0, -1).join(' ') : rawRenderer;
    const device = info?.gpuDevice?.[0] || {};
    let name = renderer;
    if (!name && device.vendorId !== undefined && device.deviceId !== undefined) {
      const hex = (value: number) => `0x${Number(value).toString(16).padStart(4, '0')}`;
      name = `GPU ${hex(device.vendorId)}:${hex(device.deviceId)}`;
      if (device.driverVendor) name += ` (${device.driverVendor})`;
    }
    gpuNameCache = name || null;
  } catch {
    // GPU info can be restricted; the caller then says the name was not reported.
    gpuNameCache = null;
  }
  return gpuNameCache;
}

/** Returns GPU capability information. Called once at startup; cached for the session. */
export function gpuInfo(): GpuInfo {
  const status = app.getGPUFeatureStatus();
  const webglOk = status.webgl && status.webgl !== 'unavailable' && status.webgl !== 'software only';
  const webgl2Ok = status.webgl2 && status.webgl2 !== 'unavailable' && status.webgl2 !== 'software only';
  // Check if any core GPU feature is hardware-accelerated (not software-only or unavailable).
  const features = ['gpu_compositing', 'rasterization', 'video_decode', 'webgl'] as const;
  const hasAcceleration = features.some((f) => status[f] && status[f] !== 'unavailable' && status[f] !== 'software only');
  // FSR Reloaded runs on OpenGL 2.1, so WebGL 1 is the entry level, not WebGL 2.
  const weakForFsr = !webglOk || !hasAcceleration;
  const description = gpuNameCache || 'Unknown GPU';
  return {
    hasAcceleration: !!hasAcceleration,
    hasWebgl2: !!webgl2Ok,
    hasWebgl1: !!webglOk,
    weakForFsr: !!weakForFsr,
    description,
    isLegacy: isLegacyGpuForHorizon(gpuNameCache)
  };
}

export interface SystemInfo {
  platform: NodeJS.Platform;
  arch: string;
  release: string;
  cpuModel: string;
  cpuCores: number;
  memory: MemoryBudget;
  bedrock: BedrockStatus;
  lanIp: string;
  gpu: GpuInfo;
}

/**
 * Vulkan needs a real GPU driver. A software-only device (or no GPU at all) has no driver the
 * game can use. A normal webgl2 device is treated as having Vulkan; the game's own check is the
 * final test.
 */
export function hasVulkanForGame(info: GpuInfo | null): boolean {
  if (!info) return false;
  if (!info.hasAcceleration) return false;
  return info.hasWebgl2;
}

/** Same check, but reads the GPU features Electron reports. Used before a Horizon launch. */
export function gpuHasVulkan(info: GpuInfo | null): boolean {
  return hasVulkanForGame(info);
}

/**
 * Reads the GPU features from Electron at call time. Use this before a Horizon launch: the
 * renderer can change its GPU setup after startup, and the launcher needs the current state.
 */
export function readGpuHasVulkan(): boolean {
  // Ask Electron each time: the renderer can switch between hardware and software drawing
  // after startup, so the answer must be current.
  return gameGpuFlags(app.getGPUFeatureStatus() as unknown as Record<string, unknown>);
}

// The same test used when the launcher starts a Horizon game. Kept in one place.
export const gameGpuFlags = (status: Record<string, unknown>): boolean => {
  const webgl2Ok =
    Boolean(status.webgl2) &&
    status.webgl2 !== 'unavailable' &&
    status.webgl2 !== 'software only';
  const accelerate = ['gpu_compositing', 'rasterization', 'video_decode', 'webgl'].some(
    (feature) =>
      status[feature] &&
      status[feature] !== 'unavailable' &&
      status[feature] !== 'software only'
  );
  // Electron only reports Vulkan as enabled when the driver can really use it. When the key is
  // missing or off (old Intel GPUs, software drawing), OpenGL is the safe choice.
  const vulkanOk = status.vulkan === 'enabled';
  return webgl2Ok && accelerate && vulkanOk;
};

/** True for old Intel GPUs (HD 2xxx/3xxx/4xxx, GMA) that must use OpenGL in Horizon, not Vulkan. */
export function isLegacyGpuForHorizon(name: string | null): boolean {
  const n = String(name || '').toLowerCase();
  if (/intel.*(hd graphics|uhd graphics)\s*(2\d{3}|3\d{3}|4000)\b/.test(n)) return true;
  if (/intel.*gma\s*\d/.test(n)) return true;
  return false;
}

export function systemInfo(): SystemInfo {
  const cpus = os.cpus();
  return {
    platform: process.platform,
    arch: process.arch,
    release: os.release(),
    cpuModel: cpus[0]?.model?.trim() || 'Unknown CPU',
    cpuCores: cpus.length,
    memory: memoryBudget(),
    bedrock: bedrockStatus(),
    lanIp: lanIp(),
    gpu: gpuInfo()
  };
}

