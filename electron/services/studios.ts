import fs from 'node:fs';
import path from 'node:path';
import { dataDir, getState, instanceDir } from '../store';
import { animationConfigLines } from './animations';

/**
 * Crosshair Studio and Controls Studio storage.
 *
 * Both studios write a small JSON file in the launcher data folder. Before every launch the
 * launcher also copies the values into the instance's config file, so the client mod can read them
 * without a second file format. Nothing here changes Minecraft's own options.txt.
 */

export type CrosshairShape = 'cross' | 'dot' | 'circle' | 'square' | 't';

export interface CrosshairSettings {
  enabled: boolean;
  shape: CrosshairShape;
  size: number;
  thickness: number;
  gap: number;
  opacity: number;
  color: string;
  color2: string;
  gradient: boolean;
  outline: boolean;
  outlineColor: string;
  dot: boolean;
  dynamic: boolean;
  pulse: boolean;
}

export interface CrosshairPreset {
  id: string;
  name: string;
  settings: CrosshairSettings;
}

export interface CrosshairStore {
  current: CrosshairSettings;
  presets: CrosshairPreset[];
}

export interface ControlSettings {
  mouseSensitivity: number;
  scrollSensitivity: number;
  toggleSprint: boolean;
  tooltipDelayMs: number;
  doubleClickMs: number;
  invertMouse: boolean;
}

export interface ControlProfile {
  id: string;
  name: string;
  settings: ControlSettings;
}

export interface ControlsStore {
  current: ControlSettings;
  profiles: ControlProfile[];
}

export const DEFAULT_CROSSHAIR: CrosshairSettings = {
  enabled: true,
  shape: 'cross',
  size: 8,
  thickness: 2,
  gap: 3,
  opacity: 100,
  color: '#ffffff',
  color2: '#8b5cf6',
  gradient: false,
  outline: true,
  outlineColor: '#000000',
  dot: false,
  dynamic: false,
  pulse: false
};

export const DEFAULT_CONTROLS: ControlSettings = {
  mouseSensitivity: 100,
  scrollSensitivity: 100,
  toggleSprint: false,
  tooltipDelayMs: 0,
  doubleClickMs: 250,
  invertMouse: false
};

const CROSSHAIR_FILE = 'crosshair.json';
const CONTROLS_FILE = 'controls.json';

function file(name: string): string {
  return path.join(dataDir(), name);
}

function readJson<T>(name: string, fallback: T): T {
  try {
    const raw = JSON.parse(fs.readFileSync(file(name), 'utf8'));
    return raw && typeof raw === 'object' ? (raw as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(name: string, value: unknown): void {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(file(name), JSON.stringify(value, null, 2));
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function hex(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
}

function name(value: unknown, fallback: string): string {
  const text = String(value ?? '').trim().slice(0, 40);
  return text || fallback;
}

function id(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function sanitizeCrosshair(input: Partial<CrosshairSettings>): CrosshairSettings {
  const shapes: CrosshairShape[] = ['cross', 'dot', 'circle', 'square', 't'];
  return {
    enabled: input.enabled !== false,
    shape: shapes.includes(input.shape as CrosshairShape) ? (input.shape as CrosshairShape) : 'cross',
    size: clamp(input.size, 2, 24, 8),
    thickness: clamp(input.thickness, 1, 6, 2),
    gap: clamp(input.gap, 0, 12, 3),
    opacity: clamp(input.opacity, 20, 100, 100),
    color: hex(input.color, '#ffffff'),
    color2: hex(input.color2, '#8b5cf6'),
    gradient: !!input.gradient,
    outline: input.outline !== false,
    outlineColor: hex(input.outlineColor, '#000000'),
    dot: !!input.dot,
    dynamic: !!input.dynamic,
    pulse: !!input.pulse
  };
}

export function sanitizeControls(input: Partial<ControlSettings>): ControlSettings {
  return {
    mouseSensitivity: clamp(input.mouseSensitivity, 0, 200, 100),
    scrollSensitivity: clamp(input.scrollSensitivity, 0, 200, 100),
    toggleSprint: !!input.toggleSprint,
    tooltipDelayMs: clamp(input.tooltipDelayMs, 0, 1000, 0),
    doubleClickMs: clamp(input.doubleClickMs, 150, 500, 250),
    invertMouse: !!input.invertMouse
  };
}

export function crosshairStore(): CrosshairStore {
  const raw = readJson<Partial<CrosshairStore>>(CROSSHAIR_FILE, {});
  const presets = Array.isArray(raw.presets)
    ? raw.presets
        .filter((p) => p && typeof p === 'object')
        .slice(0, 30)
        .map((p) => ({
          id: String(p.id || id()),
          name: name(p.name, 'Preset'),
          settings: sanitizeCrosshair(p.settings || {})
        }))
    : [];
  return { current: sanitizeCrosshair(raw.current || {}), presets };
}

export function saveCrosshair(input: Partial<CrosshairSettings>): CrosshairStore {
  const store = crosshairStore();
  store.current = sanitizeCrosshair(input);
  writeJson(CROSSHAIR_FILE, store);
  return store;
}

export function crosshairPreset(action: string, payload: { name?: string; id?: string }): CrosshairStore {
  const store = crosshairStore();
  if (action === 'save') {
    store.presets.unshift({ id: id(), name: name(payload.name, 'Preset'), settings: store.current });
    store.presets = store.presets.slice(0, 30);
  } else if (action === 'apply') {
    const found = store.presets.find((p) => p.id === payload.id);
    if (found) store.current = found.settings;
  } else if (action === 'delete') {
    store.presets = store.presets.filter((p) => p.id !== payload.id);
  }
  writeJson(CROSSHAIR_FILE, store);
  return store;
}

export function controlsStore(): ControlsStore {
  const raw = readJson<Partial<ControlsStore>>(CONTROLS_FILE, {});
  const profiles = Array.isArray(raw.profiles)
    ? raw.profiles
        .filter((p) => p && typeof p === 'object')
        .slice(0, 30)
        .map((p) => ({
          id: String(p.id || id()),
          name: name(p.name, 'Profile'),
          settings: sanitizeControls(p.settings || {})
        }))
    : [];
  return { current: sanitizeControls(raw.current || {}), profiles };
}

export function saveControls(input: Partial<ControlSettings>): ControlsStore {
  const store = controlsStore();
  store.current = sanitizeControls(input);
  writeJson(CONTROLS_FILE, store);
  return store;
}

export function controlsProfile(action: string, payload: { name?: string; id?: string }): ControlsStore {
  const store = controlsStore();
  if (action === 'save') {
    store.profiles.unshift({ id: id(), name: name(payload.name, 'Profile'), settings: store.current });
    store.profiles = store.profiles.slice(0, 30);
  } else if (action === 'apply') {
    const found = store.profiles.find((p) => p.id === payload.id);
    if (found) store.current = found.settings;
  } else if (action === 'delete') {
    store.profiles = store.profiles.filter((p) => p.id !== payload.id);
  }
  writeJson(CONTROLS_FILE, store);
  return store;
}

export function resetStudio(kind: string): CrosshairStore | ControlsStore {
  if (kind === 'controls') {
    const store = controlsStore();
    store.current = { ...DEFAULT_CONTROLS };
    writeJson(CONTROLS_FILE, store);
    return store;
  }
  const store = crosshairStore();
  store.current = { ...DEFAULT_CROSSHAIR };
  writeJson(CROSSHAIR_FILE, store);
  return store;
}

/** Keys appended to config/infinity-client.properties before a launch. */
export function configLines(): string[] {
  const crosshair = crosshairStore().current;
  const controls = controlsStore().current;
  return [
    `crosshair.enabled=${crosshair.enabled}`,
    `crosshair.shape=${crosshair.shape}`,
    `crosshair.size=${crosshair.size}`,
    `crosshair.thickness=${crosshair.thickness}`,
    `crosshair.gap=${crosshair.gap}`,
    `crosshair.opacity=${crosshair.opacity}`,
    `crosshair.color=${crosshair.color}`,
    `crosshair.color2=${crosshair.color2}`,
    `crosshair.gradient=${crosshair.gradient}`,
    `crosshair.outline=${crosshair.outline}`,
    `crosshair.outlineColor=${crosshair.outlineColor}`,
    `crosshair.dot=${crosshair.dot}`,
    `crosshair.dynamic=${crosshair.dynamic}`,
    `crosshair.pulse=${crosshair.pulse}`,
    `controls.mouseSensitivity=${controls.mouseSensitivity}`,
    `controls.scrollSensitivity=${controls.scrollSensitivity}`,
    `controls.toggleSprint=${controls.toggleSprint}`,
    `controls.tooltipDelayMs=${controls.tooltipDelayMs}`,
    `controls.doubleClickMs=${controls.doubleClickMs}`,
    `controls.invertMouse=${controls.invertMouse}`,
    ...emoteConfigLines(),
    ...animationConfigLines()
  ];
}

function emoteConfigLines(): string[] {
  const emotes = emotesStore();
  return [
    `emotes.enabled=${emotes.enabled}`,
    `emotes.showTitle=${emotes.showTitle}`,
    `emotes.speed=${emotes.speed}`,
    ...emotes.slots.map((slot, index) => `emotes.slot${index}=${slot}`)
  ];
}

export interface KeybindConflict {
  key: string;
  actions: string[];
}

export interface ConflictReport {
  found: boolean;
  file: string;
  total: number;
  conflicts: KeybindConflict[];
}

/** Reads the instance's own options.txt and reports keys bound to more than one action. */
export function keybindConflicts(instanceId: string): ConflictReport {
  const instance = getState().instances.find((entry) => entry.id === instanceId);
  if (!instance) return { found: false, file: '', total: 0, conflicts: [] };
  const file = path.join(instanceDir(instance), 'options.txt');
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return { found: false, file, total: 0, conflicts: [] };
  }
  const byKey = new Map<string, string[]>();
  let total = 0;
  for (const line of text.split(/\r?\n/)) {
    const match = /^key_([a-zA-Z0-9_.]+):(.+)$/.exec(line.trim());
    if (!match) continue;
    total += 1;
    const [, action, key] = match;
    const list = byKey.get(key) || [];
    list.push(action);
    byKey.set(key, list);
  }
  const conflicts: KeybindConflict[] = [];
  for (const [key, actions] of byKey) {
    if (actions.length > 1) conflicts.push({ key, actions });
  }
  conflicts.sort((a, b) => b.actions.length - a.actions.length || a.key.localeCompare(b.key));
  return { found: true, file, total, conflicts };
}

// ---------------- Emote Studio ----------------

export type EmoteId = 'wave' | 'cheer' | 'dance' | 'bow' | 'point' | 'clap' | 'shrug' | 'salute' | 'laugh' | 'cry' | 'sit' | 'jump';

export interface EmoteInfo {
  id: EmoteId;
  label: string;
  description: string;
}

/** Original, simple gestures drawn by the client mod with the player model. */
export const EMOTES: EmoteInfo[] = [
  { id: 'wave', label: 'Wave', description: 'Right arm up, hand sways side to side.' },
  { id: 'cheer', label: 'Cheer', description: 'Both arms raised with a small bounce.' },
  { id: 'dance', label: 'Dance', description: 'Arms swing while the body sways.' },
  { id: 'bow', label: 'Bow', description: 'A short, polite bow of the upper body.' },
  { id: 'point', label: 'Point', description: 'Right arm points forward.' },
  { id: 'clap', label: 'Clap', description: 'Hands meet in front of the chest.' },
  { id: 'shrug', label: 'Shrug', description: 'Both arms out, palms up.' },
  { id: 'salute', label: 'Salute', description: 'Right hand to the head.' },
  { id: 'laugh', label: 'Laugh', description: 'Both arms shake with a big smile.' },
  { id: 'cry', label: 'Cry', description: 'Head down, arms cover the face.' },
  { id: 'sit', label: 'Sit', description: 'Legs bend and the body lowers.' },
  { id: 'jump', label: 'Jump', description: 'Both legs push off the ground.' }
];

export interface EmotesStore {
  enabled: boolean;
  /** Show the emote name on screen while the gesture plays. */
  showTitle: boolean;
  /** Playback speed for the gesture animation, 0.5x to 2x. */
  speed: number;
  slots: EmoteId[];
}

export const DEFAULT_EMOTES: EmotesStore = {
  enabled: true,
  showTitle: true,
  speed: 1,
  slots: ['wave', 'cheer', 'dance', 'bow', 'point', 'clap', 'shrug', 'salute']
};

const EMOTES_FILE = 'emotes.json';
const EMOTE_IDS = new Set(EMOTES.map((emote) => emote.id));

export function emotesStore(): EmotesStore {
  const raw = readJson<Partial<EmotesStore>>(EMOTES_FILE, {});
  const slots: EmoteId[] = [...DEFAULT_EMOTES.slots];
  if (Array.isArray(raw.slots)) {
    for (let i = 0; i < slots.length; i += 1) {
      const value = raw.slots[i];
      if (typeof value === 'string' && EMOTE_IDS.has(value as EmoteId)) slots[i] = value as EmoteId;
    }
  }
  const speed = Number(raw.speed);
  return {
    enabled: raw.enabled !== false,
    showTitle: raw.showTitle !== false,
    speed: Number.isFinite(speed) ? Math.min(2, Math.max(0.5, Math.round(speed * 10) / 10)) : 1,
    slots
  };
}

export function saveEmotes(input: Partial<EmotesStore>): EmotesStore {
  const store = emotesStore();
  if (typeof input.enabled === 'boolean') store.enabled = input.enabled;
  if (typeof input.showTitle === 'boolean') store.showTitle = input.showTitle;
  if (typeof input.speed === 'number' && Number.isFinite(input.speed)) {
    store.speed = Math.min(2, Math.max(0.5, Math.round(input.speed * 10) / 10));
  }
  if (Array.isArray(input.slots)) {
    for (let i = 0; i < store.slots.length; i += 1) {
      const value = input.slots[i];
      if (typeof value === 'string' && EMOTE_IDS.has(value as EmoteId)) store.slots[i] = value as EmoteId;
    }
  }
  writeJson(EMOTES_FILE, store);
  return store;
}
