import { USER_AGENT } from '../http';

/**
 * SkinMC catalogue reader.
 *
 * SkinMC has no documented public JSON API, so its own public pages are read. The site is
 * aggressive about rate limits ("This page is busy. Try again shortly."), so every request is
 * memoized, bounded, and retried once after a short pause before the page shows an error.
 */

const BASE = 'https://skinmc.net';
const TTL = 5 * 60_000;
const TIMEOUT_MS = 20_000;

interface Cached<T> {
  at: number;
  value: T;
}

const pages = new Map<string, Cached<unknown>>();
const pending = new Map<string, Promise<unknown>>();

function fresh<T>(entry: Cached<T> | undefined): entry is Cached<T> {
  return !!entry && Date.now() - entry.at < TTL;
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function fetchPage(url: string): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml',
          Referer: `${BASE}/`
        },
        signal: controller.signal
      });
      if (!res.ok) throw new Error(`SkinMC answered HTTP ${res.status}`);
      const html = await res.text();
      if (html.length < 400 || /This page is busy/i.test(html.slice(0, 200))) {
        throw new Error('SkinMC is busy — try again in a moment');
      }
      return html;
    } catch (err) {
      if (attempt === 1) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1200));
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('SkinMC is not answering');
}

async function cachedPage<T>(key: string, url: string, parse: (html: string) => T): Promise<T> {
  const hit = pages.get(key) as Cached<T> | undefined;
  if (fresh(hit)) return hit.value;
  const running = pending.get(key) as Promise<T> | undefined;
  if (running) return running;

  const job = fetchPage(url)
    .then((html) => {
      const value = parse(html);
      if (pages.size > 60) pages.delete(pages.keys().next().value as string);
      pages.set(key, { at: Date.now(), value });
      return value;
    })
    .finally(() => pending.delete(key));
  pending.set(key, job as Promise<unknown>);
  return job;
}

export type CapeSort = 'trending' | 'newest' | 'downloads' | 'views';

export interface SkinMCCape {
  id: string;
  title: string;
  pageUrl: string;
  /** Set when the cape page exposed a drawable texture; the tile falls back to its own art. */
  textureUrl: string | null;
}

export interface CapePageResult {
  items: SkinMCCape[];
  sort: CapeSort;
  source: 'custom' | 'official';
}

const SORTS: CapeSort[] = ['trending', 'newest', 'downloads', 'views'];

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** Pulls `/cape/<id>` cards plus their title attributes out of a cape listing page. */
export function parseCapeCards(html: string): SkinMCCape[] {
  const items: SkinMCCape[] = [];
  const seen = new Set<string>();
  const anchor = /<a href="https:\/\/skinmc\.net\/cape\/(\d+)"([^>]*)>/g;
  let match: RegExpExecArray | null;
  while ((match = anchor.exec(html))) {
    const id = match[1];
    if (seen.has(id)) continue;
    const titleAttr = /title="([^"]{1,80})"/.exec(match[2]);
    seen.add(id);
    items.push({
      id,
      title: titleAttr ? decodeEntities(titleAttr[1]).trim() : `Cape ${id}`,
      pageUrl: `${BASE}/cape/${id}`,
      textureUrl: null
    });
  }
  return items.slice(0, 48);
}

export async function browseCapes(options: {
  sort?: CapeSort;
  source?: 'custom' | 'official';
} = {}): Promise<CapePageResult> {
  const sort: CapeSort = SORTS.includes(options.sort as CapeSort) ? (options.sort as CapeSort) : 'trending';
  const source = options.source === 'official' ? 'official' : 'custom';
  const path = source === 'official' ? '/capes' : '/capes/custom';
  const url = `${BASE}${path}?sort=${sort}`;
  const items = await cachedPage<SkinMCCape[]>(`capes|${source}|${sort}`, url, parseCapeCards);
  if (items.length === 0) throw new Error('SkinMC returned no capes for that page');
  return { items, sort, source };
}

/** The raw PNG of a cape: resolved from the cape page itself, cached by cape id. */
export async function capeTexture(id: string): Promise<{ dataUrl: string; pageUrl: string }> {
  const clean = String(id || '').replace(/\D/g, '');
  if (!clean) throw new Error('Unknown cape');
  const key = `cape-texture|${clean}`;
  const hit = pages.get(key) as Cached<{ dataUrl: string; pageUrl: string }> | undefined;
  if (fresh(hit)) return hit.value;

  const html = await fetchPage(`${BASE}/cape/${clean}`);
  const candidate =
    /https:\/\/skinmc\.net\/storage\/capes\/[^"']+\.png/i.exec(html)?.[0] ||
    /https:\/\/cdn\.skinmc\.net\/[^"']+\.png/i.exec(html)?.[0] ||
    /\/storage\/capes\/[^"']+\.png/i.exec(html)?.[0] ||
    null;
  if (!candidate) throw new Error('That cape has no downloadable texture on SkinMC');
  const url = candidate.startsWith('http') ? candidate : `${BASE}${candidate}`;
  const res = await fetch(url, { headers: { 'User-Agent': BROWSER_UA, Referer: `${BASE}/` } });
  if (!res.ok) throw new Error(`SkinMC cape texture answered HTTP ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 100 || buffer[0] !== 0x89 || buffer.toString('ascii', 1, 4) !== 'PNG') {
    throw new Error('SkinMC returned something that is not a PNG cape');
  }
  const value = { dataUrl: `data:image/png;base64,${buffer.toString('base64')}`, pageUrl: `${BASE}/cape/${clean}` };
  pages.set(key, { at: Date.now(), value });
  return value;
}

export type SkinMCContentKind = 'mods' | 'resourcepacks' | 'datapacks' | 'shaders' | 'modpacks' | 'plugins';

export interface SkinMCContent {
  slug: string;
  title: string;
  pageUrl: string;
  kind: SkinMCContentKind;
}

const CONTENT_KINDS: SkinMCContentKind[] = ['mods', 'resourcepacks', 'datapacks', 'shaders', 'modpacks', 'plugins'];

/** SkinMC's project pages are mirrors of Modrinth slugs, which is what makes install possible. */
export function parseContentCards(html: string, kind: SkinMCContentKind): SkinMCContent[] {
  const items: SkinMCContent[] = [];
  const seen = new Set<string>();
  const re = new RegExp(`<a href="https:\\/\\/skinmc\\.net\\/${kind}\\/([a-z0-9][a-z0-9-_]{1,60})"([^>]*)>`, 'gi');
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    const slug = match[1].toLowerCase();
    if (seen.has(slug)) continue;
    const titleAttr = /title="([^"]{1,80})"/.exec(match[2]);
    seen.add(slug);
    items.push({
      slug,
      title: titleAttr ? decodeEntities(titleAttr[1]).trim() : slug.replace(/-/g, ' '),
      pageUrl: `${BASE}/${kind}/${slug}`,
      kind
    });
  }
  return items.slice(0, 48);
}

export async function browseContent(kind: string, sort = 'downloads'): Promise<SkinMCContent[]> {
  const clean = CONTENT_KINDS.includes(kind as SkinMCContentKind) ? (kind as SkinMCContentKind) : 'mods';
  const order = ['downloads', 'newest', 'follows'].includes(sort) ? sort : 'downloads';
  const items = await cachedPage<SkinMCContent[]>(`${clean}|${order}`, `${BASE}/${clean}?sort=${order}`, (html) =>
    parseContentCards(html, clean)
  );
  if (items.length === 0) throw new Error(`SkinMC returned no ${clean} for that page`);
  return items;
}

export const SKINMC_CONTENT_KINDS = CONTENT_KINDS;
