import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { USER_AGENT, fetchJson } from '../http';
import { getState, type Instance, type Loader } from '../store';

const BASE = 'https://api.modrinth.com/v2';

export type ProjectType = 'mod' | 'resourcepack' | 'shader' | 'modpack' | 'plugin' | 'datapack';

export interface ModrinthHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  categories: string[];
  display_categories?: string[];
  versions: string[];
  downloads: number;
  follows: number;
  icon_url: string | null;
  project_type: string;
  date_modified: string;
}

export interface ModrinthVersion {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  version_type: string;
  game_versions: string[];
  loaders: string[];
  date_published: string;
  downloads: number;
  files: { url: string; filename: string; primary: boolean; size: number; hashes: { sha1: string } }[];
  dependencies: { project_id: string | null; version_id: string | null; dependency_type: string }[];
}

function facetsFor(opts: { type?: ProjectType; loader?: string; gameVersion?: string }): string {
  const groups: string[][] = [];
  if (opts.type) groups.push([`project_type:${opts.type}`]);
  if (opts.loader && opts.loader !== 'vanilla') groups.push([`categories:${opts.loader}`]);
  if (opts.gameVersion) groups.push([`versions:${opts.gameVersion}`]);
  return JSON.stringify(groups);
}

export async function searchProjects(opts: {
  query: string;
  type?: ProjectType;
  loader?: string;
  gameVersion?: string;
  index?: string;
  offset?: number;
  limit?: number;
}) {
  const params = new URLSearchParams({
    query: opts.query || '',
    limit: String(opts.limit ?? 24),
    offset: String(opts.offset ?? 0),
    index: opts.index || 'relevance'
  });
  const facets = facetsFor(opts);
  if (facets !== '[]') params.set('facets', facets);
  const data = await fetchJson<{ hits: ModrinthHit[]; total_hits: number }>(`${BASE}/search?${params.toString()}`);
  return data;
}

export async function getProject(slugOrId: string) {
  return fetchJson<any>(`${BASE}/project/${encodeURIComponent(slugOrId)}`);
}

export async function getProjectVersions(
  slugOrId: string,
  opts: { loaders?: string[]; gameVersions?: string[] } = {}
): Promise<ModrinthVersion[]> {
  const params = new URLSearchParams({ include_changelog: 'false' });
  if (opts.loaders?.length) params.set('loaders', JSON.stringify(opts.loaders));
  if (opts.gameVersions?.length) params.set('game_versions', JSON.stringify(opts.gameVersions));
  return fetchJson<ModrinthVersion[]>(`${BASE}/project/${encodeURIComponent(slugOrId)}/version?${params.toString()}`);
}

/** The mod id inside a jar's fabric.mod.json, used to spot two copies of the same mod. */
function modIdOf(file: string): string | null {
  try {
    const entry = new AdmZip(file).getEntry('fabric.mod.json');
    if (!entry) return null;
    const json = JSON.parse(entry.getData().toString('utf8'));
    return typeof json.id === 'string' ? json.id : null;
  } catch {
    return null;
  }
}

/**
 * Two builds of the same mod in mods/ stop the game from loading, so installing a new file removes
 * the copies it replaces.
 */
export function removeOtherCopies(folder: string, keep: string): void {
  const id = modIdOf(keep);
  if (!id) return;
  let files: string[] = [];
  try {
    files = fs.readdirSync(folder);
  } catch {
    return;
  }
  for (const name of files) {
    if (!name.toLowerCase().endsWith('.jar')) continue;
    const full = path.join(folder, name);
    if (path.resolve(full) === path.resolve(keep)) continue;
    if (modIdOf(full) === id) fs.rmSync(full, { force: true });
  }
}

/** Every mod id currently present in a folder. */
function installedModIds(folder: string): Set<string> {
  const ids = new Set<string>();
  let files: string[] = [];
  try {
    files = fs.readdirSync(folder);
  } catch {
    return ids;
  }
  for (const name of files) {
    if (!name.toLowerCase().endsWith('.jar')) continue;
    const id = modIdOf(path.join(folder, name));
    if (id) ids.add(id);
  }
  return ids;
}

/** Moves every jar of the given mod ids into another folder (nothing is deleted). */
function moveMods(folder: string, target: string, ids: string[]): string[] {
  let files: string[] = [];
  try {
    files = fs.readdirSync(folder);
  } catch {
    return [];
  }
  const moved: string[] = [];
  for (const name of files) {
    if (!name.toLowerCase().endsWith('.jar')) continue;
    const full = path.join(folder, name);
    const id = modIdOf(full);
    if (!id || !ids.includes(id)) continue;
    fs.mkdirSync(target, { recursive: true });
    fs.renameSync(full, path.join(target, name));
    moved.push(name);
  }
  return moved;
}

export function folderForType(type: ProjectType): string {
  switch (type) {
    case 'resourcepack':
      return 'resourcepacks';
    case 'shader':
      return 'shaderpacks';
    case 'plugin':
      return 'plugins';
    case 'datapack':
      return 'datapacks';
    case 'modpack':
      return 'modpacks';
    default:
      return 'mods';
  }
}

export function instancePath(instance: Instance, ...parts: string[]): string {
  return path.join(getState().settings.gameDir, 'instances', instance.id, ...parts);
}

export async function downloadTo(url: string, dest: string): Promise<void> {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
  if (!res.body) throw new Error('Empty response body');
  await pipeline(Readable.fromWeb(res.body as any), createWriteStream(dest));
}

export function loaderIdsFor(loader: Loader): string[] {
  switch (loader) {
    case 'fabric':
      return ['fabric'];
    case 'quilt':
      return ['quilt'];
    case 'forge':
      return ['forge'];
    case 'neoforge':
      return ['neoforge'];
    default:
      return ['fabric', 'quilt', 'forge', 'neoforge'];
  }
}

/**
 * Picks the newest version of a project compatible with the instance and downloads its primary file
 * into the right folder (mods / resourcepacks / shaderpacks / datapacks).
 */
export async function installProject(
  instance: Instance,
  slugOrId: string,
  type: ProjectType
): Promise<{ file: string; versionName: string; title: string; alreadyInstalled: boolean }> {
  const project = await getProject(slugOrId);
  const loaders = type === 'mod' || type === 'modpack' ? loaderIdsFor(instance.loader) : undefined;
  const versions = await getProjectVersions(slugOrId, {
    loaders,
    gameVersions: type === 'resourcepack' || type === 'shader' ? undefined : [instance.mcVersion]
  });
  // Stable builds first: a beta can declare incompatibilities (Sodium vs Iris) that break a launch.
  const rank = (v: ModrinthVersion) => (v.version_type === 'release' ? 0 : v.version_type === 'beta' ? 1 : 2);
  const version = versions.sort(
    (a, b) => rank(a) - rank(b) || Date.parse(b.date_published) - Date.parse(a.date_published)
  )[0];
  if (!version) {
    throw new Error(
      `${project.title} has no ${type} build for ${instance.mcVersion}${instance.loader !== 'vanilla' ? ` / ${instance.loader}` : ''}.`
    );
  }
  const file = version.files.find((f) => f.primary) || version.files[0];
  if (!file) throw new Error('This version has no downloadable file');
  const dest = instancePath(instance, folderForType(type), file.filename);
  const alreadyInstalled = fs.existsSync(dest) && (!file.size || fs.statSync(dest).size === file.size);
  if (!alreadyInstalled) await downloadTo(file.url, dest);
  removeOtherCopies(path.dirname(dest), dest);
  return {
    file: dest,
    versionName: version.version_number,
    title: project.title,
    alreadyInstalled
  };
}

export interface ModpackInstallResult {
  files: number;
  loader: Loader;
  loaderVersion?: string;
  mcVersion: string;
  skipped: string[];
}

/** Install a .mrpack: read modrinth.index.json, fetch every file, unpack overrides. */
export async function installModpack(
  instance: Instance,
  versionId: string,
  onProgress?: (current: number, total: number, label: string) => void
): Promise<ModpackInstallResult> {
  const version = await fetchJson<ModrinthVersion>(`${BASE}/version/${versionId}`);
  const file = version.files.find((f) => f.primary) || version.files[0];
  if (!file) throw new Error('Modpack version has no file');
  const tmpDir = instancePath(instance, '.infinity-tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const packFile = path.join(tmpDir, file.filename);
  await downloadTo(file.url, packFile);

  const zip = new AdmZip(packFile);
  const indexEntry = zip.getEntry('modrinth.index.json');
  if (!indexEntry) throw new Error('Not a valid Modrinth modpack (.mrpack)');
  const index = JSON.parse(indexEntry.getData().toString('utf8'));

  const deps = index.dependencies || {};
  const mcVersion: string = deps.minecraft;
  let loader: Loader = 'vanilla';
  let loaderVersion: string | undefined;
  if (deps['fabric-loader']) {
    loader = 'fabric';
    loaderVersion = deps['fabric-loader'];
  } else if (deps['quilt-loader']) {
    loader = 'quilt';
    loaderVersion = deps['quilt-loader'];
  } else if (deps['neoforge']) {
    loader = 'neoforge';
    loaderVersion = deps.neoforge;
  } else if (deps.forge) {
    loader = 'forge';
    loaderVersion = deps.forge;
  }

  const files: any[] = (index.files || []).filter((f: any) => f.env?.client !== 'unsupported');
  const skipped: string[] = [];
  let done = 0;
  for (const entry of files) {
    const downloads: string[] = entry.downloads || [];
    const rel = String(entry.path || '').replace(/\\/g, '/');
    if (!rel || rel.includes('..')) {
      skipped.push(rel || '(unknown)');
      continue;
    }
    const dest = instancePath(instance, rel);
    if (fs.existsSync(dest) && entry.fileSize && fs.statSync(dest).size === entry.fileSize) {
      done++;
      onProgress?.(done, files.length, path.basename(rel));
      continue;
    }
    let ok = false;
    for (const url of downloads) {
      try {
        await downloadTo(url, dest);
        ok = true;
        break;
      } catch {
        /* try next mirror */
      }
    }
    if (!ok) skipped.push(rel);
    done++;
    onProgress?.(done, files.length, path.basename(rel));
  }

  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    if (entry.entryName.startsWith('overrides/')) {
      const rel = entry.entryName.slice('overrides/'.length);
      if (!rel) continue;
      const dest = instancePath(instance, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, entry.getData());
    } else if (entry.entryName.startsWith('client-overrides/')) {
      const rel = entry.entryName.slice('client-overrides/'.length);
      if (!rel) continue;
      const dest = instancePath(instance, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, entry.getData());
    }
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
  return { files: files.length, loader, loaderVersion, mcVersion, skipped };
}

/** Curated performance mods per loader. */
const PERFORMANCE: Record<Loader, string[]> = {
  fabric: [
    'sodium',
    'sodium-extra',
    'lithium',
    'ferrite-core',
    'krypton',
    'modernfix',
    'entityculling',
    'immediatelyfast',
    'dynamic-fps',
    'memoryleakfix'
  ],
  // FSR Reloaded is not part of the pack: it has its own verified install path in services/fsr.ts,
  // which checks the published build against the instance's exact Minecraft version and loader.
  quilt: ['sodium', 'sodium-extra', 'lithium', 'ferrite-core', 'krypton', 'modernfix', 'entityculling', 'immediatelyfast'],
  forge: ['embeddium', 'ferritecore', 'modernfix', 'entityculling', 'canary'],
  neoforge: ['sodium', 'ferritecore', 'modernfix', 'entityculling'],
  vanilla: [],
  horizon: []
};

export async function installPerformancePack(
  instance: Instance,
  onProgress?: (current: number, total: number, label: string) => void,
  onInstalled?: (info: { slug: string; title: string; file: string; versionName: string }) => void
): Promise<{ installed: string[]; failed: string[]; failedDetails: { slug: string; reason: string }[] }> {
  const slugs = PERFORMANCE[instance.loader] || [];
  const modsFolder = instancePath(instance, 'mods');
  const installed: string[] = [];
  const failed: string[] = [];
  const failedDetails: { slug: string; reason: string }[] = [];
  // Iris 1.11.7 for 26.3 requires Sodium 0.9.x, and every Sodium 0.9.x declares itself incompatible
  // with Iris 1.11.7 — no pair works, so the unusable Iris build is moved aside, not deleted.
  if (installedModIds(modsFolder).has('iris')) {
    const moved = moveMods(modsFolder, instancePath(instance, 'mods-disabled'), ['iris']);
    if (moved.length) failed.push('iris (incompatible with Sodium 0.9.3 — moved to mods-disabled)');
  }
  for (let i = 0; i < slugs.length; i++) {
    const slug = slugs[i];
    onProgress?.(i, slugs.length, slug);
    try {
      const result = await installProject(instance, slug, 'mod');
      installed.push(slug);
      onInstalled?.({ slug, title: result.title, file: result.file, versionName: result.versionName });
    } catch (err) {
      // Keep the reason: a mod that is silently skipped looks installed to the player.
      failed.push(slug);
      failedDetails.push({ slug, reason: (err as Error).message });
    }
  }
  onProgress?.(slugs.length, slugs.length, 'done');
  return { installed, failed, failedDetails };
}
