import fs from 'node:fs';
import path from 'node:path';
import { dataDir, getState, instanceDir } from '../store';

/**
 * Animation Engine storage.
 *
 * The launcher cannot animate an entity it does not draw. This module stores the player's
 * animation choice, gives the client mod one config file to read, and reports one real fact per
 * instance: is the Infinity client mod jar in that instance's mods folder.
 *
 * Nothing here changes Minecraft's own files and nothing here claims that a setting works
 * without the mod.
 */

export type AnimationPresetId = 'smooth' | 'classic' | 'cinematic' | 'pvp' | 'lowend';

export interface AnimationSettings {
  enabled: boolean;
  /** Preset id, or 'custom' after a manual change. */
  preset: string;
  /** Animation speed in percent of vanilla timing. */
  speed: number;
  /** Blend amount in percent between two states. */
  blending: number;
  interpolation: boolean;
  firstPersonHands: boolean;
  thirdPersonBody: boolean;
  capeMotion: boolean;
  perEquipment: boolean;
  lowEnd: boolean;
  /** Animation distance in blocks, for other players and mobs. */
  distance: number;
  /** Instance id to preset id. Empty string means "use the main setting". */
  profiles: Record<string, string>;
}

export interface AnimationPreset {
  id: AnimationPresetId;
  name: string;
  note: string;
  settings: Pick<
    AnimationSettings,
    'speed' | 'blending' | 'interpolation' | 'firstPersonHands' | 'thirdPersonBody' | 'capeMotion' | 'perEquipment' | 'lowEnd' | 'distance'
  >;
}

export interface AnimationInstanceRow {
  id: string;
  name: string;
  /** The Infinity client mod jar is present in this instance's mods folder. */
  modInstalled: boolean;
  jar: string | null;
  /** Preset assigned to this instance, or '' for the shared setting. */
  preset: string;
}

export interface AnimationStore {
  current: AnimationSettings;
  presets: AnimationPreset[];
  instances: AnimationInstanceRow[];
  /** The client mod jar exists somewhere in this workspace and can be installed. */
  modBuilt: boolean;
}

export const ANIMATION_PRESETS: AnimationPreset[] = [
  {
    id: 'smooth',
    name: 'Smooth',
    note: 'Blended limbs and soft transitions. The everyday choice.',
    settings: {
      speed: 110,
      blending: 60,
      interpolation: true,
      firstPersonHands: true,
      thirdPersonBody: true,
      capeMotion: true,
      perEquipment: true,
      lowEnd: false,
      distance: 48
    }
  },
  {
    id: 'classic',
    name: 'Classic',
    note: 'Vanilla timing with a little smoothing. Closest to the original game.',
    settings: {
      speed: 100,
      blending: 20,
      interpolation: true,
      firstPersonHands: true,
      thirdPersonBody: true,
      capeMotion: false,
      perEquipment: false,
      lowEnd: false,
      distance: 32
    }
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    note: 'Slow, wide transitions for filming and screenshots.',
    settings: {
      speed: 85,
      blending: 90,
      interpolation: true,
      firstPersonHands: true,
      thirdPersonBody: true,
      capeMotion: true,
      perEquipment: true,
      lowEnd: false,
      distance: 64
    }
  },
  {
    id: 'pvp',
    name: 'PvP',
    note: 'Short, sharp transitions. Nothing that changes reach or aim.',
    settings: {
      speed: 125,
      blending: 25,
      interpolation: true,
      firstPersonHands: true,
      thirdPersonBody: true,
      capeMotion: false,
      perEquipment: true,
      lowEnd: false,
      distance: 24
    }
  },
  {
    id: 'lowend',
    name: 'Low-End',
    note: 'No blending, close distance, smallest work per frame.',
    settings: {
      speed: 100,
      blending: 0,
      interpolation: false,
      firstPersonHands: false,
      thirdPersonBody: false,
      capeMotion: false,
      perEquipment: false,
      lowEnd: true,
      distance: 16
    }
  }
];

export const DEFAULT_ANIMATIONS: AnimationSettings = {
  enabled: true,
  preset: 'smooth',
  ...ANIMATION_PRESETS[0].settings,
  profiles: {}
};

const FILE = 'animations.json';

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function readJson<T>(fallback: T): T {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dataDir(), FILE), 'utf8'));
    return raw && typeof raw === 'object' ? (raw as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(value: unknown): void {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(path.join(dataDir(), FILE), JSON.stringify(value, null, 2));
}

export function sanitizeAnimations(input: Partial<AnimationSettings> = {}): AnimationSettings {
  const ids = ANIMATION_PRESETS.map((preset) => preset.id as string);
  const profiles: Record<string, string> = {};
  const rawProfiles = input.profiles && typeof input.profiles === 'object' ? input.profiles : {};
  for (const [key, value] of Object.entries(rawProfiles)) {
    if (!/^[\w-]{1,64}$/.test(key)) continue;
    if (typeof value !== 'string' || !ids.includes(value)) continue;
    profiles[key] = value;
  }
  return {
    enabled: input.enabled !== false,
    preset: typeof input.preset === 'string' && (ids.includes(input.preset) || input.preset === 'custom') ? input.preset : 'smooth',
    speed: clamp(input.speed, 50, 200, 100),
    blending: clamp(input.blending, 0, 100, 60),
    interpolation: input.interpolation !== false,
    firstPersonHands: input.firstPersonHands !== false,
    thirdPersonBody: input.thirdPersonBody !== false,
    capeMotion: input.capeMotion !== false,
    perEquipment: input.perEquipment !== false,
    lowEnd: !!input.lowEnd,
    distance: clamp(input.distance, 4, 64, 48),
    profiles
  };
}

/** One row per instance, with a real check of its mods folder. */
function instanceRows(profiles: Record<string, string>): AnimationInstanceRow[] {
  let built = false;
  try {
    const state = getState();
    return state.instances.map((instance) => {
      const mods = path.join(instanceDir(instance), 'mods');
      let jar: string | null = null;
      try {
        jar = fs.readdirSync(mods).find((file) => /^infinity-client.*\.jar$/i.test(file)) || null;
      } catch {
        jar = null;
      }
      if (jar) built = true;
      return {
        id: instance.id,
        name: instance.name,
        modInstalled: !!jar,
        jar,
        preset: profiles[instance.id] || ''
      };
    });
  } catch {
    return [];
  }
}

export function animationStore(): AnimationStore {
  const raw = readJson<Partial<AnimationSettings>>(DEFAULT_ANIMATIONS);
  const current = sanitizeAnimations(raw);
  const instances = instanceRows(current.profiles);
  return {
    current,
    presets: ANIMATION_PRESETS,
    instances,
    modBuilt: instances.some((row) => row.modInstalled)
  };
}

export function saveAnimations(input: Partial<AnimationSettings>): AnimationStore {
  const current = sanitizeAnimations(input);
  writeJson(current);
  return animationStore();
}

/** Assigns (or clears) the per-instance preset. An empty preset means "use the shared setting". */
export function setAnimationProfile(instanceId: string, preset: string): AnimationStore {
  const store = animationStore();
  const next = { ...store.current };
  if (!/^[\w-]{1,64}$/.test(instanceId)) return store;
  if (!preset) {
    delete next.profiles[instanceId];
  } else if (ANIMATION_PRESETS.some((entry) => entry.id === preset)) {
    next.profiles = { ...next.profiles, [instanceId]: preset };
  }
  writeJson(next);
  return animationStore();
}

/** Keys appended to config/infinity-client.properties before a launch, so the mod can read them. */
export function animationConfigLines(): string[] {
  const current = animationStore().current;
  return [
    `animations.enabled=${current.enabled}`,
    `animations.preset=${current.preset}`,
    `animations.speed=${current.speed}`,
    `animations.blending=${current.blending}`,
    `animations.interpolation=${current.interpolation}`,
    `animations.firstPersonHands=${current.firstPersonHands}`,
    `animations.thirdPersonBody=${current.thirdPersonBody}`,
    `animations.capeMotion=${current.capeMotion}`,
    `animations.perEquipment=${current.perEquipment}`,
    `animations.lowEnd=${current.lowEnd}`,
    `animations.distance=${current.distance}`
  ];
}
