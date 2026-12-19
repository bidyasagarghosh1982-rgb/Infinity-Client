import fs from 'node:fs';
import path from 'node:path';
import { dataDir, getState, instanceDir } from '../store';

/**
 * Visual Preset Manager.
 *
 * The launcher does not render shaders or textures. This module does two real things:
 * it reads which renderer and which packs an instance has, and it stores the preset the
 * player picked for that instance. A preset that names a pack which is not installed is
 * reported as missing instead of being applied silently.
 */

export type PackKind = 'shader' | 'resource';

export interface PackNeed {
  kind: PackKind;
  label: string;
  /**
   * Each variant is a token list. A pack matches when its file name contains every token
   * of one variant, in any order.
   */
  variants: string[][];
}

export interface VisualPreset {
  id: string;
  name: string;
  note: string;
  /** True when the preset expects a shader-capable renderer. */
  shader: boolean;
  needs: PackNeed[];
  /** True for a preset added by an import. */
  custom: boolean;
}

export interface VisualInstance {
  id: string;
  name: string;
  /** Renderer or shader loader seen in the mods folder. */
  renderer: string;
  shaderSupport: boolean;
  resourcePacks: string[];
  shaderPacks: string[];
  /** Preset assigned to this instance, or '' for none. */
  profile: string;
}

export interface VisualStore {
  presets: VisualPreset[];
  instances: VisualInstance[];
  /** Number of presets added by import. */
  customCount: number;
}

interface VisualFile {
  profiles: Record<string, string>;
  custom: VisualPreset[];
}

const FILE = 'visuals.json';

function need(kind: PackKind, label: string, ...variants: string[][]): PackNeed {
  return { kind, label, variants };
}

/** Fifteen launcher presets. Pack names are references, not bundles shipped with the launcher. */
export const VISUAL_PRESETS: VisualPreset[] = [
  {
    id: 'vanilla',
    name: 'Vanilla',
    note: 'No shader and no resource pack. The game exactly as it ships.',
    shader: false,
    needs: [],
    custom: false
  },
  {
    id: 'vanilla-plus',
    name: 'Vanilla+',
    note: 'Sharper textures with the default sky and light.',
    shader: false,
    needs: [need('resource', 'Faithful or Modernity', ['faithful'], ['modernity'])],
    custom: false
  },
  {
    id: 'crisp-64',
    name: 'Crisp 64×',
    note: 'Higher resolution textures for close screenshots.',
    shader: false,
    needs: [need('resource', 'Patrix or Stratum', ['patrix'], ['stratum'])],
    custom: false
  },
  {
    id: 'realistic',
    name: 'Realistic',
    note: 'Natural colour and soft shadows in daylight.',
    shader: true,
    needs: [need('shader', 'BSL or SEUS', ['bsl'], ['seus'])],
    custom: false
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    note: 'Warm light, depth of field friendly. Made for filming.',
    shader: true,
    needs: [need('shader', 'Complementary', ['complementary'])],
    custom: false
  },
  {
    id: 'fantasy',
    name: 'Fantasy',
    note: 'Bright colours and heavy foliage for a storybook look.',
    shader: true,
    needs: [
      need('shader', 'Rethinking Voxels or Bliss', ['rethinking', 'voxels'], ['bliss']),
      need('resource', 'Jicklus', ['jicklus'])
    ],
    custom: false
  },
  {
    id: 'cel',
    name: 'Cel-Shaded',
    note: 'Flat shading with dark edges, like a drawing.',
    shader: true,
    needs: [need('shader', 'Toon or cel shader', ['toon'], ['cel'])],
    custom: false
  },
  {
    id: 'retro',
    name: 'Retro Pixel',
    note: 'Small textures and a plain sky. The old look.',
    shader: false,
    needs: [need('resource', 'Bare Bones or Programmer Art', ['bare', 'bones'], ['programmer', 'art'])],
    custom: false
  },
  {
    id: 'noir',
    name: 'Noir',
    note: 'Low saturation and strong contrast.',
    shader: true,
    needs: [need('shader', 'KUDA or Solas', ['kuda'], ['solas'])],
    custom: false
  },
  {
    id: 'pastel',
    name: 'Pastel',
    note: 'Soft colours with low contrast.',
    shader: false,
    needs: [need('resource', 'Mizuno or Pastel', ['mizuno'], ['pastel'])],
    custom: false
  },
  {
    id: 'water',
    name: 'Water Focus',
    note: 'Clear water, waves and reflections for rivers and oceans.',
    shader: true,
    needs: [need('shader', "Sildur's Vibrant or BSL", ['sildur', 'vibrant'], ['bsl'])],
    custom: false
  },
  {
    id: 'night',
    name: 'Night Sky',
    note: 'Stars, aurora and a dark sky at night.',
    shader: true,
    needs: [need('resource', 'Better Sky or Astral', ['better', 'sky'], ['astral'])],
    custom: false
  },
  {
    id: 'photoreal',
    name: 'Photoreal',
    note: 'Path-traced light and high resolution textures.',
    shader: true,
    needs: [
      need('shader', 'SEUS PTGI or Iteration', ['seus', 'ptgi'], ['iteration']),
      need('resource', 'Patrix or Stratum', ['patrix'], ['stratum'])
    ],
    custom: false
  },
  {
    id: 'performance',
    name: 'Performance Lite',
    note: 'A very light shader. The cheapest way to keep shadows on.',
    shader: true,
    needs: [need('shader', "MakeUp Ultra Fast or Sildur's Fast", ['makeup', 'ultra', 'fast'], ['sildur', 'fast'])],
    custom: false
  },
  {
    id: 'lowend',
    name: 'Low-End',
    note: 'No shader and no pack. The smallest work per frame.',
    shader: false,
    needs: [],
    custom: false
  }
];

const PRESET_IDS = new Set(VISUAL_PRESETS.map((preset) => preset.id));

// ---------------- files ----------------

function filePath(): string {
  return path.join(dataDir(), FILE);
}

function readFile(): VisualFile {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath(), 'utf8')) as Partial<VisualFile>;
    return {
      profiles: sanitizeProfiles(raw.profiles),
      custom: sanitizePresets(raw.custom)
    };
  } catch {
    return { profiles: {}, custom: [] };
  }
}

function writeFile(value: VisualFile): void {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(filePath(), JSON.stringify(value, null, 2));
}

function sanitizeProfiles(input: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input || typeof input !== 'object') return out;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!/^[\w-]{1,64}$/.test(key)) continue;
    if (typeof value !== 'string') continue;
    if (!PRESET_IDS.has(value) && !value.startsWith('custom-')) continue;
    out[key] = value;
  }
  return out;
}

function sanitizeTokens(input: unknown): string[][] {
  if (!Array.isArray(input)) return [];
  const variants: string[][] = [];
  for (const variant of input.slice(0, 6)) {
    if (!Array.isArray(variant)) continue;
    const tokens = variant
      .filter((token) => typeof token === 'string')
      .map((token) => String(token).trim().toLowerCase().slice(0, 30))
      .filter(Boolean)
      .slice(0, 4);
    if (tokens.length) variants.push(tokens);
  }
  return variants;
}

function sanitizePresets(input: unknown): VisualPreset[] {
  if (!Array.isArray(input)) return [];
  const out: VisualPreset[] = [];
  const seen = new Set<string>();
  for (const entry of input.slice(0, 20)) {
    if (!entry || typeof entry !== 'object') continue;
    const raw = entry as Record<string, unknown>;
    const name = String(raw.name ?? '').trim().slice(0, 40);
    if (!name) continue;
    const slug =
      String(raw.id || name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40) || `preset-${out.length + 1}`;
    const id = `custom-${slug.replace(/^custom-/, '')}`;
    if (seen.has(id) || PRESET_IDS.has(id)) continue;
    seen.add(id);
    const needs: PackNeed[] = [];
    if (Array.isArray(raw.needs)) {
      for (const item of raw.needs.slice(0, 4)) {
        if (!item || typeof item !== 'object') continue;
        const needRaw = item as Record<string, unknown>;
        const kind: PackKind = needRaw.kind === 'shader' ? 'shader' : 'resource';
        const variants = sanitizeTokens(needRaw.variants);
        if (!variants.length) continue;
        needs.push({
          kind,
          label: String(needRaw.label ?? (kind === 'shader' ? 'Shader pack' : 'Resource pack')).slice(0, 60),
          variants
        });
      }
    }
    out.push({
      id,
      name,
      note: String(raw.note ?? 'Imported preset').slice(0, 140),
      shader: !!raw.shader || needs.some((entryNeed) => entryNeed.kind === 'shader'),
      needs,
      custom: true
    });
  }
  return out;
}

// ---------------- detection ----------------

function listPacks(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() || /\.zip$/i.test(entry.name))
      .map((entry) => entry.name.replace(/\.zip$/i, ''))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

export function rendererFor(mods: string[]): { name: string; shaderSupport: boolean } {
  const names = mods.map((mod) => mod.toLowerCase());
  if (names.some((name) => name.includes('iris'))) return { name: 'Iris', shaderSupport: true };
  if (names.some((name) => name.includes('oculus'))) return { name: 'Oculus', shaderSupport: true };
  if (names.some((name) => name.includes('optifine') || name.includes('optifabric')))
    return { name: 'OptiFine', shaderSupport: true };
  if (names.some((name) => name.includes('sodium') || name.includes('embeddium')))
    return { name: 'Sodium, no shader mod', shaderSupport: false };
  if (names.length) return { name: 'Other mods, no shader loader', shaderSupport: false };
  return { name: 'Vanilla', shaderSupport: false };
}

function instances(profiles: Record<string, string>): VisualInstance[] {
  try {
    return getState().instances.map((instance) => {
      const dir = instanceDir(instance);
      let mods: string[] = [];
      try {
        mods = fs.readdirSync(path.join(dir, 'mods')).filter((name) => /\.jar$/i.test(name));
      } catch {
        mods = [];
      }
      const renderer = rendererFor(mods);
      return {
        id: instance.id,
        name: instance.name,
        renderer: renderer.name,
        shaderSupport: renderer.shaderSupport,
        resourcePacks: listPacks(path.join(dir, 'resourcepacks')),
        shaderPacks: listPacks(path.join(dir, 'shaderpacks')),
        profile: profiles[instance.id] || ''
      };
    });
  } catch {
    return [];
  }
}

export function visualStore(): VisualStore {
  const data = readFile();
  return {
    presets: [...VISUAL_PRESETS, ...data.custom],
    instances: instances(data.profiles),
    customCount: data.custom.length
  };
}

/** Stores the preset for one instance. An empty id clears it. */
export function setVisualProfile(instanceId: string, presetId: string): VisualStore {
  const data = readFile();
  if (!/^[\w-]{1,64}$/.test(instanceId)) return visualStore();
  if (!presetId) {
    delete data.profiles[instanceId];
  } else {
    const known = [...VISUAL_PRESETS, ...data.custom].some((preset) => preset.id === presetId);
    if (!known) throw new Error('That preset does not exist');
    data.profiles = { ...data.profiles, [instanceId]: presetId };
  }
  writeFile(data);
  return visualStore();
}

export interface VisualExport {
  version: number;
  exportedAt: number;
  profiles: Record<string, string>;
  presets: VisualPreset[];
  json: string;
}

/** Full preset file as text, so a user can keep it or move it to another PC. */
export function exportVisuals(): VisualExport {
  const data = readFile();
  const payload = { version: 1, exportedAt: Date.now(), profiles: data.profiles, presets: data.custom };
  return { ...payload, json: JSON.stringify(payload, null, 2) };
}

/** Adds imported presets and profiles. Existing entries stay; a repeated preset id is replaced. */
export function importVisuals(raw: string): { store: VisualStore; added: number; profiles: number } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(raw || ''));
  } catch {
    throw new Error('That is not valid JSON');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('That file has no preset data');
  const input = parsed as Record<string, unknown>;
  const incoming = sanitizePresets(input.presets ?? input.custom);
  if (!incoming.length && !input.profiles) throw new Error('No presets were found in that file');
  const data = readFile();
  const byId = new Map(data.custom.map((preset) => [preset.id, preset]));
  for (const preset of incoming) byId.set(preset.id, preset);
  data.custom = [...byId.values()].slice(0, 20);
  const knownIds = new Set([...PRESET_IDS, ...data.custom.map((preset) => preset.id)]);
  const incomingProfiles = sanitizeProfiles(input.profiles);
  let profiles = 0;
  for (const [instanceId, presetId] of Object.entries(incomingProfiles)) {
    if (!knownIds.has(presetId)) continue;
    data.profiles[instanceId] = presetId;
    profiles += 1;
  }
  writeFile(data);
  return { store: visualStore(), added: incoming.length, profiles };
}
