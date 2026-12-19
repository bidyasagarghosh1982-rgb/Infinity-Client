import fs from 'node:fs';
import path from 'node:path';
import { dataDir, getState, instanceDir } from '../store';
import { gpuInfo, gpuName } from './system';
import { rendererFor } from './visualPresets';

/**
 * FSR compatibility checker and saved settings.
 *
 * The launcher cannot upscale a frame it never sees. This module does the part that is real:
 * it reads the target instance, the renderer and the GPU, and it says clearly what is missing.
 * The mode, sharpness and enable switch are stored for a future renderer integration. They do
 * not change the game today.
 */

export type FsrMode = 'quality' | 'balanced' | 'performance' | 'ultra';

export interface FsrModeInfo {
  id: FsrMode;
  name: string;
  /** Render scale per side. 0.667 means each side renders at two thirds. */
  scale: number;
  /** Upscale factor, as published for FSR. */
  factor: number;
  note: string;
}

export const FSR_MODES: FsrModeInfo[] = [
  {
    id: 'quality',
    name: 'Quality',
    scale: 2 / 3,
    factor: 1.5,
    note: 'Each side renders at 67%. The sharpest of the four modes.'
  },
  {
    id: 'balanced',
    name: 'Balanced',
    scale: 1 / 1.7,
    factor: 1.7,
    note: 'Each side renders at 59%. A middle choice.'
  },
  {
    id: 'performance',
    name: 'Performance',
    scale: 0.5,
    factor: 2,
    note: 'Each side renders at 50%. The largest saving of the classic modes.'
  },
  {
    id: 'ultra',
    name: 'Ultra Performance',
    scale: 1 / 3,
    factor: 3,
    note: 'Each side renders at 33%. FSR 2 and newer only; the image is much softer.'
  }
];

const MODE_IDS = new Set(FSR_MODES.map((mode) => mode.id));

export interface FsrSettings {
  enabled: boolean;
  mode: FsrMode;
  /** RCAS sharpness, 0 to 1. */
  sharpness: number;
}

export type CheckState = 'ok' | 'warn' | 'fail';

export interface FsrCheck {
  id: string;
  label: string;
  state: CheckState;
  detail: string;
}

export interface FsrInstance {
  id: string;
  name: string;
  mcVersion: string;
  loader: string;
  renderer: string;
  shaderSupport: boolean;
  shaderPacks: string[];
  modCount: number;
  settings: FsrSettings;
  checks: FsrCheck[];
}

export interface FsrMachine {
  platform: string;
  gpu: string;
  accelerated: boolean;
  weak: boolean;
  note: string;
}

export interface FsrStore {
  /** Always false in this build: there is no upscale stage to switch on. */
  available: false;
  reason: string;
  modes: FsrModeInfo[];
  instances: FsrInstance[];
  machine: FsrMachine;
}

interface FsrFile {
  profiles: Record<string, FsrSettings>;
}

const FILE = 'fsr.json';

const DEFAULT_SETTINGS: FsrSettings = { enabled: false, mode: 'quality', sharpness: 0.2 };

function filePath(): string {
  return path.join(dataDir(), FILE);
}

function readFile(): FsrFile {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath(), 'utf8')) as Partial<FsrFile>;
    return { profiles: sanitizeProfiles(raw.profiles) };
  } catch {
    return { profiles: {} };
  }
}

function writeFile(value: FsrFile): void {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(filePath(), JSON.stringify(value, null, 2));
}

function sanitizeSettings(input: unknown): FsrSettings | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const mode = String(raw.mode || '');
  const sharpness = Number(raw.sharpness);
  return {
    enabled: !!raw.enabled,
    mode: (MODE_IDS.has(mode as FsrMode) ? mode : 'quality') as FsrMode,
    sharpness: Number.isFinite(sharpness) ? Math.min(1, Math.max(0, sharpness)) : DEFAULT_SETTINGS.sharpness
  };
}

function sanitizeProfiles(input: unknown): Record<string, FsrSettings> {
  const out: Record<string, FsrSettings> = {};
  if (!input || typeof input !== 'object') return out;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!/^[\w-]{1,64}$/.test(key)) continue;
    const settings = sanitizeSettings(value);
    if (settings) out[key] = settings;
  }
  return out;
}

// ---------------- checks ----------------

/** 1.21.4 -> { major: 1, minor: 21 }. Returns null for an unknown version string. */
function parseVersion(version: string): { major: number; minor: number } | null {
  const match = /^(\d+)\.(\d+)/.exec(String(version || '').trim());
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]) };
}

/**
 * Old versions count 1.20, 1.21, 1.21.4; the new line counts 26.1, 26.3. A higher first number is
 * always newer, so 26.3 passes a "1.20 or newer" test.
 */
function atLeastVersion(version: { major: number; minor: number }, major: number, minor: number): boolean {
  if (version.major !== major) return version.major > major;
  return version.minor >= minor;
}

function listMods(dir: string): string[] {
  try {
    return fs.readdirSync(path.join(dir, 'mods')).filter((name) => /\.jar$/i.test(name));
  } catch {
    return [];
  }
}

function listPacks(dir: string, folder: string): string[] {
  try {
    return fs
      .readdirSync(path.join(dir, folder), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() || /\.zip$/i.test(entry.name))
      .map((entry) => entry.name.replace(/\.zip$/i, ''));
  } catch {
    return [];
  }
}

function buildChecks(input: {
  modCount: number;
  renderer: string;
  shaderSupport: boolean;
  shaderPacks: string[];
  version: { major: number; minor: number } | null;
  mcVersion: string;
  machine: FsrMachine;
}): FsrCheck[] {
  const checks: FsrCheck[] = [];

  checks.push({
    id: 'frame-access',
    label: 'Game frame access',
    state: 'fail',
    detail: 'The launcher never sees the game frame. An upscaler needs that frame, so this is the missing part.'
  });

  if (input.modCount === 0) {
    checks.push({
      id: 'renderer',
      label: 'Renderer mod',
      state: 'fail',
      detail: 'No mods found in this instance. A upscale pass would sit inside a renderer such as Sodium or Iris.'
    });
  } else if (input.shaderSupport) {
    checks.push({
      id: 'renderer',
      label: 'Renderer mod',
      state: 'ok',
      detail: `${input.renderer} found. A pass inside this renderer is the usual route on Java.`
    });
  } else {
    checks.push({
      id: 'renderer',
      label: 'Renderer mod',
      state: 'warn',
      detail: `${input.renderer} found, but no shader-capable renderer. Iris or Oculus gives the pass a place to run.`
    });
  }

  if (!input.version) {
    checks.push({
      id: 'version',
      label: 'Game version',
      state: 'warn',
      detail: `The version of this instance could not be read ("${input.mcVersion || 'unknown'}").`
    });
  } else if (atLeastVersion(input.version, 1, 20)) {
    checks.push({
      id: 'version',
      label: 'Game version',
      state: 'ok',
      detail: `${input.mcVersion} is 1.20 or newer, so it sits in the range the planned pass would target.`
    });
  } else {
    checks.push({
      id: 'version',
      label: 'Game version',
      state: 'warn',
      detail: `${input.mcVersion} is older than 1.20, the oldest version the planned pass would target.`
    });
  }

  checks.push({
    id: 'shader-packs',
    label: 'Shader packs',
    state: input.shaderPacks.length ? 'warn' : 'ok',
    detail: input.shaderPacks.length
      ? `${input.shaderPacks.length} shader pack(s) installed. A pack draws the scene first, so the pass would upscale the pack output, not its inner buffers.`
      : 'No shader pack installed. Nothing else would run before the upscale stage.'
  });

  const gpuName =
    input.machine.gpu && input.machine.gpu !== 'Unknown GPU'
      ? `${input.machine.gpu}. `
      : 'The launcher did not report a graphics card name. ';
  checks.push({
    id: 'gpu',
    label: 'Graphics card',
    state: input.machine.weak ? 'warn' : 'ok',
    detail: input.machine.weak
      ? `${gpuName}This PC reports no hardware acceleration for the launcher, so the planned OpenGL 2.1 pass is unlikely to run here.`
      : `${gpuName}The planned pass needs OpenGL 2.1 or newer; the driver decides the version at run time.`
  });

  return checks;
}

async function machineInfo(): Promise<FsrMachine> {
  const gpu = gpuInfo();
  const name = await gpuName();
  const platform =
    process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux';
  return {
    platform,
    gpu: name || gpu.description,
    accelerated: gpu.hasAcceleration,
    weak: gpu.weakForFsr,
    note: gpu.hasWebgl1
      ? 'The launcher can use WebGL 1 here, the same class as OpenGL 2.1. That is a hint about the driver, not a test of the game.'
      : 'This PC reports no WebGL 1 for the launcher, so OpenGL 2.1 is unlikely to be there either. A game renderer may still work, but this is a warning sign.'
  };
}

// ---------------- store ----------------

function instances(machine: FsrMachine, profiles: Record<string, FsrSettings>): FsrInstance[] {
  try {
    return getState().instances.map((instance) => {
      const dir = instanceDir(instance);
      const mods = listMods(dir);
      const renderer = rendererFor(mods);
      const shaderPacks = listPacks(dir, 'shaderpacks');
      const settings = profiles[instance.id] || { ...DEFAULT_SETTINGS };
      return {
        id: instance.id,
        name: instance.name,
        mcVersion: instance.mcVersion,
        loader: String(instance.loader || 'vanilla'),
        renderer: renderer.name,
        shaderSupport: renderer.shaderSupport,
        shaderPacks,
        modCount: mods.length,
        settings,
        checks: buildChecks({
          modCount: mods.length,
          renderer: renderer.name,
          shaderSupport: renderer.shaderSupport,
          shaderPacks,
          version: parseVersion(instance.mcVersion),
          mcVersion: instance.mcVersion,
          machine
        })
      };
    });
  } catch {
    return [];
  }
}

export async function fsrStore(): Promise<FsrStore> {
  const machine = await machineInfo();
  const data = readFile();
  return {
    available: false,
    reason:
      'This build has no upscale stage. The settings below are saved for a future renderer integration and do not change the game now.',
    modes: FSR_MODES,
    instances: instances(machine, data.profiles),
    machine
  };
}

/** Stores the FSR settings for one instance. Nothing is written into the instance folder. */
export async function setFsrSettings(instanceId: string, input: unknown): Promise<FsrStore> {
  const settings = sanitizeSettings(input);
  if (!settings) throw new Error('Those settings are not valid');
  if (!/^[\w-]{1,64}$/.test(String(instanceId || ''))) throw new Error('Pick an instance first');
  const data = readFile();
  data.profiles = { ...data.profiles, [instanceId]: settings };
  writeFile(data);
  return fsrStore();
}
