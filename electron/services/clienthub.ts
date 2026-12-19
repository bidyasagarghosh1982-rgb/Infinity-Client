import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fetchJson, USER_AGENT } from '../http';
import { getState, instanceDir, dataDir, type Instance } from '../store';
import { downloadTo, loaderIdsFor, removeOtherCopies } from './modrinth';
import * as skins from './skins';

/**
 * Everything the Infinity Client page needs beyond launching: the mod folder, screenshots, mod
 * updates, a friends list, voice preferences and hosting a singleplayer world.
 *
 * Each part reads real files or real APIs. Nothing here keeps a second copy of the launcher state:
 * mods are the jars in the instance, screenshots are the PNGs the game wrote, updates come from
 * Modrinth's hash endpoint, friends and voice preferences are small JSON files in the data folder.
 */

const MODRINTH = 'https://api.modrinth.com/v2';

function instanceById(id: string): Instance {
  const instance = getState().instances.find((entry) => entry.id === id);
  if (!instance) throw new Error('That instance no longer exists');
  return instance;
}

function readJsonFile<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

const sha1Of = (file: string) =>
  createHash('sha1').update(fs.readFileSync(file)).digest('hex');

// --------------------------------------------------------------------- mods

export interface ModRow {
  file: string;
  name: string;
  size: number;
  enabled: boolean;
  sha1: string;
}

const MOD_EXT = /\.jar(\.disabled)?$/i;

export function listMods(instanceId: string): { dir: string; mods: ModRow[] } {
  const dir = path.join(instanceDir(instanceById(instanceId)), 'mods');
  fs.mkdirSync(dir, { recursive: true });
  const mods: ModRow[] = [];
  for (const name of fs.readdirSync(dir)) {
    if (!MOD_EXT.test(name)) continue;
    const full = path.join(dir, name);
    if (!fs.statSync(full).isFile()) continue;
    mods.push({
      file: name,
      name: name.replace(/\.jar(\.disabled)?$/i, '').replace(/[-_]/g, ' '),
      size: fs.statSync(full).size,
      enabled: !name.toLowerCase().endsWith('.disabled'),
      sha1: sha1Of(full)
    });
  }
  return { dir, mods: mods.sort((a, b) => a.name.localeCompare(b.name)) };
}

/** Renames between `x.jar` and `x.jar.disabled` — how Minecraft itself understands a disabled mod. */
export function toggleMod(instanceId: string, file: string): ModRow[] {
  const { dir } = listMods(instanceId);
  const safe = path.basename(String(file || ''));
  const full = path.join(dir, safe);
  if (!fs.existsSync(full)) throw new Error(`${safe} is no longer in the mods folder`);
  const target = safe.toLowerCase().endsWith('.disabled') ? full.replace(/\.disabled$/i, '') : `${full}.disabled`;
  if (fs.existsSync(target)) throw new Error(`${path.basename(target)} already exists`);
  fs.renameSync(full, target);
  return listMods(instanceId).mods;
}

export function deleteMod(instanceId: string, file: string) {
  const { dir } = listMods(instanceId);
  const full = path.join(dir, path.basename(String(file || '')));
  if (!fs.existsSync(full)) throw new Error('That file is already gone');
  fs.unlinkSync(full);
  return listMods(instanceId).mods;
}

// ----------------------------------------------------------------- updates

export interface UpdateRow {
  file: string;
  sha1: string;
  title: string;
  slug: string;
  iconUrl: string | null;
  currentVersion: string;
  latestVersion: string;
  downloadUrl: string;
  fileName: string;
  size: number;
}

export interface UpdateReport {
  rows: UpdateRow[];
  scanned: number;
  unknown: number;
  note: string;
}

interface ModrinthVersion {
  id: string;
  project_id: string;
  version_number: string;
  files: { url: string; filename: string; primary: boolean; size: number }[];
}

/**
 * Modrinth can answer "what is the newest compatible build for these hashes" in one POST, which is
 * exactly an update check. Files it does not host come back missing and are reported as unknown.
 */
export async function checkUpdates(instanceId: string): Promise<UpdateReport> {
  const instance = instanceById(instanceId);
  const { mods } = listMods(instanceId);
  const enabled = mods.filter((mod) => mod.enabled && mod.file.toLowerCase().endsWith('.jar'));
  if (enabled.length === 0) {
    return { rows: [], scanned: 0, unknown: 0, note: 'No enabled mods to check yet.' };
  }
  const hashes = enabled.map((mod) => mod.sha1);
  const versions = await fetchJson<Record<string, ModrinthVersion>>(`${MODRINTH}/version_files/update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
    body: JSON.stringify({
      hashes,
      algorithm: 'sha1',
      loaders: loaderIdsFor(instance.loader),
      game_versions: [instance.mcVersion]
    })
  });
  const map = versions || {};
  const outdated = enabled.filter((mod) => {
    const latest = map[mod.sha1];
    return !!latest && latest.files?.length > 0;
  });
  if (outdated.length === 0) {
    return { rows: [], scanned: enabled.length, unknown: enabled.length, note: 'Every mod Modrinth knows about is current.' };
  }
  const projectIds = [...new Set(outdated.map((mod) => map[mod.sha1].project_id))];
  const projects = await fetchJson<{ id: string; title: string; slug: string; icon_url: string | null }[]>(
    `${MODRINTH}/projects?ids=${encodeURIComponent(JSON.stringify(projectIds))}`,
    { headers: { 'User-Agent': USER_AGENT } }
  ).catch(() => []);
  const byId = new Map((projects || []).map((project) => [project.id, project]));

  const rows: UpdateRow[] = [];
  for (const mod of outdated) {
    const latest = map[mod.sha1];
    const file = latest.files.find((entry) => entry.primary) || latest.files[0];
    const project = byId.get(latest.project_id);
    rows.push({
      file: mod.file,
      sha1: mod.sha1,
      title: project?.title || mod.name,
      slug: project?.slug || latest.project_id,
      iconUrl: project?.icon_url || null,
      currentVersion: mod.name,
      latestVersion: latest.version_number,
      downloadUrl: file.url,
      fileName: file.filename,
      size: file.size || 0
    });
  }
  return {
    rows,
    scanned: enabled.length,
    unknown: enabled.length - outdated.length,
    note: rows.length ? '' : 'No newer build is available for your version and loader.'
  };
}

/** Downloads one update and retires the old jar. Returns the new file name. */
export async function applyUpdate(instanceId: string, downloadUrl: string, fileName: string): Promise<string> {
  if (!/^https:\/\/cdn\.modrinth\.com\//.test(String(downloadUrl || ''))) {
    throw new Error('That update is not a Modrinth CDN file');
  }
  const instance = instanceById(instanceId);
  const dir = path.join(instanceDir(instance), 'mods');
  fs.mkdirSync(dir, { recursive: true });
  const safe = path.basename(String(fileName || '')).replace(/[^\w.\-+ ]/g, '_');
  if (!safe.toLowerCase().endsWith('.jar')) throw new Error('That update is not a jar');
  const dest = path.join(dir, safe);
  await downloadTo(downloadUrl, dest);
  removeOtherCopies(dir, dest);
  return safe;
}

// ------------------------------------------------------------- screenshots

export interface ScreenshotRow {
  file: string;
  at: number;
  size: number;
  width?: number;
  height?: number;
}

function pngSize(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 24) return null;
  if (buffer[0] !== 0x89 || buffer.toString('ascii', 1, 4) !== 'PNG') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

export function listScreenshots(instanceId: string): ScreenshotRow[] {
  const dir = path.join(instanceDir(instanceById(instanceId)), 'screenshots');
  if (!fs.existsSync(dir)) return [];
  const rows: ScreenshotRow[] = [];
  for (const name of fs.readdirSync(dir)) {
    if (!/\.(png|jpe?g)$/i.test(name)) continue;
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (!stat.isFile()) continue;
    const dims = /\.png$/i.test(name) ? pngSize(fs.readFileSync(full).subarray(0, 64)) : null;
    rows.push({ file: name, at: stat.mtimeMs, size: stat.size, width: dims?.width, height: dims?.height });
  }
  return rows.sort((a, b) => b.at - a.at);
}

/** The picture itself, as a data URL, for the editor canvas. */
export function screenshotData(instanceId: string, file: string): { dataUrl: string; mime: string } {
  const dir = path.join(instanceDir(instanceById(instanceId)), 'screenshots');
  const full = path.join(dir, path.basename(String(file || '')));
  if (!fs.existsSync(full)) throw new Error('That screenshot is gone');
  const buffer = fs.readFileSync(full);
  const mime = /\.jpe?g$/i.test(full) ? 'image/jpeg' : 'image/png';
  return { dataUrl: `data:${mime};base64,${buffer.toString('base64')}`, mime };
}

export function saveScreenshot(instanceId: string, input: { dataUrl: string; fileName?: string }): ScreenshotRow[] {
  const raw = String(input?.dataUrl || '');
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(raw);
  if (!match) throw new Error('The editor must save a PNG');
  const dir = path.join(instanceDir(instanceById(instanceId)), 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const base = path.basename(String(input.fileName || `infinity-${Date.now()}.png`)).replace(/[^\w.\-]/g, '_');
  const name = /\.png$/i.test(base) ? base : `${base}.png`;
  fs.writeFileSync(path.join(dir, name), Buffer.from(match[1], 'base64'));
  return listScreenshots(instanceId);
}

export function deleteScreenshot(instanceId: string, file: string): ScreenshotRow[] {
  const dir = path.join(instanceDir(instanceById(instanceId)), 'screenshots');
  const full = path.join(dir, path.basename(String(file || '')));
  if (!fs.existsSync(full)) throw new Error('That screenshot is already gone');
  fs.unlinkSync(full);
  return listScreenshots(instanceId);
}

export function screenshotsFolder(instanceId: string): string {
  const dir = path.join(instanceDir(instanceById(instanceId)), 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// ----------------------------------------------------------------- friends

export interface Friend {
  id: string;
  name: string;
  uuid: string;
  note: string;
  added: number;
}

const friendsFile = () => path.join(dataDir(), 'friends.json');

export function listFriends(): Friend[] {
  return readJsonFile<Friend[]>(friendsFile(), []).filter((entry) => !!entry?.uuid);
}

/** A friend is a real Minecraft profile: the name is resolved to a UUID before it is stored. */
export async function addFriend(input: { name: string; note?: string }): Promise<Friend[]> {
  const name = String(input?.name || '').trim();
  if (!name) throw new Error('Type a Minecraft username');
  const profile = await skins.lookupProfile(name);
  const friends = listFriends();
  if (friends.some((friend) => friend.uuid === profile.uuid)) {
    throw new Error(`${profile.name} is already on your list`);
  }
  const next: Friend[] = [
    ...friends,
    { id: profile.uuid, name: profile.name, uuid: profile.uuid, note: String(input.note || '').trim(), added: Date.now() }
  ];
  writeJsonFile(friendsFile(), next);
  return next;
}

export function updateFriend(id: string, note: string): Friend[] {
  const next = listFriends().map((friend) => (friend.id === id ? { ...friend, note: String(note || '').slice(0, 120) } : friend));
  writeJsonFile(friendsFile(), next);
  return next;
}

export function removeFriend(id: string): Friend[] {
  const next = listFriends().filter((friend) => friend.id !== id);
  writeJsonFile(friendsFile(), next);
  return next;
}

export function exportFriends(): { text: string; count: number } {
  const friends = listFriends();
  return {
    text: friends.map((friend) => `${friend.name}${friend.note ? ` | ${friend.note}` : ''}`).join('\n'),
    count: friends.length
  };
}

// ------------------------------------------------------------------- voice

export interface VoicePrefs {
  inputDeviceId: string;
  outputDeviceId: string;
  gain: number;
  pushToTalk: boolean;
  muted: boolean;
  echoCancellation: boolean;
}

const voiceFile = () => path.join(dataDir(), 'voice.json');

const DEFAULT_VOICE: VoicePrefs = {
  inputDeviceId: '',
  outputDeviceId: '',
  gain: 1,
  pushToTalk: true,
  muted: false,
  echoCancellation: true
};

export function voicePrefs(): VoicePrefs {
  return { ...DEFAULT_VOICE, ...readJsonFile<Partial<VoicePrefs>>(voiceFile(), {}) };
}

export function setVoicePrefs(patch: Partial<VoicePrefs>): VoicePrefs {
  const next: VoicePrefs = {
    ...voicePrefs(),
    ...patch,
    gain: Math.max(0, Math.min(2, Number(patch.gain ?? voicePrefs().gain) || 0))
  };
  writeJsonFile(voiceFile(), next);
  return next;
}

// ----------------------------------------------------------- hosted worlds

export interface WorldRow {
  name: string;
  path: string;
  sizeMb: number;
  lastPlayed: number;
}

function folderSize(dir: string): number {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += folderSize(full);
    else if (entry.isFile()) total += fs.statSync(full).size;
  }
  return total;
}

export function listWorlds(instanceId: string): WorldRow[] {
  const dir = path.join(instanceDir(instanceById(instanceId)), 'saves');
  if (!fs.existsSync(dir)) return [];
  const rows: WorldRow[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const levelDat = path.join(dir, entry.name, 'level.dat');
    if (!fs.existsSync(levelDat)) continue;
    rows.push({
      name: entry.name,
      path: path.join(dir, entry.name),
      sizeMb: Math.round((folderSize(path.join(dir, entry.name)) / 1024 / 1024) * 10) / 10,
      lastPlayed: fs.statSync(levelDat).mtimeMs
    });
  }
  return rows.sort((a, b) => b.lastPlayed - a.lastPlayed);
}

/** Copies a singleplayer world into a fresh server folder and starts it. */
export async function hostWorld(input: {
  instanceId: string;
  world: string;
  name?: string;
  port?: number;
  memoryMb?: number;
  onlineMode?: boolean;
  seed?: string;
}): Promise<{ serverId: string; name: string; port: number; world: string }> {
  const instance = instanceById(input.instanceId);
  const source = path.join(instanceDir(instance), 'saves', path.basename(String(input.world || '')));
  if (!fs.existsSync(path.join(source, 'level.dat'))) throw new Error('That world no longer exists');

  const serverhost = await import('./serverhost');
  const entry = await serverhost.createServer({
    name: String(input.name || '').trim() || `${path.basename(source)} (hosted)`,
    mcVersion: instance.mcVersion,
    software: 'vanilla',
    port: input.port,
    memoryMb: input.memoryMb || instance.memoryMb,
    onlineMode: input.onlineMode !== false,
    motd: `${instance.name} — hosted from Infinity`,
    maxPlayers: 10
  });

  const dir = serverhost.serverDir(entry.id);
  const target = path.join(dir, 'world');
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(source, target, { recursive: true });

  // Point the server at the copied folder instead of generating a brand new world.
  const propertiesFile = path.join(dir, 'server.properties');
  const existing = fs.existsSync(propertiesFile) ? fs.readFileSync(propertiesFile, 'utf8') : '';
  const lines = existing
    .split(/\r?\n/)
    .filter((line) => line && !/^level-name=/.test(line) && !/^level-seed=/.test(line));
  lines.push('level-name=world');
  if (input.seed) lines.push(`level-seed=${String(input.seed).replace(/\s/g, '')}`);
  fs.writeFileSync(propertiesFile, `${lines.join('\n')}\n`);

  await serverhost.startServer(entry.id);
  return { serverId: entry.id, name: entry.name, port: entry.port, world: path.basename(source) };
}
