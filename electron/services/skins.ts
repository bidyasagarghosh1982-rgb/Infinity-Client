import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fetchJson, USER_AGENT } from '../http';
import { dataDir } from '../store';

const CACHE_TTL = 10 * 60_000;

interface Cached<T> {
  at: number;
  value: T;
}

const profileCache = new Map<string, Cached<ProfileLookup>>();
const textureCache = new Map<string, Cached<SkinData>>();

function fresh<T>(entry: Cached<T> | undefined): entry is Cached<T> {
  return !!entry && Date.now() - entry.at < CACHE_TTL;
}

/** Every lookup is bounded: a socket that never answers must not freeze a page. */
const REQUEST_TIMEOUT_MS = 15_000;

async function get(url: string, init: RequestInit = {}): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      headers: { 'User-Agent': USER_AGENT, ...((init.headers as Record<string, string>) || {}) },
      signal: controller.signal
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Mojang's name endpoint is rate limited hard; returns null on 429/5xx so we can fall back. */
async function mojangByName(name: string): Promise<ProfileLookup | null> {
  const res = await get(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`);
  if (!res) return null;
  if (res.status === 204 || res.status === 404) throw new Error(`No Minecraft account named "${name}"`);
  if (!res.ok) return null;
  const data: any = await res.json();
  if (!data?.id) return null;
  return { uuid: formatUuid(data.id), name: data.name };
}

/** Third-party UUID resolver used when Mojang answers 429. */
async function playerDbByName(name: string): Promise<ProfileLookup | null> {
  const res = await get(`https://playerdb.co/api/player/minecraft/${encodeURIComponent(name)}`);
  if (!res || !res.ok) return null;
  const data: any = await res.json().catch(() => null);
  const player = data?.data?.player;
  if (!player?.raw_id) return null;
  return { uuid: formatUuid(player.raw_id), name: player.username || name };
}

async function mcHeadsKnows(name: string): Promise<boolean> {
  const res = await get(`https://mc-heads.net/skin/${encodeURIComponent(name)}`);
  return !!res && res.ok;
}

export interface ProfileLookup {
  uuid: string;
  name: string;
}

export interface SkinData {
  skinUrl: string | null;
  capeUrl: string | null;
  model: 'classic' | 'slim';
}

export async function lookupProfile(nameOrUuid: string): Promise<ProfileLookup> {
  const value = nameOrUuid.trim();
  if (!value) throw new Error('Type a Minecraft username or UUID');
  const cacheKey = value.toLowerCase();
  const cached = profileCache.get(cacheKey);
  if (fresh(cached)) return cached.value;

  const isUuid = /^[0-9a-f]{32}$/i.test(value.replace(/-/g, ''));
  let result: ProfileLookup;
  if (isUuid) {
    const uuid = value.replace(/-/g, '').toLowerCase();
    const profile = await fetchJson<any>(`https://sessionserver.mojang.com/session/minecraft/profile/${uuid}`).catch(
      () => null
    );
    result = { uuid: formatUuid(uuid), name: profile?.name || uuid.slice(0, 8) };
  } else {
    const found = (await mojangByName(value)) || (await playerDbByName(value));
    if (found) {
      result = found;
    } else if (await mcHeadsKnows(value)) {
      // Mojang is rate limiting and the resolver missed, but the render service still knows the name.
      result = { uuid: '', name: value };
    } else {
      throw new Error(`Could not find a Minecraft player named "${value}"`);
    }
  }
  profileCache.set(cacheKey, { at: Date.now(), value: result });
  return result;
}

export function formatUuid(raw: string): string {
  const h = raw.replace(/-/g, '').toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Reads the signed texture blob Mojang returns and pulls out skin/cape URLs.
 * Mojang's session server is frequently rate limited (HTTP 429), in which case we fall back to
 * the texture the render service serves for that name so browsing still works.
 */
export async function getSkinData(uuid: string, name?: string): Promise<SkinData> {
  const cacheKey = (uuid || name || '').toLowerCase();
  const cached = textureCache.get(cacheKey);
  if (fresh(cached)) return cached.value;

  const fallback = async (): Promise<SkinData | null> => {
    if (!name) return null;
    const res = await get(`https://mc-heads.net/skin/${encodeURIComponent(name)}`);
    if (!res || !res.ok) return null;
    return { skinUrl: `https://mc-heads.net/skin/${encodeURIComponent(name)}`, capeUrl: null, model: 'classic' };
  };

  let result: SkinData | null = null;
  if (uuid) {
    const raw = uuid.replace(/-/g, '');
    const profile = await fetchJson<any>(`https://sessionserver.mojang.com/session/minecraft/profile/${raw}`).catch(
      () => null
    );
    const encoded = profile?.properties?.find((p: any) => p.name === 'textures')?.value;
    if (encoded) {
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
      const skin = decoded.textures?.SKIN;
      const cape = decoded.textures?.CAPE;
      result = {
        skinUrl: skin?.url ?? null,
        capeUrl: cape?.url ?? null,
        model: skin?.metadata?.model === 'slim' ? 'slim' : 'classic'
      };
    }
  }
  if (!result) result = await fallback();
  if (!result) result = { skinUrl: null, capeUrl: null, model: 'classic' };
  if (cacheKey) textureCache.set(cacheKey, { at: Date.now(), value: result });
  return result;
}

export function renderUrls(uuid: string, name?: string) {
  const subject = uuid ? uuid.replace(/-/g, '') : encodeURIComponent(name || 'Steve');
  return {
    head: `https://mc-heads.net/avatar/${subject}/128`,
    body: `https://mc-heads.net/body/${subject}/180`,
    full: `https://mc-heads.net/player/${subject}/256`,
    skin: `https://mc-heads.net/skin/${subject}`
  };
}

/* ---------------- local texture cache ---------------- */

const TEXTURE_CACHE_LIMIT = 300;

function cacheDir(): string {
  const dir = path.join(dataDir(), 'texture-cache');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function cacheFile(url: string): string {
  return path.join(cacheDir(), `${createHash('sha1').update(url).digest('hex')}.png`);
}

function pruneTextureCache(dir: string) {
  try {
    const files = fs
      .readdirSync(dir)
      .map((name) => ({ name, at: fs.statSync(path.join(dir, name)).mtimeMs }))
      .sort((a, b) => a.at - b.at);
    for (const old of files.slice(0, Math.max(0, files.length - TEXTURE_CACHE_LIMIT))) {
      fs.rmSync(path.join(dir, old.name), { force: true });
    }
  } catch {
    /* cache pruning is best effort */
  }
}

/** Skins/capes already on disk, so reopening the launcher does not re-download them. */
function readTextureCache(url: string): string | null {
  try {
    const file = cacheFile(url);
    if (!fs.existsSync(file)) return null;
    return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
  } catch {
    return null;
  }
}

function writeTextureCache(url: string, buffer: Buffer) {
  try {
    const file = cacheFile(url);
    fs.writeFileSync(file, buffer);
    pruneTextureCache(path.dirname(file));
  } catch {
    /* a failed cache write must never break the download */
  }
}

export async function downloadTexture(url: string): Promise<string> {
  const cached = readTextureCache(url);
  if (cached) return cached;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download texture (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeTextureCache(url, buf);
  return `data:image/png;base64,${buf.toString('base64')}`;
}

export interface AccountTextures {
  skin: string | null;
  cape: string | null;
  model: 'classic' | 'slim';
}

/** Texture data URLs for an account, preferring the local (offline) skin we store. */
export async function accountTextures(account: {
  uuid: string;
  name: string;
  localSkin?: string;
  localCape?: string;
  localSkinModel?: 'classic' | 'slim';
}): Promise<AccountTextures> {
  if (account.localSkin) {
    return {
      skin: account.localSkin,
      cape: account.localCape ?? null,
      model: account.localSkinModel === 'slim' ? 'slim' : 'classic'
    };
  }
  const data = await getSkinData(account.uuid, account.name);
  const skin = data.skinUrl ? await downloadTexture(data.skinUrl).catch(() => null) : null;
  const cape = data.capeUrl ? await downloadTexture(data.capeUrl).catch(() => null) : null;
  return { skin, cape, model: data.model };
}

export interface SkinMCItem {
  id: string;
  name: string;
  skinUrl: string;
  pageUrl: string;
}

const SKINMC_BASE = 'https://skinmc.net';
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export type SkinMCSort = 'latest' | 'popular' | 'random';

export interface SkinMCPage {
  items: SkinMCItem[];
  sort: SkinMCSort;
  cursor: string | null;
  /** Set when SkinMC could not be read; the page then carries the last good items, if any. */
  error?: string;
}

const SKINMC_PAGE_TTL = 5 * 60_000;
const SKINMC_PAGE_LIMIT = 12;

/**
 * Scraping a catalogue page is one slow request, so pages are memoized and concurrent asks for
 * the same page share a single request. Re-opening the tab or hopping back to a sort is instant.
 */
const skinmcPages = new Map<string, Cached<SkinMCPage>>();
const skinmcPending = new Map<string, Promise<SkinMCPage>>();

/**
 * SkinMC has no documented public JSON API for its catalogue. These are its own public pages:
 * each skin card is an <a href="https://skinmc.net/skins/<uuid>"> whose render `<uuid>/skin`
 * endpoint serves the raw PNG texture we preview and import, and whose creator name sits in the
 * `fw-medium` span right after the card. The listing pages with a cursor token, not ?page=.
 */
async function scrapeSkinMC(sort: SkinMCSort, cursor: string | null): Promise<SkinMCPage> {
  const params = new URLSearchParams(sort === 'random' ? { random: '1' } : sort === 'popular' ? { profiles: '1' } : { latest: '1' });
  if (cursor) params.set('cursor', cursor);
  const url = `${SKINMC_BASE}/skins?${params.toString()}`;
  let res = await get(url);
  // SkinMC sits behind Cloudflare and occasionally answers 429/5xx to a single request; one short
  // retry clears that without changing what the page shows when it keeps failing.
  if (res && (res.status === 429 || res.status >= 500)) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    res = await get(url);
  }
  if (!res || !res.ok) throw new Error(`SkinMC is not answering (${res?.status ?? 'network'})`);
  const html = await res.text();

  const cardRe = /<a href="(https:\/\/skinmc\.net\/skins\/[0-9a-f-]{36})"\s+class="[^"]*card[^"]*">[\s\S]*?<\/a>([\s\S]{0,900})/gi;
  const items: SkinMCItem[] = [];
  const seen = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = cardRe.exec(html)) && items.length < 36) {
    const id = (match[1].match(UUID_RE)?.[0] || '').toLowerCase();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const creator = /fw-medium"\s*>\s*([^<]{1,40})<\/span>/.exec(match[2]);
    const name = creator ? creator[1].trim() : 'SkinMC skin';
    items.push({
      id,
      name,
      skinUrl: `${SKINMC_BASE}/api/v1/renders/skins/${id}/skin`,
      pageUrl: `${SKINMC_BASE}/skins/${id}`
    });
  }
  if (items.length === 0) throw new Error('SkinMC returned no skins for that page');

  // The pager link carries the next cursor; decode HTML entities so it can be sent back verbatim.
  const cursorLink = /href="[^"]*\/skins\?[^"]*cursor=([^"&]+)"/i.exec(html);
  const next = cursorLink ? decodeURIComponent(cursorLink[1].replace(/&amp;/g, '&')) : null;
  return { items, sort, cursor: next };
}

export async function skinmcBrowse(
  options: { cursor?: string | null; sort?: SkinMCSort } = {}
): Promise<SkinMCPage> {
  const sort: SkinMCSort =
    options.sort === 'popular' || options.sort === 'random' ? options.sort : 'latest';
  const cursor = options.cursor ?? null;
  const key = `${sort}|${cursor}`;

  const cached = skinmcPages.get(key);
  if (fresh(cached)) return cached.value;

  const running = skinmcPending.get(key);
  if (running) return running;

  const job = scrapeSkinMC(sort, cursor)
    .then((page) => {
      if (skinmcPages.size >= SKINMC_PAGE_LIMIT) {
        const oldest = skinmcPages.keys().next().value;
        if (oldest !== undefined) skinmcPages.delete(oldest);
      }
      skinmcPages.set(key, { at: Date.now(), value: page });
      return page;
    })
    .catch((err): SkinMCPage => {
      // Serve the last good page for this sort/cursor when there is one, so a temporary outage does
      // not empty the grid. A failed page is not cached.
      const message = (err as Error).message || 'SkinMC is not answering';
      const stale = skinmcPages.get(key);
      return stale
        ? { ...stale.value, error: message }
        : { items: [], sort, cursor: null, error: message };
    })
    .finally(() => skinmcPending.delete(key));
  skinmcPending.set(key, job);
  return job;
}

/**
 * The raw texture behind a SkinMC card, already on disk from `downloadTexture` and returned as a
 * data URL. Tiles render from this instead of the remote URL, so a card costs one cached read
 * (~3 ms) rather than another ~0.8 s round trip every time the grid opens.
 */
export async function skinmcTexture(id: string): Promise<string | null> {
  const value = String(id || '').trim().toLowerCase();
  if (!UUID_RE.test(value)) return null;
  return downloadTexture(`${SKINMC_BASE}/api/v1/renders/skins/${value}/skin`).catch(() => null);
}

/**
 * Pulls a skin/cape PNG from a SkinMC page link or any direct PNG URL. SkinMC pages expose the
 * raw texture through their render API, so a copied profile/skin link is enough.
 */
export async function textureFromUrl(input: string): Promise<{ name: string; dataUrl: string; source: string }> {
  const value = String(input || '').trim();
  if (!/^https:\/\//i.test(value)) throw new Error('Paste an https link to a SkinMC skin or a PNG');
  const skinmcId = value.match(UUID_RE)?.[0]?.toLowerCase();
  const pngUrl = skinmcId ? `${SKINMC_BASE}/api/v1/renders/skins/${skinmcId}/skin` : value;
  const base = decodeURIComponent(pngUrl.split('?')[0].split('/').pop() || 'texture').replace(/\.png$/i, '');
  const name = skinmcId ? `SkinMC ${skinmcId.slice(0, 8)}` : base || 'texture';
  const source = skinmcId ? 'SkinMC' : 'URL';

  const cached = readTextureCache(pngUrl);
  if (cached) return { name, dataUrl: cached, source };

  const res = await fetch(pngUrl, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`That link did not return an image (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 2_000_000) throw new Error('That image is larger than 2 MB');
  if (buf.subarray(1, 4).toString('ascii') !== 'PNG') throw new Error('That link is not a PNG skin or cape');
  writeTextureCache(pngUrl, buf);
  return {
    name,
    dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
    source
  };
}

export type TextureKind = 'skin' | 'cape' | 'elytra';

/** Folder under <userData>/infinity that holds each texture kind. */
export function textureFolder(kind: TextureKind): string {
  return kind === 'cape' ? 'capes' : kind === 'elytra' ? 'elytras' : 'skins';
}

export interface SavedTexture {
  id: string;
  name: string;
  kind: TextureKind;
  dataUrl: string;
  model?: 'classic' | 'slim';
  author?: string;
  source?: string;
}

export function saveTextureFile(entry: SavedTexture): SavedTexture {
  const dir = path.join(dataDir(), textureFolder(entry.kind));
  fs.mkdirSync(dir, { recursive: true });
  const base64 = entry.dataUrl.replace(/^data:image\/png;base64,/, '');
  fs.writeFileSync(path.join(dir, `${entry.id}.png`), Buffer.from(base64, 'base64'));
  return entry;
}

export function readTextureFile(id: string, kind: TextureKind): string | null {
  const dir = path.join(dataDir(), textureFolder(kind));
  const file = path.join(dir, `${id}.png`);
  if (!fs.existsSync(file)) return null;
  return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
}

export function textureHash(dataUrl: string): string {
  return createHash('sha1').update(dataUrl).digest('hex').slice(0, 12);
}

/** Persist a skin/cape PNG belonging to a local (offline) account. */
export function saveLocalTexture(
  accountId: string,
  kind: TextureKind,
  dataUrl: string
): string {
  const dir = path.join(dataDir(), textureFolder(kind));
  fs.mkdirSync(dir, { recursive: true });
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  fs.writeFileSync(path.join(dir, `${accountId}.png`), Buffer.from(base64, 'base64'));
  return dataUrl;
}

/** Upload a skin to the signed-in Mojang account. */
export async function applySkin(
  accessToken: string,
  dataUrl: string,
  model: 'classic' | 'slim'
): Promise<void> {
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  const buffer = Buffer.from(base64, 'base64');
  const form = new FormData();
  form.append('variant', model);
  form.append('file', new Blob([buffer], { type: 'image/png' }), 'skin.png');
  const res = await fetch('https://api.minecraftservices.com/minecraft/profile/skins', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Skin upload failed (${res.status}) ${body.slice(0, 160)}`);
  }
}

export interface CapeEntry {
  id: string;
  alias: string;
  state: string;
  url: string;
}

export async function listCapes(accessToken: string): Promise<CapeEntry[]> {
  const res = await fetch('https://api.minecraftservices.com/minecraft/profile/capes', {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!res.ok) return [];
  const data: any = await res.json();
  return (data.capes || [])
    .filter((c: any) => c.state === 'ACTIVE' || c.state === 'INACTIVE')
    .map((c: any) => ({ id: c.id, alias: c.alias, state: c.state, url: c.url }));
}

export async function activateCape(accessToken: string, capeId: string | null): Promise<void> {
  const res = await fetch('https://api.minecraftservices.com/minecraft/profile/capes/active', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ capeId })
  });
  if (!res.ok) throw new Error(`Could not change cape (${res.status})`);
}
