import fs from 'node:fs';
import path from 'node:path';
import { dataDir, getState, updateState } from '../store';
import {
  crosshairStore,
  controlsStore,
  emotesStore,
  saveCrosshair,
  saveControls,
  saveEmotes,
  sanitizeCrosshair,
  sanitizeControls,
  DEFAULT_CROSSHAIR,
  DEFAULT_CONTROLS,
  DEFAULT_EMOTES,
  type CrosshairSettings,
  type ControlSettings,
  type EmotesStore
} from './studios';

/**
 * Smart Profiles: one named profile switches crosshair, controls, emotes and the launcher look
 * together. Everything is stored in the launcher data folder; applying a profile writes the same
 * files the studios write, so the client mod picks the values up on the next launch.
 */

export interface AppearanceSnapshot {
  themeMode: string;
  accent: string;
  background: string;
  cornerRadius: number;
  uiTransparency: number;
  uiSpacing: string;
  fontFamily: string;
  fontScale: number;
  buttonShape: string;
  animationIntensity: string;
  cursorStyle: string;
  compactMode: boolean;
  performanceMode: boolean;
  notificationStyle: string;
}

export interface ProfileSnapshot {
  appearance: AppearanceSnapshot;
  crosshair: CrosshairSettings;
  controls: ControlSettings;
  emotes: EmotesStore;
}

export interface SmartProfile {
  id: string;
  name: string;
  description: string;
  tags: string[];
  builtin: boolean;
  created: number;
  updated: number;
  snapshot: ProfileSnapshot;
}

export interface ProfilesStore {
  current: string | null;
  profiles: SmartProfile[];
}

const PROFILES_FILE = 'profiles.json';

const APPEARANCE_KEYS: (keyof AppearanceSnapshot)[] = [
  'themeMode',
  'accent',
  'background',
  'cornerRadius',
  'uiTransparency',
  'uiSpacing',
  'fontFamily',
  'fontScale',
  'buttonShape',
  'animationIntensity',
  'cursorStyle',
  'compactMode',
  'performanceMode',
  'notificationStyle'
];

function file(): string {
  return path.join(dataDir(), PROFILES_FILE);
}

function id(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function text(value: unknown, fallback: string, max = 60): string {
  const out = String(value ?? '').trim().slice(0, max);
  return out || fallback;
}

const CHOICES: Partial<Record<keyof AppearanceSnapshot, string[]>> = {
  themeMode: ['dark', 'light', 'auto'],
  uiSpacing: ['compact', 'normal', 'relaxed'],
  fontFamily: ['system', 'rounded', 'serif', 'mono'],
  buttonShape: ['rounded', 'pill', 'square'],
  animationIntensity: ['full', 'subtle', 'off'],
  cursorStyle: ['default', 'crosshair', 'dot'],
  notificationStyle: ['full', 'compact']
};

/** Copies the appearance part of the launcher settings into a plain object. */
export function appearanceSnapshot(): AppearanceSnapshot {
  const settings = getState().settings as unknown as Record<string, unknown>;
  const out = {} as AppearanceSnapshot;
  for (const key of APPEARANCE_KEYS) {
    const value = settings[key];
    if (typeof value === 'boolean') (out as unknown as Record<string, unknown>)[key] = value;
    else if (typeof value === 'number') (out as unknown as Record<string, unknown>)[key] = Math.round(value);
    else (out as unknown as Record<string, unknown>)[key] = String(value ?? '');
  }
  return sanitizeAppearance(out);
}

export function sanitizeAppearance(input: Partial<AppearanceSnapshot>): AppearanceSnapshot {
  const base = appearanceSnapshotDefaults();
  const merged = { ...base, ...input };
  const out = {} as AppearanceSnapshot;
  for (const key of APPEARANCE_KEYS) {
    const value = merged[key];
    const allowed = CHOICES[key];
    if (allowed) {
      (out as unknown as Record<string, unknown>)[key] = allowed.includes(String(value)) ? String(value) : (base[key] as string);
    } else if (key === 'cornerRadius') {
      out.cornerRadius = clamp(value, 0, 20, 12);
    } else if (key === 'uiTransparency') {
      out.uiTransparency = clamp(value, 0, 40, 0);
    } else if (key === 'fontScale') {
      out.fontScale = clamp(value, 90, 120, 100);
    } else if (key === 'compactMode' || key === 'performanceMode') {
      (out as unknown as Record<string, unknown>)[key] = value === true || value === 'true';
    } else {
      (out as unknown as Record<string, unknown>)[key] = typeof value === 'string' ? value.slice(0, 40) : String(base[key]);
    }
  }
  return out;
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function appearanceSnapshotDefaults(): AppearanceSnapshot {
  return {
    themeMode: 'dark',
    accent: 'violet',
    background: 'midnight',
    cornerRadius: 12,
    uiTransparency: 0,
    uiSpacing: 'normal',
    fontFamily: 'system',
    fontScale: 100,
    buttonShape: 'rounded',
    animationIntensity: 'full',
    cursorStyle: 'default',
    compactMode: false,
    performanceMode: false,
    notificationStyle: 'full'
  };
}

function sanitizeSnapshot(input: Partial<ProfileSnapshot> | undefined): ProfileSnapshot {
  const raw = input || {};
  return {
    appearance: sanitizeAppearance(raw.appearance || {}),
    crosshair: sanitizeCrosshair(raw.crosshair || {}),
    controls: sanitizeControls(raw.controls || {}),
    emotes: sanitizeEmotes(raw.emotes)
  };
}

function sanitizeEmotes(input: Partial<EmotesStore> | undefined): EmotesStore {
  const defaults = DEFAULT_EMOTES;
  const slots = [...defaults.slots];
  if (Array.isArray(input?.slots)) {
    for (let i = 0; i < slots.length; i += 1) {
      const value = input?.slots[i];
      if (typeof value === 'string' && defaults.slots.includes(value as never)) slots[i] = value as never;
    }
  }
  const speed = Number(input?.speed);
  return {
    enabled: input?.enabled !== false,
    showTitle: input?.showTitle !== false,
    speed: Number.isFinite(speed) ? Math.min(2, Math.max(0.5, Math.round(speed * 10) / 10)) : 1,
    slots
  };
}

/** Built-in profiles. They are read-only starting points and are never written to disk. */
function builtinProfiles(): SmartProfile[] {
  const make = (
    name: string,
    description: string,
    tags: string[],
    snapshot: Partial<ProfileSnapshot>
  ): SmartProfile => ({
    id: `builtin-${name.toLowerCase()}`,
    name,
    description,
    tags,
    builtin: true,
    created: 0,
    updated: 0,
    snapshot: sanitizeSnapshot(snapshot)
  });

  return [
    make('PvP', 'Tight crosshair, fast mouse and the short gesture wheel.', ['combat', 'pvp'], {
      appearance: { ...appearanceSnapshotDefaults(), accent: 'rose', themeMode: 'dark', performanceMode: true },
      crosshair: {
        ...DEFAULT_CROSSHAIR,
        shape: 'cross',
        size: 6,
        thickness: 2,
        gap: 2,
        color: '#22d3ee',
        color2: '#22d3ee',
        outline: true,
        dynamic: true,
        dot: true
      },
      controls: { ...DEFAULT_CONTROLS, mouseSensitivity: 130, scrollSensitivity: 110, toggleSprint: true },
      emotes: { enabled: true, showTitle: true, speed: 1, slots: ['wave', 'salute', 'cheer', 'point', 'clap', 'shrug', 'bow', 'dance'] }
    }),
    make('Survival', 'Balanced crosshair and the full gesture wheel.', ['survival', 'default'], {
      appearance: { ...appearanceSnapshotDefaults(), accent: 'emerald' },
      crosshair: { ...DEFAULT_CROSSHAIR },
      controls: { ...DEFAULT_CONTROLS },
      emotes: { ...DEFAULT_EMOTES }
    }),
    make('Creative', 'Larger crosshair, high sensitivity and quick building gestures.', ['building', 'creative'], {
      appearance: { ...appearanceSnapshotDefaults(), accent: 'amber', uiSpacing: 'relaxed' },
      crosshair: { ...DEFAULT_CROSSHAIR, shape: 'square', size: 12, thickness: 3, gap: 4, color: '#fbbf24', color2: '#fb923c', gradient: true },
      controls: { ...DEFAULT_CONTROLS, mouseSensitivity: 160, scrollSensitivity: 150, toggleSprint: false },
      emotes: { ...DEFAULT_EMOTES }
    }),
    make('Recording', 'Readable crosshair and a calm launcher look for capture.', ['recording', 'stream'], {
      appearance: { ...appearanceSnapshotDefaults(), accent: 'sky', uiTransparency: 10, animationIntensity: 'subtle' },
      crosshair: { ...DEFAULT_CROSSHAIR, size: 10, thickness: 2, gap: 4, color: '#ffffff', outline: true, dot: true },
      controls: { ...DEFAULT_CONTROLS, mouseSensitivity: 110 },
      emotes: { enabled: true, showTitle: true, speed: 1, slots: ['wave', 'cheer', 'dance', 'bow', 'salute', 'clap', 'shrug', 'point'] }
    }),
    make('Low-End', 'Simple crosshair, flat look and no animation for slow machines.', ['performance', 'low-end'], {
      appearance: {
        ...appearanceSnapshotDefaults(),
        accent: 'slate',
        background: 'graphite',
        animationIntensity: 'off',
        performanceMode: true,
        compactMode: true,
        cornerRadius: 4,
        uiTransparency: 0
      },
      crosshair: { ...DEFAULT_CROSSHAIR, shape: 'dot', size: 6, thickness: 2, gap: 3, outline: false, gradient: false, pulse: false, dynamic: false },
      controls: { ...DEFAULT_CONTROLS },
      emotes: { ...DEFAULT_EMOTES, enabled: false }
    })
  ];
}

function readStore(): ProfilesStore {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    const profiles = Array.isArray(raw?.profiles)
      ? raw.profiles
          .filter((p: unknown) => !!p && typeof p === 'object')
          .slice(0, 40)
          .map((p: Record<string, unknown>) => ({
            id: String(p.id || id()),
            name: text(p.name, 'Profile', 40),
            description: text(p.description, '', 160),
            tags: Array.isArray(p.tags) ? p.tags.filter((t: unknown) => typeof t === 'string').slice(0, 6).map((t: string) => t.slice(0, 20)) : [],
            builtin: false,
            created: Number(p.created) || Date.now(),
            updated: Number(p.updated) || Date.now(),
            snapshot: sanitizeSnapshot(p.snapshot as Partial<ProfileSnapshot> | undefined)
          }))
      : [];
    const current = typeof raw?.current === 'string' ? raw.current : null;
    return { current, profiles };
  } catch {
    return { current: null, profiles: [] };
  }
}

function writeStore(store: ProfilesStore): void {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(
    file(),
    JSON.stringify({ current: store.current, profiles: store.profiles }, null, 2)
  );
}

/** Built-ins first, then the user's own profiles, newest first. */
export function profiles(): ProfilesStore {
  const store = readStore();
  return {
    current: store.current,
    profiles: [...builtinProfiles(), ...store.profiles.sort((a, b) => b.updated - a.updated)]
  };
}

export function captureProfile(input: { name?: string; description?: string; tags?: string[] }): ProfilesStore {
  const store = readStore();
  const profile: SmartProfile = {
    id: id(),
    name: text(input?.name, `Profile ${store.profiles.length + 1}`, 40),
    description: text(input?.description, '', 160),
    tags: Array.isArray(input?.tags)
      ? input.tags.filter((tag) => typeof tag === 'string' && tag.trim()).slice(0, 6).map((tag) => tag.trim().slice(0, 20))
      : [],
    builtin: false,
    created: Date.now(),
    updated: Date.now(),
    snapshot: {
      appearance: appearanceSnapshot(),
      crosshair: crosshairStore().current,
      controls: controlsStore().current,
      emotes: emotesStore()
    }
  };
  store.profiles.unshift(profile);
  store.profiles = store.profiles.slice(0, 40);
  store.current = profile.id;
  writeStore(store);
  return profiles();
}

/** Writes every studio file and the launcher appearance for this profile. */
export function applyProfile(profileId: string): { ok: boolean; profile: SmartProfile | null; appearance: AppearanceSnapshot | null } {
  const found = profiles().profiles.find((p) => p.id === profileId);
  if (!found) return { ok: false, profile: null, appearance: null };
  const snapshot = found.snapshot;
  saveCrosshair(snapshot.crosshair);
  saveControls(snapshot.controls);
  saveEmotes(snapshot.emotes);
  const current = getState().settings;
  const settings = { ...current, ...snapshot.appearance } as typeof current;
  updateState({ settings });
  const store = readStore();
  store.current = found.id;
  writeStore(store);
  return { ok: true, profile: found, appearance: appearanceSnapshot() };
}

export function deleteProfile(profileId: string): ProfilesStore {
  if (profileId.startsWith('builtin-')) return profiles();
  const store = readStore();
  store.profiles = store.profiles.filter((p) => p.id !== profileId);
  if (store.current === profileId) store.current = null;
  writeStore(store);
  return profiles();
}

export function duplicateProfile(profileId: string): ProfilesStore {
  const found = profiles().profiles.find((p) => p.id === profileId);
  if (!found) return profiles();
  const store = readStore();
  store.profiles.unshift({
    ...found,
    id: id(),
    name: `${found.name} copy`.slice(0, 40),
    builtin: false,
    created: Date.now(),
    updated: Date.now(),
    snapshot: sanitizeSnapshot(found.snapshot)
  });
  store.profiles = store.profiles.slice(0, 40);
  writeStore(store);
  return profiles();
}

/** Only the user's own profiles travel; built-ins are rebuilt on the other machine. */
export function exportProfiles(): { json: string; count: number } {
  const store = readStore();
  return {
    count: store.profiles.length,
    json: JSON.stringify({ format: 'infinity-profiles', version: 1, profiles: store.profiles }, null, 2)
  };
}

export function importProfiles(raw: string): { ok: boolean; added: number; skipped: number; error?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(raw || ''));
  } catch {
    return { ok: false, added: 0, skipped: 0, error: 'This is not valid JSON.' };
  }
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { profiles?: unknown[] })?.profiles)
      ? ((parsed as { profiles: unknown[] }).profiles)
      : null;
  if (!list) return { ok: false, added: 0, skipped: 0, error: 'No profiles found in this text.' };
  const store = readStore();
  let added = 0;
  let skipped = 0;
  for (const entry of list.slice(0, 40)) {
    if (!entry || typeof entry !== 'object') {
      skipped += 1;
      continue;
    }
    const p = entry as Record<string, unknown>;
    const snapshot = p.snapshot as Partial<ProfileSnapshot> | undefined;
    if (!snapshot || typeof snapshot !== 'object') {
      skipped += 1;
      continue;
    }
    const name = text(p.name, 'Imported profile', 40);
    const exists = store.profiles.some((own) => own.name.toLowerCase() === name.toLowerCase());
    if (exists) {
      skipped += 1;
      continue;
    }
    store.profiles.unshift({
      id: id(),
      name,
      description: text(p.description, '', 160),
      tags: Array.isArray(p.tags) ? p.tags.filter((t) => typeof t === 'string').slice(0, 6).map((t) => t.slice(0, 20)) : [],
      builtin: false,
      created: Date.now(),
      updated: Date.now(),
      snapshot: sanitizeSnapshot(snapshot)
    });
    added += 1;
  }
  store.profiles = store.profiles.slice(0, 40);
  writeStore(store);
  return { ok: added > 0, added, skipped, error: added === 0 ? 'No new profiles were added.' : undefined };
}
