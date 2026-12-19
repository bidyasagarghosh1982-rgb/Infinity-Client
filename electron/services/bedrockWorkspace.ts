import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { folderSizeBytes, readBedrockManifest } from './bedrockAddOns';

// ---------------------------------------------------------------------------
// Bedrock workspace: worlds, packs, textures, animations, backups, profiles,
// performance options and diagnostics - all over the real com.mojang folders.
//
// Everything here is plain filesystem work keyed off an explicit data root, so
// it can be checked against a throwaway folder without Electron or Bedrock.
// Nothing is invented: a folder that is not there produces an empty list plus a
// reason, and a write only touches files that already exist unless it creates a
// new one on purpose (a backup, a profile, a world's pack list).
// ---------------------------------------------------------------------------

export type PackKind = 'resource' | 'behavior';

export const PACK_DIRS: Record<PackKind, string> = {
  resource: 'resource_packs',
  behavior: 'behavior_packs'
};

export const BACKUP_DIR = 'infinity-backups';
export const PROFILES_FILE = 'bedrock-profiles.json';

export interface PackRef {
  uuid: string;
  version: number[];
}

export interface WorldSummary {
  id: string;
  name: string;
  sizeBytes: number;
  modified: number;
  icon: boolean;
  resource: PackRef[];
  behavior: PackRef[];
  hasBackup: boolean;
}

export interface PackSummary {
  kind: PackKind;
  /** Header UUID from manifest.json, or the folder name when there is no manifest. */
  id: string;
  folder: string;
  path: string;
  name: string;
  version: string;
  description: string;
  sizeBytes: number;
  valid: boolean;
  error: string | null;
  enabledIn: string[];
  textures: number;
  animations: number;
  /** Textures under textures/ui - what an appearance or HUD pack is made of. */
  uiTextures: number;
  /** True when the pack restyles the crosshair, the hotbar or the HUD. */
  hud: boolean;
}

export interface TextureEntry {
  pack: string;
  path: string;
  relative: string;
  bytes: number;
  width: number;
  height: number;
}

export interface AnimationEntry {
  pack: string;
  file: string;
  name: string;
  length: number;
  loop: string;
}

export interface BackupSummary {
  file: string;
  name: string;
  sizeBytes: number;
  created: number;
}

export interface BedrockOptionFile {
  available: boolean;
  path: string;
  values: Record<string, string>;
  error: string | null;
}

export interface OptionWriteResult {
  ok: boolean;
  changed: string[];
  skipped: string[];
  backup: string | null;
  error: string | null;
}

export interface BedrockProfile {
  name: string;
  performance: string;
  resource: PackRef[];
  behavior: PackRef[];
  created: number;
}

export interface DiagnosticIssue {
  level: 'error' | 'warn' | 'info';
  area: string;
  message: string;
}

export interface Diagnostics {
  issues: DiagnosticIssue[];
  counts: {
    worlds: number;
    resourcePacks: number;
    behaviorPacks: number;
    textures: number;
    animations: number;
    backups: number;
  };
  text: string;
}

// ------------------------------------------------------------------ helpers

function isDir(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function isFile(target: string): boolean {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

function readText(target: string): string {
  try {
    return fs.readFileSync(target, 'utf8');
  } catch {
    return '';
  }
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readText(file));
  } catch {
    return null;
  }
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8');
}

function listDirs(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  } catch {
    return [];
  }
}

function modifiedOf(target: string): number {
  try {
    return fs.statSync(target).mtimeMs;
  } catch {
    return 0;
  }
}

/** Files under dir whose name matches, capped so a huge pack cannot stall the UI. */
function walk(dir: string, match: (name: string) => boolean, limit: number): string[] {
  const found: string[] = [];
  const walkInto = (current: string, depth: number) => {
    if (found.length >= limit || depth > 6) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= limit) return;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walkInto(full, depth + 1);
      else if (match(entry.name)) found.push(full);
    }
  };
  walkInto(dir, 0);
  return found;
}

/** Width and height straight out of a PNG header (IHDR is always at byte 16). */
export function pngSize(file: string): { width: number; height: number } {
  try {
    const fd = fs.openSync(file, 'r');
    const header = Buffer.alloc(24);
    const read = fs.readSync(fd, header, 0, 24, 0);
    fs.closeSync(fd);
    if (read < 24 || header.readUInt32BE(0) !== 0x89504e47) return { width: 0, height: 0 };
    return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
  } catch {
    return { width: 0, height: 0 };
  }
}

/** Reads a pack reference from a world file ({@code pack_id}) or a profile ({@code uuid}). */
function toPackRef(raw: unknown): PackRef | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Record<string, unknown>;
  const uuid =
    typeof entry.pack_id === 'string' ? entry.pack_id : typeof entry.uuid === 'string' ? entry.uuid : '';
  if (!uuid) return null;
  const version = Array.isArray(entry.version) ? entry.version.map((v) => Number(v) || 0) : [];
  return { uuid, version };
}

/**
 * Bedrock reads {@code pack_id}/{@code version} and ignores anything else, so a pack list is
 * always written in that shape - never in this module's internal {@code uuid} shape.
 */
function toWorldJson(refs: PackRef[]): Array<{ pack_id: string; version: number[] }> {
  return refs.map((ref) => ({ pack_id: ref.uuid, version: ref.version }));
}

// ------------------------------------------------------------------- worlds

export function worldsPath(root: string | null): string | null {
  return root ? path.join(root, 'minecraftWorlds') : null;
}

/** The packs a world has switched on, from the two files Bedrock itself reads. */
export function readWorldPacks(root: string | null, worldId: string): { resource: PackRef[]; behavior: PackRef[] } {
  if (!root) return { resource: [], behavior: [] };
  const dir = path.join(root, 'minecraftWorlds', worldId);
  const read = (name: string): PackRef[] => {
    const value = readJson(path.join(dir, name));
    if (!Array.isArray(value)) return [];
    return value.map(toPackRef).filter((ref): ref is PackRef => ref !== null);
  };
  return { resource: read('world_resource_packs.json'), behavior: read('world_behavior_packs.json') };
}

export function listWorlds(root: string | null): WorldSummary[] {
  const dir = worldsPath(root);
  if (!dir || !isDir(dir)) return [];
  const backups = new Set(backupNames(root));
  return listDirs(dir)
    .map((entry) => {
      const full = path.join(dir, entry.name);
      const levelName = path.join(full, 'levelname.txt');
      const levelDat = path.join(full, 'level.dat');
      const name = readText(levelName).trim() || entry.name;
      return {
        id: entry.name,
        name,
        sizeBytes: folderSizeBytes(full),
        modified: modifiedOf(isFile(levelDat) ? levelDat : full),
        icon: isFile(path.join(full, 'world_icon.jpeg')) || isFile(path.join(full, 'world_icon.png')),
        ...readWorldPacks(root, entry.name),
        hasBackup: backups.has(entry.name)
      };
    })
    .sort((a, b) => b.modified - a.modified);
}

/** Switches one pack on or off for one world by rewriting that world's pack list. */
export function setWorldPack(
  root: string | null,
  worldId: string,
  kind: PackKind,
  ref: PackRef,
  enabled: boolean
): { ok: boolean; packs: PackRef[]; error: string | null } {
  if (!root) return { ok: false, packs: [], error: 'No Bedrock data folder.' };
  const dir = path.join(root, 'minecraftWorlds', worldId);
  if (!isDir(dir)) return { ok: false, packs: [], error: `That world is not in the data folder: ${worldId}` };
  const file = path.join(dir, kind === 'resource' ? 'world_resource_packs.json' : 'world_behavior_packs.json');
  const current = readWorldPacks(root, worldId)[kind];
  const kept = current.filter((item) => item.uuid !== ref.uuid);
  const next = enabled ? [...kept, ref] : kept;
  try {
    writeJson(file, toWorldJson(next));
    return { ok: true, packs: next, error: null };
  } catch (err) {
    return { ok: false, packs: current, error: (err as Error).message };
  }
}

// -------------------------------------------------------------------- packs

function manifestPathFor(folder: string): string | null {
  if (isFile(path.join(folder, 'manifest.json'))) return folder;
  for (const entry of listDirs(folder)) {
    const nested = path.join(folder, entry.name);
    if (isFile(path.join(nested, 'manifest.json'))) return nested;
  }
  return null;
}

/** Texture, animation and interface content behind one pack folder. */
function contentCounts(packPath: string | null): { textures: number; animations: number; uiTextures: number; hud: boolean } {
  if (!packPath) return { textures: 0, animations: 0, uiTextures: 0, hud: false };
  const textures = walk(path.join(packPath, 'textures'), (name) => name.toLowerCase().endsWith('.png'), 5000);
  const ui = textures.filter((file) => {
    const relative = path.relative(packPath, file).split(path.sep).join('/').toLowerCase();
    return relative.startsWith('textures/ui/') || relative.startsWith('textures/gui/');
  });
  const hud = ui.some((file) => /cross_?hair|hotbar|hud|hearts|hunger/i.test(path.basename(file)));
  return {
    textures: textures.length,
    animations: walk(path.join(packPath, 'animations'), (name) => name.endsWith('.animation.json'), 1000).length,
    uiTextures: ui.length,
    hud
  };
}

export function listPacks(root: string | null): PackSummary[] {
  if (!root) return [];
  const enabled: Record<PackKind, Map<string, string[]>> = { resource: new Map(), behavior: new Map() };
  for (const world of listWorlds(root)) {
    for (const kind of ['resource', 'behavior'] as PackKind[]) {
      for (const ref of world[kind]) {
        const hits = enabled[kind].get(ref.uuid) ?? [];
        hits.push(world.id);
        enabled[kind].set(ref.uuid, hits);
      }
    }
  }

  const out: PackSummary[] = [];
  for (const kind of ['resource', 'behavior'] as PackKind[]) {
    const base = path.join(root, PACK_DIRS[kind]);
    if (!isDir(base)) continue;
    for (const entry of listDirs(base)) {
      const folderPath = path.join(base, entry.name);
      const packPath = manifestPathFor(folderPath);
      const manifest = readBedrockManifest(packPath ?? folderPath);
      const id = manifest.ok ? manifest.id || entry.name : entry.name;
      out.push({
        kind,
        id,
        folder: entry.name,
        path: packPath ?? folderPath,
        name: manifest.ok ? manifest.name || entry.name : entry.name,
        version: manifest.version,
        description: manifest.teaser ?? '',
        sizeBytes: folderSizeBytes(folderPath),
        valid: manifest.ok,
        error: manifest.error,
        enabledIn: enabled[kind].get(id) ?? [],
        ...contentCounts(packPath)
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function listTextures(root: string | null, limit = 300): TextureEntry[] {
  const out: TextureEntry[] = [];
  for (const pack of listPacks(root).filter((item) => item.kind === 'resource')) {
    const files = walk(path.join(pack.path, 'textures'), (name) => name.toLowerCase().endsWith('.png'), limit);
    for (const file of files) {
      const size = pngSize(file);
      out.push({
        pack: pack.name,
        path: file,
        relative: path.relative(pack.path, file).split(path.sep).join('/'),
        bytes: (() => {
          try {
            return fs.statSync(file).size;
          } catch {
            return 0;
          }
        })(),
        ...size
      });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export function listAnimations(root: string | null, limit = 200): AnimationEntry[] {
  const out: AnimationEntry[] = [];
  for (const pack of listPacks(root).filter((item) => item.kind === 'resource')) {
    const files = walk(path.join(pack.path, 'animations'), (name) => name.endsWith('.animation.json'), limit);
    for (const file of files) {
      const json = readJson(file) as Record<string, unknown> | null;
      const animations = json && typeof json.animations === 'object' ? (json.animations as Record<string, unknown>) : null;
      const entries = animations ? Object.entries(animations) : [];
      const plain = entries.length === 0 ? [{ name: path.basename(file), body: {} as Record<string, unknown> }] : [];
      const list = entries.map(([name, body]) => ({
        name,
        body: (body && typeof body === 'object' ? (body as Record<string, unknown>) : {}) as Record<string, unknown>
      }));
      for (const item of [...list, ...plain]) {
        out.push({
          pack: pack.name,
          file: path.basename(file),
          name: item.name,
          length: typeof item.body.animation_length === 'number' ? item.body.animation_length : 0,
          loop: item.body.loop === true ? 'loop' : item.body.loop === 'hold_on_last_frame' ? 'hold' : 'once'
        });
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ backups

function backupFolder(root: string): string {
  return path.join(root, BACKUP_DIR);
}

/** World ids that have at least one backup, read from the backup file names. */
function backupNames(root: string | null): string[] {
  if (!root) return [];
  const dir = backupFolder(root);
  if (!isDir(dir)) return [];
  const names: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.zip')) continue;
    const id = entry.name.replace(/\.zip$/, '').replace(/-\d{8}-\d{6}$/, '');
    if (id) names.push(id);
  }
  return names;
}

export function listBackups(root: string | null): BackupSummary[] {
  if (!root) return [];
  const dir = backupFolder(root);
  if (!isDir(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.zip'))
    .map((entry) => {
      const full = path.join(dir, entry.name);
      return {
        file: full,
        name: entry.name,
        sizeBytes: (() => {
          try {
            return fs.statSync(full).size;
          } catch {
            return 0;
          }
        })(),
        created: modifiedOf(full)
      };
    })
    .sort((a, b) => b.created - a.created);
}

function stamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

/** Zips one world folder (or the whole pack folders) into infinity-backups. */
export function createBackup(
  root: string | null,
  worldId: string | 'packs'
): { ok: boolean; backup: BackupSummary | null; error: string | null } {
  if (!root) return { ok: false, backup: null, error: 'No Bedrock data folder.' };
  const dir = backupFolder(root);
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    return { ok: false, backup: null, error: (err as Error).message };
  }
  const zip = new AdmZip();
  try {
    if (worldId === 'packs') {
      for (const kind of ['resource', 'behavior'] as PackKind[]) {
        const base = path.join(root, PACK_DIRS[kind]);
        if (isDir(base)) zip.addLocalFolder(base, PACK_DIRS[kind]);
      }
    } else {
      const source = path.join(root, 'minecraftWorlds', worldId);
      if (!isDir(source)) return { ok: false, backup: null, error: `World not found: ${worldId}` };
      zip.addLocalFolder(source);
    }
    const name = `${worldId}-${stamp()}.zip`;
    const target = path.join(dir, name);
    zip.writeZip(target);
    const written = listBackups(root).find((item) => item.name === name) ?? null;
    return { ok: true, backup: written, error: null };
  } catch (err) {
    return { ok: false, backup: null, error: (err as Error).message };
  }
}

/**
 * Extracts a backup into a new world folder. It never overwrites the world it came from: a
 * restore that clobbered the current save would be worse than the corruption it is recovering.
 */
export function restoreBackup(
  root: string | null,
  file: string
): { ok: boolean; worldId: string | null; error: string | null } {
  if (!root) return { ok: false, worldId: null, error: 'No Bedrock data folder.' };
  const dir = backupFolder(root);
  if (!path.resolve(file).startsWith(path.resolve(dir))) {
    return { ok: false, worldId: null, error: 'That file is not in the backup folder.' };
  }
  if (!isFile(file)) return { ok: false, worldId: null, error: 'That backup no longer exists.' };
  const base = path.basename(file, '.zip');
  const worldId = `${base.replace(/-\d{8}-\d{6}$/, '')}-restored-${stamp()}`;
  const target = path.join(root, 'minecraftWorlds', worldId);
  try {
    new AdmZip(file).extractAllTo(target, true);
    return { ok: true, worldId, error: null };
  } catch (err) {
    return { ok: false, worldId: null, error: (err as Error).message };
  }
}

export function deleteBackup(root: string | null, file: string): { ok: boolean; error: string | null } {
  if (!root) return { ok: false, error: 'No Bedrock data folder.' };
  const dir = backupFolder(root);
  if (!path.resolve(file).startsWith(path.resolve(dir))) {
    return { ok: false, error: 'That file is not in the backup folder.' };
  }
  try {
    fs.unlinkSync(file);
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** Deletes a world folder by moving it into the backup folder instead of erasing it. */
export function deleteWorld(root: string | null, worldId: string): { ok: boolean; backup: string | null; error: string | null } {
  const created = createBackup(root, worldId);
  if (!created.ok) return { ok: false, backup: null, error: created.error };
  const target = path.join(root as string, 'minecraftWorlds', worldId);
  try {
    fs.rmSync(target, { recursive: true, force: true });
    return { ok: true, backup: created.backup?.file ?? null, error: null };
  } catch (err) {
    return { ok: false, backup: created.backup?.file ?? null, error: (err as Error).message };
  }
}

// ---------------------------------------------------------------- options

/**
 * Performance presets. Only keys already present in this build's options.txt are written, so a
 * preset never invents a setting the game does not read.
 */
export const PERFORMANCE_PRESETS: Record<string, Record<string, string>> = {
  'Extreme Low': {
    'gfx_viewdistance': '4',
    'gfx_fancyskies': '0',
    'gfx_particleeffectslevel': '0',
    'gfx_texfiltering': '0',
    'gfx_msaa': '0',
    'gfx_vsync': '0'
  },
  Low: {
    'gfx_viewdistance': '8',
    'gfx_fancyskies': '1',
    'gfx_particleeffectslevel': '1',
    'gfx_texfiltering': '1',
    'gfx_msaa': '0',
    'gfx_vsync': '0'
  },
  Balanced: {
    'gfx_viewdistance': '12',
    'gfx_fancyskies': '1',
    'gfx_particleeffectslevel': '2',
    'gfx_texfiltering': '1',
    'gfx_msaa': '1',
    'gfx_vsync': '1'
  },
  Visual: {
    'gfx_viewdistance': '20',
    'gfx_fancyskies': '1',
    'gfx_particleeffectslevel': '2',
    'gfx_texfiltering': '2',
    'gfx_msaa': '2',
    'gfx_vsync': '1'
  }
};

export function optionsFile(root: string | null): string | null {
  return root ? path.join(root, 'minecraftpe', 'options.txt') : null;
}

export function readOptions(root: string | null): BedrockOptionFile {
  const file = optionsFile(root);
  if (!file) return { available: false, path: '', values: {}, error: 'No Bedrock data folder.' };
  if (!isFile(file)) {
    return {
      available: false,
      path: file,
      values: {},
      error: 'Bedrock has not written its options.txt yet - start the game once, then reload.'
    };
  }
  const values: Record<string, string> = {};
  for (const line of readText(file).split(/\r?\n/)) {
    const at = line.indexOf(':');
    if (at <= 0) continue;
    values[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return { available: true, path: file, values, error: null };
}

/** Writes a set of option values, keeping a copy of the original next to it. */
export function applyOptions(root: string | null, patch: Record<string, string>): OptionWriteResult {
  const file = optionsFile(root);
  if (!file || !isFile(file)) {
    return { ok: false, changed: [], skipped: Object.keys(patch), backup: null, error: 'options.txt was not found.' };
  }
  const original = readText(file);
  const changed: string[] = [];
  const skipped: string[] = [];
  const lines = original.split(/\r?\n/).map((line) => {
    const at = line.indexOf(':');
    if (at <= 0) return line;
    const key = line.slice(0, at).trim();
    if (!(key in patch)) return line;
    changed.push(key);
    return `${key}:${patch[key]}`;
  });
  for (const key of Object.keys(patch)) {
    if (!changed.includes(key)) skipped.push(key);
  }
  if (changed.length === 0) {
    return { ok: true, changed, skipped, backup: null, error: null };
  }
  const backup = `${file}.infinity-backup`;
  try {
    fs.writeFileSync(backup, original, 'utf8');
    fs.writeFileSync(file, lines.join('\n'), 'utf8');
    return { ok: true, changed, skipped, backup, error: null };
  } catch (err) {
    return { ok: false, changed: [], skipped, backup: null, error: (err as Error).message };
  }
}

// ---------------------------------------------------------------- profiles

function profilesPath(dataDir: string): string {
  return path.join(dataDir, PROFILES_FILE);
}

export function readProfiles(dataDir: string): BedrockProfile[] {
  const value = readJson(profilesPath(dataDir));
  if (!Array.isArray(value)) return [];
  return value
    .map((raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const entry = raw as Record<string, unknown>;
      const name = typeof entry.name === 'string' ? entry.name : '';
      if (!name) return null;
      const packs = (input: unknown): PackRef[] =>
        Array.isArray(input) ? input.map(toPackRef).filter((ref): ref is PackRef => ref !== null) : [];
      return {
        name,
        performance: typeof entry.performance === 'string' ? entry.performance : '',
        resource: packs(entry.resource),
        behavior: packs(entry.behavior),
        created: typeof entry.created === 'number' ? entry.created : 0
      };
    })
    .filter((entry): entry is BedrockProfile => entry !== null);
}

export function saveProfile(dataDir: string, profile: BedrockProfile): { ok: boolean; profiles: BedrockProfile[]; error: string | null } {
  const name = profile.name.trim();
  if (!name) return { ok: false, profiles: readProfiles(dataDir), error: 'A profile needs a name.' };
  const next = readProfiles(dataDir).filter((entry) => entry.name !== name);
  next.push({ ...profile, name, created: profile.created || Date.now() });
  try {
    writeJson(profilesPath(dataDir), next);
    return { ok: true, profiles: next, error: null };
  } catch (err) {
    return { ok: false, profiles: readProfiles(dataDir), error: (err as Error).message };
  }
}

export function deleteProfile(dataDir: string, name: string): { ok: boolean; profiles: BedrockProfile[] } {
  const next = readProfiles(dataDir).filter((entry) => entry.name !== name);
  writeJson(profilesPath(dataDir), next);
  return { ok: true, profiles: next };
}

/** Copies a profile onto a world: both pack lists, plus the performance preset. */
export function applyProfile(
  root: string | null,
  dataDir: string,
  worldId: string,
  name: string
): { ok: boolean; applied: { resource: number; behavior: number; options: string[] }; error: string | null } {
  const profile = readProfiles(dataDir).find((entry) => entry.name === name);
  if (!profile) return { ok: false, applied: { resource: 0, behavior: 0, options: [] }, error: 'That profile is gone.' };
  if (!root) return { ok: false, applied: { resource: 0, behavior: 0, options: [] }, error: 'No Bedrock data folder.' };
  const dir = path.join(root, 'minecraftWorlds', worldId);
  if (!isDir(dir)) return { ok: false, applied: { resource: 0, behavior: 0, options: [] }, error: `World not found: ${worldId}` };
  try {
    writeJson(path.join(dir, 'world_resource_packs.json'), toWorldJson(profile.resource));
    writeJson(path.join(dir, 'world_behavior_packs.json'), toWorldJson(profile.behavior));
  } catch (err) {
    return { ok: false, applied: { resource: 0, behavior: 0, options: [] }, error: (err as Error).message };
  }
  const preset = PERFORMANCE_PRESETS[profile.performance];
  const options = preset ? applyOptions(root, preset) : null;
  return {
    ok: true,
    applied: {
      resource: profile.resource.length,
      behavior: profile.behavior.length,
      options: options ? options.changed : []
    },
    error: options && !options.ok ? options.error : null
  };
}

// ------------------------------------------------------------- diagnostics

export function diagnose(root: string | null, dataDir: string): Diagnostics {
  const issues: DiagnosticIssue[] = [];
  if (!root) {
    return {
      issues: [{ level: 'error', area: 'Data folder', message: 'No Minecraft Bedrock data folder was found.' }],
      counts: { worlds: 0, resourcePacks: 0, behaviorPacks: 0, textures: 0, animations: 0, backups: 0 },
      text: 'Infinity Bedrock diagnostics\nNo data folder found.\n'
    };
  }

  const worlds = listWorlds(root);
  const packs = listPacks(root);
  const textures = listTextures(root, 1000);
  const animations = listAnimations(root, 1000);
  const backups = listBackups(root);
  const options = readOptions(root);

  if (!isDir(root)) issues.push({ level: 'error', area: 'Data folder', message: `The data folder does not exist: ${root}` });
  if (worlds.length === 0) issues.push({ level: 'warn', area: 'Worlds', message: 'minecraftWorlds has no world folders.' });
  if (packs.length === 0) issues.push({ level: 'info', area: 'Packs', message: 'No resource or behavior packs are installed.' });
  if (!options.available) {
    issues.push({ level: 'info', area: 'Options', message: options.error ?? 'options.txt is not readable.' });
  }

  const seen = new Map<string, string>();
  for (const pack of packs) {
    if (!pack.valid) {
      issues.push({ level: 'error', area: 'Packs', message: `${pack.folder}: ${pack.error ?? 'invalid manifest.json'}` });
      continue;
    }
    const previous = seen.get(pack.id);
    if (previous) {
      issues.push({
        level: 'warn',
        area: 'Packs',
        message: `Duplicate pack UUID ${pack.id} in "${previous}" and "${pack.folder}" - keep one.`
      });
    } else {
      seen.set(pack.id, pack.folder);
    }
  }

  const byId = new Map(packs.map((pack) => [pack.id, pack]));
  for (const world of worlds) {
    for (const kind of ['resource', 'behavior'] as PackKind[]) {
      for (const ref of world[kind]) {
        if (!byId.has(ref.uuid)) {
          issues.push({
            level: 'warn',
            area: 'Worlds',
            message: `${world.name} uses a ${kind} pack that is not installed: ${ref.uuid}`
          });
        }
      }
    }
  }

  const counts = {
    worlds: worlds.length,
    resourcePacks: packs.filter((pack) => pack.kind === 'resource').length,
    behaviorPacks: packs.filter((pack) => pack.kind === 'behavior').length,
    textures: textures.length,
    animations: animations.length,
    backups: backups.length
  };

  const text = [
    'Infinity Bedrock diagnostics',
    `Data folder: ${root}`,
    `Profiles file: ${profilesPath(dataDir)}`,
    `Worlds: ${counts.worlds}`,
    `Resource packs: ${counts.resourcePacks}  Behavior packs: ${counts.behaviorPacks}`,
    `Textures: ${counts.textures}  Animations: ${counts.animations}`,
    `Backups: ${counts.backups}`,
    `options.txt: ${options.path || 'not found'} (${Object.keys(options.values).length} keys)`,
    '',
    issues.length === 0
      ? 'No problems found.'
      : issues.map((issue) => `[${issue.level}] ${issue.area}: ${issue.message}`).join('\n')
  ].join('\n');

  return { issues, counts, text };
}

// ---------------------------------------------------------------- dispatch

export interface WorkspaceRequest {
  action: string;
  root: string | null;
  dataDir: string;
  worldId?: string;
  kind?: PackKind;
  packId?: string;
  version?: number[];
  enabled?: boolean;
  file?: string;
  preset?: string;
  values?: Record<string, string>;
  profile?: BedrockProfile;
  name?: string;
  limit?: number;
}

/** One entry point for every workspace action, so the IPC layer stays a single handler. */
export function runWorkspace(request: WorkspaceRequest): unknown {
  const { root, dataDir } = request;
  switch (request.action) {
    case 'worlds':
      return listWorlds(root);
    case 'packs':
      return listPacks(root);
    case 'textures':
      return listTextures(root, request.limit ?? 300);
    case 'animations':
      return listAnimations(root, request.limit ?? 200);
    case 'backups':
      return listBackups(root);
    case 'backup':
      return createBackup(root, (request.name as string) || request.worldId || 'packs');
    case 'restore':
      return restoreBackup(root, request.file ?? '');
    case 'delete-backup':
      return deleteBackup(root, request.file ?? '');
    case 'delete-world':
      return deleteWorld(root, request.worldId ?? '');
    case 'set-pack':
      return setWorldPack(
        root,
        request.worldId ?? '',
        request.kind ?? 'resource',
        { uuid: request.packId ?? '', version: request.version ?? [1, 0, 0] },
        request.enabled !== false
      );
    case 'options':
      return readOptions(root);
    case 'presets':
      return { names: Object.keys(PERFORMANCE_PRESETS), presets: PERFORMANCE_PRESETS };
    case 'apply-options':
      return applyOptions(root, request.values ?? {});
    case 'profiles':
      return readProfiles(dataDir);
    case 'save-profile':
      return request.profile
        ? saveProfile(dataDir, request.profile)
        : { ok: false, profiles: readProfiles(dataDir), error: 'No profile was sent.' };
    case 'delete-profile':
      return deleteProfile(dataDir, request.name ?? '');
    case 'apply-profile':
      return applyProfile(root, dataDir, request.worldId ?? '', request.name ?? '');
    case 'diagnose':
      return diagnose(root, dataDir);
    case 'paths':
      return {
        root: root ?? '',
        worlds: root ? path.join(root, 'minecraftWorlds') : '',
        resources: root ? path.join(root, PACK_DIRS.resource) : '',
        behaviors: root ? path.join(root, PACK_DIRS.behavior) : '',
        backups: root ? backupFolder(root) : '',
        options: optionsFile(root) ?? '',
        profiles: profilesPath(dataDir)
      };
    default:
      return { error: `Unknown Bedrock workspace action: ${request.action}` };
  }
}
