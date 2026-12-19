import { fetchJson } from '../http';
import type { Instance } from '../store';
import { folderForType, instancePath } from './modrinth';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';

const BASE = 'https://api.curseforge.com/v1';
/**
 * Keyless mirror of the CurseForge API, used until the user adds their own key. The `/cf`
 * entry point only 302-redirects to this one, so hit it directly to avoid a slow round trip.
 */
const KEYLESS_BASE = 'https://api.curse.tools/v1';

export const CLASS_IDS = {
  mod: 6,
  modpack: 4471,
  resourcepack: 12,
  shader: 6552,
  datapack: 6945,
  plugin: 5
} as const;

export const LOADER_IDS = {
  forge: 1,
  fabric: 4,
  quilt: 5,
  neoforge: 6
} as const;

export interface CurseHit {
  id: number;
  name: string;
  slug: string;
  summary: string;
  downloadCount: number;
  logo?: { thumbnailUrl: string };
  categories?: { name: string }[];
  latestFiles?: {
    id: number;
    displayName: string;
    fileName: string;
    fileLength?: number;
    downloadUrl: string | null;
    gameVersions: string[];
  }[];
  authors?: { name: string }[];
  links?: { websiteUrl: string };
}

function headers(key: string) {
  return { 'x-api-key': key, Accept: 'application/json' };
}

function api(key: string) {
  return key ? { base: BASE, headers: headers(key) } : { base: KEYLESS_BASE, headers: { Accept: 'application/json' } };
}

export async function searchMods(opts: {
  key: string;
  query: string;
  type: keyof typeof CLASS_IDS;
  gameVersion?: string;
  loader?: string;
  offset?: number;
}): Promise<{ hits: CurseHit[]; total: number }> {
  const params = new URLSearchParams({
    gameId: '432',
    classId: String(CLASS_IDS[opts.type] ?? 6),
    searchFilter: opts.query || '',
    sortField: '2',
    sortOrder: 'desc',
    index: String(opts.offset ?? 0),
    pageSize: '24'
  });
  if (opts.gameVersion) params.set('gameVersion', opts.gameVersion);
  const loaderId = LOADER_IDS[opts.loader as keyof typeof LOADER_IDS];
  if (loaderId) params.set('modLoaderType', String(loaderId));
  const source = api(opts.key);
  let data: { data: CurseHit[]; pagination: { totalCount: number } };
  try {
    data = await fetchJson(`${source.base}/mods/search?${params.toString()}`, { headers: source.headers });
  } catch (err) {
    if (!opts.key) {
      throw new Error(
        `CurseForge is unreachable right now (${(err as Error).message}). Add a free API key in Settings → Integrations for a direct connection, or use Modrinth.`
      );
    }
    throw err;
  }
  return { hits: data.data || [], total: data.pagination?.totalCount ?? 0 };
}

async function resolveDownloadUrl(key: string, modId: number, fileId: number): Promise<string | null> {
  const source = api(key);
  try {
    const res = await fetchJson<{ data: string }>(`${source.base}/mods/${modId}/files/${fileId}/download-url`, {
      headers: source.headers
    });
    return res.data || null;
  } catch {
    return null;
  }
}

export async function installCurseProject(
  key: string,
  instance: Instance,
  mod: CurseHit,
  type: keyof typeof CLASS_IDS
): Promise<{ file: string; versionName: string; alreadyInstalled: boolean }> {
  const compatible = mod.latestFiles?.find((f) => f.gameVersions.includes(instance.mcVersion)) || mod.latestFiles?.[0];
  if (!compatible) throw new Error('No files available for this project');
  const url = compatible.downloadUrl || (await resolveDownloadUrl(key, mod.id, compatible.id));
  if (!url) throw new Error('CurseForge did not return a download URL for this file');
  const folder = folderForType(type as any);
  const dest = instancePath(instance, folder, compatible.fileName.replace(/[\\/:*?"<>|]/g, '_'));
  const alreadyInstalled =
    fs.existsSync(dest) && (!compatible.fileLength || fs.statSync(dest).size === compatible.fileLength);
  if (alreadyInstalled) {
    return { file: dest, versionName: compatible.displayName, alreadyInstalled: true };
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  await pipeline(Readable.fromWeb(res.body as any), createWriteStream(dest));
  return { file: dest, versionName: compatible.displayName, alreadyInstalled: false };
}
