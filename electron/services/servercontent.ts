import fs from 'node:fs';
import path from 'node:path';
import { fetchJson } from '../http';
import type { ServerEntry } from '../store';
import { softwareInfo } from './servertemplates';
import {
  downloadTo,
  getProject,
  getProjectVersions,
  removeOtherCopies,
  type ModrinthHit,
  type ModrinthVersion
} from './modrinth';
import { filterFor, pickVersion } from './contentsolver';

/**
 * Content folders for hosted servers.
 *
 * Which folder makes sense depends on the software: Paper/Purpur/Velocity load plugins, Fabric and
 * the Forge family load mods, and every world server (not a proxy) can point at resource packs.
 */
export type ContentType = 'mods' | 'plugins' | 'resourcepacks';

export const CONTENT_LABELS: Record<ContentType, string> = {
  mods: 'Mods',
  plugins: 'Plugins',
  resourcepacks: 'Resource packs'
};

/** Folders that this server's software can actually load. */
export function availableContent(entry: ServerEntry): ContentType[] {
  const info = softwareInfo(entry.software);
  if (info.proxy) return ['plugins'];
  if (info.content === 'plugins') return ['plugins', 'resourcepacks'];
  if (info.content === 'mods') return ['mods', 'resourcepacks'];
  return ['resourcepacks'];
}

export function contentDir(serverDirPath: string, type: ContentType): string {
  return path.join(serverDirPath, type);
}

export interface ContentFile {
  name: string;
  size: number;
  modified: number;
}

const EXTENSIONS: Record<ContentType, string[]> = {
  mods: ['.jar'],
  plugins: ['.jar'],
  resourcepacks: ['.zip', '.jar']
};

export function listContent(serverDirPath: string, type: ContentType): ContentFile[] {
  const dir = contentDir(serverDirPath, type);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && EXTENSIONS[type].includes(path.extname(entry.name).toLowerCase()))
    .map((entry) => {
      const full = path.join(dir, entry.name);
      const stat = fs.statSync(full);
      return { name: entry.name, size: stat.size, modified: stat.mtimeMs };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Copies jars/zips the user picked into the server's content folder. */
export function importContent(
  serverDirPath: string,
  type: ContentType,
  filePaths: string[]
): { copied: number; folder: string; rejected: string[] } {
  const dir = contentDir(serverDirPath, type);
  fs.mkdirSync(dir, { recursive: true });
  const rejected: string[] = [];
  let copied = 0;
  for (const file of filePaths) {
    if (!EXTENSIONS[type].includes(path.extname(file).toLowerCase())) {
      rejected.push(path.basename(file));
      continue;
    }
    fs.copyFileSync(file, path.join(dir, path.basename(file)));
    copied++;
  }
  return { copied, folder: type, rejected };
}

const MODRINTH = 'https://api.modrinth.com/v2';

/** The indexes Modrinth sorts by; anything else falls back to relevance. */
export const SORTS = [
  { id: 'relevance', label: 'Relevance' },
  { id: 'downloads', label: 'Downloads' },
  { id: 'follows', label: 'Followers' },
  { id: 'newest', label: 'Newest' },
  { id: 'updated', label: 'Recently updated' }
] as const;

export type ContentSort = (typeof SORTS)[number]['id'];

export interface SearchOptions {
  sort?: ContentSort;
  /** Overrides the server's version facet; still intersected with the loader facets. */
  gameVersion?: string;
  /** One of the server's own loaders, so a chip can narrow Paper to Spigot-only builds. */
  loader?: string;
  /** Extra Modrinth categories, ANDed with the loader facet (e.g. optimization, adventure). */
  categories?: string[];
  limit?: number;
}

/**
 * Searches Modrinth for content this server can load.
 *
 * The facets come from the server's own software, so a Fabric mod is never offered for a Paper
 * server and every hit is pinned to a Minecraft version and a loader the server actually starts.
 */
export async function searchContent(
  entry: ServerEntry,
  type: ContentType,
  query: string,
  options: SearchOptions = {}
): Promise<ModrinthHit[]> {
  if (!availableContent(entry).includes(type)) throw new Error(`This server does not load ${type}`);
  const filter = filterFor(entry.software, type, entry.mcVersion);
  const loader = options.loader && filter.loaders.includes(options.loader) ? options.loader : null;
  const gameVersion = options.gameVersion || filter.gameVersion;
  const loaders = loader ? [loader] : filter.loaders;
  const facets: string[][] = [[`project_type:${filter.projectType}`]];
  if (loaders.length) facets.push(loaders.map((id) => `categories:${id}`));
  if (gameVersion) facets.push([`versions:${gameVersion}`]);
  const categories = (options.categories || []).filter((category) => /^[a-z0-9-]+$/.test(category)).slice(0, 4);
  if (categories.length) facets.push(categories.map((category) => `categories:${category}`));
  const sort = SORTS.some((option) => option.id === options.sort) ? options.sort! : 'relevance';
  const params = new URLSearchParams({
    query: query || '',
    limit: String(options.limit ?? 8),
    index: sort
  });
  params.set('facets', JSON.stringify(facets));
  const data = await fetchJson<{ hits: ModrinthHit[] }>(`${MODRINTH}/search?${params.toString()}`);
  return data.hits || [];
}

/** Installs the newest compatible Modrinth build straight into the server's content folder. */
export async function installContentFromModrinth(
  serverDirPath: string,
  entry: ServerEntry,
  type: ContentType,
  projectId: string
): Promise<{ file: string; title: string; versionName: string; alreadyInstalled: boolean }> {
  if (!availableContent(entry).includes(type)) throw new Error(`This server does not load ${type}`);
  const filter = filterFor(entry.software, type, entry.mcVersion);
  const project = await getProject(projectId);
  const versions = await getProjectVersions(projectId, {
    loaders: filter.loaders.length ? filter.loaders : undefined,
    gameVersions: filter.gameVersion ? [filter.gameVersion] : undefined
  });
  const version = pickVersion(versions);
  if (!version) {
    throw new Error(
      `${project.title} has no build for ${entry.mcVersion}${filter.loaders.length ? ` / ${filter.loaders[0]}` : ''}`
    );
  }
  const file = version.files.find((candidate) => candidate.primary) || version.files[0];
  if (!file) throw new Error('That build has no downloadable file');

  const dir = contentDir(serverDirPath, type);
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, file.filename);
  const alreadyInstalled = fs.existsSync(dest) && (!file.size || fs.statSync(dest).size === file.size);
  if (!alreadyInstalled) await downloadTo(file.url, dest);
  // A second copy of the same mod breaks startup; mods carry their id in fabric.mod.json.
  if (type === 'mods') removeOtherCopies(dir, dest);

  return { file: dest, title: project.title, versionName: version.version_number, alreadyInstalled };
}

/** Removes one file by bare name; anything with a path separator is refused. */
export function removeContent(serverDirPath: string, type: ContentType, name: string): boolean {
  if (!name || name.includes('/') || name.includes('\\') || name === '.' || name === '..') {
    throw new Error('Invalid file name');
  }
  const target = path.join(contentDir(serverDirPath, type), name);
  if (!fs.existsSync(target)) return false;
  fs.rmSync(target, { force: true });
  return true;
}
