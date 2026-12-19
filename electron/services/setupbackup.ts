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
  sanitizeControls
} from './studios';
import { exportProfiles, importProfiles } from './profiles';

/**
 * Setup Backup: one file with the launcher look, the studios, Smart Profiles and the instance
 * list, so a user can move the whole setup to another PC. Provider keys, the game folder and the
 * Java path stay on this machine on purpose.
 */

const SETUP_FORMAT = 'infinity-setup';
const SETUP_VERSION = 1;

/** Settings that are safe to move: no keys, no paths, no machine-specific values. */
const MOVABLE_SETTINGS = [
  'guiScale',
  'iconScale',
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
  'uiSounds',
  'compactMode',
  'notificationStyle',
  'rememberTab',
  'performanceMode',
  'lowMemoryMode',
  'closeOnLaunch',
  'maxFps',
  'musicMiniPlayer',
  'musicVisualizer',
  'musicAnimatedArtwork',
  'musicPvpAuto',
  'musicStartup'
];

export interface SetupBundle {
  format: string;
  version: number;
  created: number;
  settings: Record<string, string | number | boolean>;
  crosshair: ReturnType<typeof crosshairStore>['current'];
  controls: ReturnType<typeof controlsStore>['current'];
  emotes: ReturnType<typeof emotesStore>;
  profiles: unknown[];
  instances: { name: string; mcVersion: string; loader: string; loaderVersion?: string; memoryMb: number }[];
}

function movableSettings(): Record<string, string | number | boolean> {
  const settings = state() as unknown as Record<string, unknown>;
  const out: Record<string, string | number | boolean> = {};
  for (const key of MOVABLE_SETTINGS) {
    const value = settings[key];
    if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') out[key] = value;
  }
  return out;
}

function state() {
  return getState().settings;
}

export function collectSetup(): SetupBundle {
  const exported = exportProfiles();
  let profiles: unknown[] = [];
  try {
    const parsed = JSON.parse(exported.json);
    profiles = Array.isArray(parsed.profiles) ? parsed.profiles : [];
  } catch {
    profiles = [];
  }
  return {
    format: SETUP_FORMAT,
    version: SETUP_VERSION,
    created: Date.now(),
    settings: movableSettings(),
    crosshair: crosshairStore().current,
    controls: controlsStore().current,
    emotes: emotesStore(),
    profiles,
    instances: getState().instances
      .filter((entry) => !entry.sandboxOf)
      .slice(0, 100)
      .map((entry) => ({
        name: entry.name,
        mcVersion: entry.mcVersion,
        loader: entry.loader,
        loaderVersion: entry.loaderVersion,
        memoryMb: entry.memoryMb
      }))
  };
}

export function exportSetup(): { json: string; counts: Record<string, number> } {
  const bundle = collectSetup();
  return {
    json: JSON.stringify(bundle, null, 2),
    counts: {
      settings: Object.keys(bundle.settings).length,
      profiles: bundle.profiles.length,
      instances: bundle.instances.length
    }
  };
}

/** Writes the settings file and every studio file. Returns what was restored. */
export function restoreSetup(
  raw: string,
  mode: 'merge' | 'replace'
): { ok: boolean; restored: string[]; profilesAdded: number; error?: string } {
  let parsed: Partial<SetupBundle>;
  try {
    parsed = JSON.parse(String(raw || ''));
  } catch {
    return { ok: false, restored: [], profilesAdded: 0, error: 'This is not valid JSON.' };
  }
  if (!parsed || parsed.format !== SETUP_FORMAT || !parsed.settings) {
    return { ok: false, restored: [], profilesAdded: 0, error: 'This file is not an Infinity setup backup.' };
  }
  const restored: string[] = [];

  const current = getState().settings;
  const incoming = parsed.settings || {};
  const merged: Record<string, unknown> = mode === 'replace' ? { ...current } : { ...current };
  let settingsChanged = 0;
  for (const key of MOVABLE_SETTINGS) {
    if (!(key in incoming)) continue;
    const value = incoming[key];
    if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') {
      merged[key] = value;
      settingsChanged += 1;
    }
  }
  if (settingsChanged) {
    updateState({ settings: merged as unknown as typeof current });
    restored.push(`launcher settings (${settingsChanged})`);
  }

  if (parsed.crosshair) {
    saveCrosshair(sanitizeCrosshair(parsed.crosshair));
    restored.push('crosshair');
  }
  if (parsed.controls) {
    saveControls(sanitizeControls(parsed.controls));
    restored.push('controls');
  }
  if (parsed.emotes) {
    saveEmotes(parsed.emotes);
    restored.push('emote wheel');
  }

  let profilesAdded = 0;
  if (Array.isArray(parsed.profiles) && parsed.profiles.length) {
    const result = importProfiles(JSON.stringify({ profiles: parsed.profiles }));
    profilesAdded = result.added;
    if (profilesAdded) restored.push(`profiles (${profilesAdded})`);
  }

  const backup = path.join(dataDir(), 'setup-restore.json');
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.writeFileSync(backup, JSON.stringify(parsed, null, 2));
  } catch {
    // The restore already worked; the copy is only for the user to inspect.
  }

  return { ok: true, restored, profilesAdded };
}
