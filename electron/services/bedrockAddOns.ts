// Bedrock content management services.
//
// Bedrock is a different platform from Java. It cannot load Java mods (.jar). It uses add-ons
// (manifest.json + packs) and resource packs placed into the real com.mojang folders the game reads.
//
// This module only inspects local archives and copies qualified items into the target folder the real
// game would read. It never injects into the game, never modifies protected game binaries, and never
// claims a pack is active in a world — activation happens in-game.
//
// Import formats:
//   .mcpack  - a zip-based Bedrock package the game imports; we read its manifest and place the package.
//   .mcaddon - a zip containing one or more packs; we read the contained manifests and place each pack.
//   .mcworld - a Bedrock world archive (often zip-inside-zip); we inspect it but route placement to the
//              world importer, not the normal resource/behavior pack placement.
//
// Placement targets:
//   system: %LOCALAPPDATA%\Packages\Microsoft.MinecraftUWP_...\LocalState\games\com.mojang
//   profile/draft: a user-chosen override path that mirrors that layout (for testing or a draft).
//   When neither exists, we return a clear error rather than inventing a folder.

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import zlib from 'node:zlib';
import { dataDir } from '../store';
import { packInfoOf } from './bedrockContent';

const ZIP_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

function rawKindOf(raw: string): 'unknown' | 'resource' | 'behavior' | 'client_data' | 'other' {
  const map: Record<string, 'unknown' | 'resource' | 'behavior' | 'client_data' | 'other'> = {
    'resources': 'resource',
    'resource': 'resource',
    'behavior': 'behavior',
    'client_tile': 'client_data',
    'client_data': 'client_data'
  };
  return map[raw] ?? (raw ? 'other' : 'unknown');
}

function readManifestJson(maybeBuf: Buffer | string): Record<string, unknown> | null {
  if (!maybeBuf) return null;
  const text = Buffer.isBuffer(maybeBuf) ? maybeBuf.toString('utf8') : maybeBuf;
  if (!text || !text.trim()) return null;
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function safeString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}
/** Manifest version parts are numeric in the wild, so accept both numbers and strings. */
function versionPartOf(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return safeString(value);
}
function safeNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function nonFiniteBlock(numbers: number[]): number[] {
  return numbers.filter((n) => Number.isFinite(n));
}

export interface BedrockManifestInfo {
  ok: boolean;
  id: string;
  name: string;
  version: string;
  versionHash: string;
  moduleType: 'resource' | 'behavior' | 'client_data' | 'other' | 'unknown';
  typeLabel: string;
  supportedPlatform: string;
  supportedXVersions: string[];
  author: string;
  iconCandidate: string | null;
  teaser: string | null;
  modules: Array<{ type: string; uuid: string; x_version?: string }>;
  error: string | null;
}

function emptyManifest(typeLabel: string, error: string): BedrockManifestInfo {
  return {
    ok: false, id: '', name: '', version: '', versionHash: '',
    moduleType: 'unknown', typeLabel, supportedPlatform: '',
    supportedXVersions: [], author: '', iconCandidate: null, teaser: null,
    modules: [], error
  };
}

/**
 * Parses a manifest.json body. Returns null when the text is not a JSON object,
 * so each caller can report the error against its own source.
 */
function manifestInfoFromRaw(raw: Buffer, fallbackName: string): BedrockManifestInfo | null {
  const manifest = readManifestJson(raw);
  if (!manifest) return null;

  const header = manifest.header as Record<string, unknown> | undefined;
  const modules = Array.isArray(manifest.modules)
    ? (manifest.modules as unknown[]).map((m) => {
        const mm = m as Record<string, unknown>;
        return {
          type: safeString(mm.type),
          uuid: safeString(mm.uuid),
          x_version: typeof mm.x_version === 'string' ? mm.x_version : undefined
        };
      })
    : [];

  const moduleStrings = modules.map((module) => module.type);
  const derivedModule = moduleStrings.includes('data')
    ? 'behavior'
    : moduleStrings.includes('script')
      ? 'behavior'
      : moduleStrings.includes('resources')
        ? 'resource'
        : moduleStrings.includes('client_data')
          ? 'client_data'
          : '';
  const moduleTypeRaw = safeString(header?.module_type);
  const moduleType = rawKindOf(derivedModule || moduleTypeRaw);
  const supportedXRaw = Array.isArray(header?.supported_xbox_versions)
    ? header.supported_xbox_versions as unknown[]
    : [];
  const supportedXVersions = supportedXRaw
    .map((v) => safeString(v))
    .filter((v) => v.length > 0);

  const iconCandidate = header?.icon as string | undefined
    ?? header?.author_icon as string | undefined
    ?? null;
  const teaser = header?.description as string | undefined
    ?? header?.teaser as string | undefined
    ?? null;

  const id = safeString(header?.uuid ?? '').trim() || '';
  const name = safeString(header?.name, fallbackName);
  const versionArray = Array.isArray(header?.version) ? (header.version as unknown[]) : null;
  const version = versionArray && versionArray.length
    ? versionArray.map((part) => String(part)).join('.')
    : versionPartOf(header?.version_major) + '.' +
      versionPartOf(header?.version_minor) + '.' +
      versionPartOf(header?.version_patch);
  const versionHash = createHash('sha1').update(`${id}\0${version}`).digest('hex').slice(0, 12);

  const supportedPlatform = safeString(header?.supported_platform);
  const author = 
    safeString(header?.author) ||
    (Array.isArray((manifest.metadata as Record<string, unknown> | undefined)?.authors)
      ? safeString(((manifest.metadata as Record<string, unknown>).authors as unknown[])[0])
      : '');

  return {
    ok: true,
    id,
    name,
    version,
    versionHash,
    moduleType,
    typeLabel: moduleType === 'resource' ? 'Resource pack'
      : moduleType === 'behavior' ? 'Behavior pack'
      : moduleType === 'client_data' ? 'Client data'
      : moduleType === 'other' ? `Other (${moduleTypeRaw})`
      : 'Unknown module type',
    supportedPlatform,
    supportedXVersions,
    author,
    iconCandidate: iconCandidate || null,
    teaser: teaser || null,
    modules,
    error: null
  };
}

export function readBedrockManifest(source: string): BedrockManifestInfo {
  const manifestPath = path.join(source, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return emptyManifest('No manifest.json', `manifest.json not found in ${source}`);
  }
  return manifestInfoFromRaw(fs.readFileSync(manifestPath), path.basename(source))
    ?? emptyManifest('Invalid manifest.json', 'manifest.json could not be parsed as JSON');
}

export interface ArchiveInspection {
  ok: boolean;
  kind: 'mcpack' | 'mcaddon' | 'mcworld' | 'zip' | 'directory' | 'other';
  label: string;
  manifest: BedrockManifestInfo | null;
  worldNameCandidate: string | null;
  packCount: number;
  packPaths: string[];
  sizeBytes: number;
  error: string | null;
}

function isZip(buf: Buffer): boolean {
  if (buf.length < 4) return false;
  return buf.compare(ZIP_SIGNATURE, 0, 4, 0, 4) === 0;
}

export function inspectArchive(source: string): ArchiveInspection {
  const stat = fs.existsSync(source) ? fs.statSync(source) : null;
  if (!stat || !stat.isFile()) {
    return {
      ok: false, kind: 'other', label: path.basename(source),
      manifest: null, worldNameCandidate: null, packCount: 0, packPaths: [],
      sizeBytes: stat?.size || 0, error: `Not a readable file: ${source}`
    };
  }

  const ext = path.extname(source).toLowerCase();
  let kind: ArchiveInspection['kind'] = 'other';
  if (ext === '.mcpack') kind = 'mcpack';
  else if (ext === '.mcaddon') kind = 'mcaddon';
  else if (ext === '.mcworld') kind = 'mcworld';
  else if (ext === '.zip') kind = 'zip';

  const buf = fs.readFileSync(source);
  if (!isZip(buf)) {
    return {
      ok: false, kind,
      label: path.basename(source),
      manifest: null, worldNameCandidate: null, packCount: 0,
      packPaths: [source], sizeBytes: stat.size,
      error: `File does not look like a zip archive: ${source}`
    };
  }

  const entries = grepZipEntries(buf);
  const manifestCandidates = entries.filter((name) => name.endsWith('manifest.json'));
  let manifest: BedrockManifestInfo | null = null;
  if (manifestCandidates.length > 0) {
    try {
      // Read the entry from the archive's central directory: no temp files, and
      // deflate or data-descriptor archives work because adm-zip knows the real sizes.
      const zip = new (require('adm-zip'))(buf);
      const data = zip.readFile(manifestCandidates[0]) as Buffer | null;
      if (data && data.length > 0) manifest = manifestInfoFromRaw(data, path.basename(source));
    } catch {
      /* unreadable manifest inside the archive */
    }
  }

  let worldNameCandidate: string | null = null;
  if (kind === 'mcworld') {
    const levelName = entries.find((name) => name.endsWith('level_name'));
    if (levelName) {
      const text = readZipEntryText(buf, levelName);
      if (text) worldNameCandidate = text.slice(0, 120);
    }
  }

  const packPaths = kind === 'mcaddon'
    ? manifestCandidates.map((m) => m.split('/').slice(0, -1).join('/'))
    : [source];

  return {
    ok: !!manifest || kind === 'mcworld',
    kind,
    label: path.basename(source),
    manifest,
    worldNameCandidate,
    packCount: manifestCandidates.length || (kind === 'mcworld' ? 1 : 0),
    packPaths,
    sizeBytes: stat.size,
    error: manifest ? null : (kind === 'mcworld' ? null : `No manifest.json found inside`)
  };
}

function grepZipEntries(buf: Buffer): string[] {
  const collected: string[] = [];
  try {
    const view = new Uint8Array(buf);
    let offset = view.byteLength - 22;
    while (offset > 0 && !(
      view[offset] === 0x50 && view[offset + 1] === 0x4b &&
      view[offset + 2] === 0x05 && view[offset + 3] === 0x06
    )) {
      offset--;
    }
    if (offset > 0) {
      const diskNumber = readU16(view, offset + 4);
      const diskWithCentralDir = readU16(view, offset + 6);
      const entriesOnDisk = readU16(view, offset + 8);
      const totalEntries = readU16(view, offset + 10);
      const cdOffset = readU32(view, offset + 16);
      const cdSize = readU32(view, offset + 12);
      const commentLength = readU16(view, offset + 20);
      if (diskNumber === 0 && diskWithCentralDir === 0 && cdSize > 0) {
        const cdEnd = Math.min(cdOffset + cdSize, view.byteLength);
        if (cdOffset < buf.length && cdEnd > cdOffset) {
          scanCentralDirectory(view, cdOffset, cdEnd, collected);
        }
      }
    }
  } catch {
    /* best-effort: ignore malformed archives */
  }
  return collected;
}

function scanCentralDirectory(view: Uint8Array, start: number, end: number, out: string[]): void {
  let pos = start;
  while (pos + 46 <= end) {
    if (view[pos] !== 0x50 || view[pos + 1] !== 0x4b || view[pos + 2] !== 0x01 || view[pos + 3] !== 0x02) {
      pos++;
      continue;
    }
    const nameLength = readU16(view, pos + 28);
    const extraLength = readU16(view, pos + 30);
    const commentLength = readU16(view, pos + 32);
    const total = 46 + nameLength + extraLength + commentLength;
    if (pos + total > end) break;
    const nameBytes = view.subarray(pos + 46, pos + 46 + nameLength);
    let name = '';
    try {
      name = new TextDecoder('utf-8', { fatal: false }).decode(nameBytes).replace(/\0/g, '');
    } catch {
      name = '';
    }
    if (name) out.push(name);
    pos += total;
  }
}

function readU16(view: Uint8Array, offset: number): number {
  return view[offset] | (view[offset + 1] << 8);
}
/** ZIP stores every integer little-endian, so read little-endian. */
function readU32(view: Uint8Array, offset: number): number {
  return (view[offset + 3] << 24) | (view[offset + 2] << 16) | (view[offset + 1] << 8) | view[offset];
}

function readZipEntryText(buf: Buffer, name: string): string | null {
  try {
    const view = new Uint8Array(buf);
    let offset = 0;
    while (offset + 30 <= view.byteLength) {
      if (view[offset] !== 0x50 || view[offset + 1] !== 0x4b || view[offset + 2] !== 0x03 || view[offset + 3] !== 0x04) {
        offset++;
        continue;
      }
      const nameLength = readU16(view, offset + 26);
      const extraLength = readU16(view, offset + 28);
      const compSize = readU32(view, offset + 18);
      const compMethod = readU16(view, offset + 8);
      const nameBytes = view.subarray(offset + 30, offset + 30 + nameLength);
      const entryName = new TextDecoder('utf-8', { fatal: false }).decode(nameBytes).replace(/\0/g, '');
      if (entryName === name) {
        const dataStart = offset + 30 + nameLength + extraLength;
        const data = view.subarray(dataStart, dataStart + Math.min(compSize, view.byteLength - dataStart));
        if (compMethod === 0) return new TextDecoder('utf-8', { fatal: false }).decode(data);
        if (compMethod === 8) {
          const inflated = zlib.inflateSync(Buffer.from(data));
          return new TextDecoder('utf-8', { fatal: false }).decode(inflated);
        }
        return null;
      }
      offset += 30 + nameLength + extraLength + Math.min(compSize, view.byteLength - (offset + 30 + nameLength + extraLength));
    }
  } catch {
    return null;
  }
  return null;
}

export interface AddOnPlacementTarget {
  type: 'add-on' | 'resource-pack' | 'client_data';
  source: string;
  name: string;
}

export interface AddOnPlacementResult {
  ok: boolean;
  alreadyExists: boolean;
  type: string;
  manifest?: BedrockManifestInfo | null;
  placedBy?: 'system' | 'profile' | 'none';
  targetPath?: string | null;
  copiedTo?: string | null;
  duplicate?: boolean;
  error?: string | null;
  livePlacementAvailable?: boolean;
}

const ADDON_REGISTRY = 'bedrock-addons';
const REGISTRY_FILE = 'registry.json';

function registryPath(): string {
  const dir = path.join(dataDir(), ADDON_REGISTRY);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, REGISTRY_FILE);
}

interface RegistryEntry {
  id: string;
  versionHash: string;
  type: string;
  source: string;
  placedBy: 'system' | 'profile';
  targetPath: string;
  at: number;
}

export function readRegistry(): RegistryEntry[] {
  try {
    return JSON.parse(fs.readFileSync(registryPath(), 'utf8')) as RegistryEntry[];
  } catch {
    return [];
  }
}

export function writeRegistry(entries: RegistryEntry[]): void {
  fs.writeFileSync(registryPath(), JSON.stringify(entries, null, 2));
}

function findExistingEntry(versionHash: string, placedBy: 'system' | 'profile'): RegistryEntry | undefined {
  return readRegistry().find((e) => e.versionHash === versionHash && e.placedBy === placedBy);
}

export function addOnTarget(profile?: string | null): { mango: string | null; placedBy: 'system' | 'profile'; error: string | null } {
  if (profile && profile.trim()) {
    const profileRoot = path.resolve(profile.trim());
    const candidate = path.join(profileRoot, 'games', 'com.mojang');
    return { mango: candidate, placedBy: 'profile', error: null };
  }

  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const packagesDir = path.join(localAppData, 'Packages');
    try {
      const candidates = fs.readdirSync(packagesDir);
      for (const entry of candidates) {
        if (entry.startsWith('Microsoft.MinecraftUWP_') && entry.endsWith('_8wekyb3d8bbwe')) {
          const mango = path.join(packagesDir, entry, 'LocalState', 'games', 'com.mojang');
          const localState = path.join(packagesDir, entry, 'LocalState');
          if (fs.existsSync(mango) || fs.existsSync(localState)) {
            return { mango, placedBy: 'system', error: null };
          }
        }
      }
    } catch {
      /* ignore */
    }
  }
  return { mango: null, placedBy: 'system', error: 'No Bedrock com.mojang target found on this PC.' };
}

function asManifest(over: Partial<BedrockManifestInfo>, sourceName: string, fallbackModuleType = 'unknown'): BedrockManifestInfo {
  const id = over.id ?? '';
  const version = over.version ?? '';
  return {
    ok: over.ok ?? false,
    id,
    name: over.name ?? sourceName,
    version,
    versionHash: over.versionHash ?? createHash('sha1').update(id + version).digest('hex').slice(0, 12),
    moduleType: over.moduleType ? rawKindOf(over.moduleType) : rawKindOf(fallbackModuleType),
    typeLabel: over.typeLabel ?? 'Unknown',
    supportedPlatform: over.supportedPlatform ?? '',
    supportedXVersions: over.supportedXVersions ?? [],
    author: over.author ?? '',
    iconCandidate: over.iconCandidate ?? null,
    teaser: over.teaser ?? null,
    modules: over.modules ?? [],
    error: over.error ?? null
  };
}

export function placeAddOn(target: AddOnPlacementTarget, profile?: string | null): AddOnPlacementResult {
  const { mango, placedBy, error: noTargetError } = addOnTarget(profile);
  if (!mango) {
    return {
      ok: false, alreadyExists: false, type: target.type,
      manifest: null, placedBy, targetPath: null,
      copiedTo: null, duplicate: false,
      error: noTargetError || 'No Bedrock target available for placement.',
      livePlacementAvailable: false
    };
  }

  const src = target.source;
  if (!fs.existsSync(src)) {
    return {
      ok: false, alreadyExists: false, type: target.type,
      manifest: null, placedBy, targetPath: mango, copiedTo: null, duplicate: false,
      error: `Source not found: ${src}`,
      livePlacementAvailable: true
    };
  }

  const ext = path.extname(src).toLowerCase();
  if (ext === '.mcworld') {
    return {
      ok: false, alreadyExists: false, type: 'mcworld',
      manifest: null, placedBy, targetPath: mango, copiedTo: null, duplicate: false,
      error: 'This is a Bedrock world archive (.mcworld). It must be imported through the world importer, not placed as a resource/behavior pack.',
      livePlacementAvailable: true
    };
  }

  let manifest: BedrockManifestInfo;
  if (ext === '.zip' || ext === '.mcpack' || ext === '.mcaddon') {
    const inspection = inspectArchive(src);
    if (inspection.manifest) {
      manifest = inspection.manifest;
    } else {
      manifest = asManifest({
        ok: false, id: '', name: path.basename(src), version: '', versionHash: createHash('sha1').update(path.basename(src)).digest('hex').slice(0, 12),
        moduleType: 'unknown', typeLabel: 'Archive (no manifest)', supportedPlatform: '',
        supportedXVersions: [], author: '', iconCandidate: null, teaser: null,
        modules: [], error: inspection.ok ? null : inspection.error
      }, path.basename(src));
    }
  } else if (fs.existsSync(path.join(src, 'manifest.json'))) {
    manifest = readBedrockManifest(src);
  } else {
    manifest = asManifest({
      ok: false, id: '', name: path.basename(src), version: '0.0.0',
      versionHash: createHash('sha1').update(path.basename(src)).digest('hex').slice(0, 12),
      moduleType: 'unknown', typeLabel: 'Folder (no manifest.json)', supportedPlatform: '',
      supportedXVersions: [], author: '', iconCandidate: null, teaser: null,
      modules: [], error: null
    }, path.basename(src));
  }

  const folder = manifest.moduleType === 'behavior' ? 'behavior_packs'
    : manifest.moduleType === 'client_data' ? 'client_data'
    : 'resource_packs';
  const destFolder = path.join(mango, folder);
  const destName = path.basename(src);
  const dest = path.join(destFolder, destName);

  const existingEntry = findExistingEntry(manifest.versionHash, placedBy);
  const duplicate = !!existingEntry;

  if (fs.existsSync(dest)) {
    return {
      ok: true, alreadyExists: true, type: folder,
      manifest, placedBy, targetPath: mango, copiedTo: dest, duplicate: false,
      error: null, livePlacementAvailable: true
    };
  }

  try {
    fs.mkdirSync(destFolder, { recursive: true });
    if (fs.lstatSync(src).isDirectory()) {
      fs.cpSync(src, dest, { recursive: true, force: false });
    } else {
      fs.copyFileSync(src, dest);
    }
    const entries = readRegistry();
    entries.push({
      id: manifest.id || createHash('sha1').update(src).digest('hex').slice(0, 12),
      versionHash: manifest.versionHash,
      type: folder,
      source: src,
      placedBy,
      targetPath: dest,
      at: Date.now()
    });
    writeRegistry(entries);
    return {
      ok: true, alreadyExists: false, type: folder,
      manifest, placedBy, targetPath: mango, copiedTo: dest, duplicate,
      error: null, livePlacementAvailable: true
    };
  } catch (err: any) {
    return {
      ok: false, alreadyExists: false, type: folder,
      manifest, placedBy, targetPath: mango, copiedTo: null, duplicate: false,
      error: `Could not copy: ${err?.message || err}`,
      livePlacementAvailable: true
    };
  }
}

export function placeAddOnPath(source: string, type: 'add-on' | 'resource-pack' | 'client_data', profile?: string | null): AddOnPlacementResult {
  return placeAddOn({ type, source, name: path.basename(source) }, profile);
}

interface ClassifyShape {
  isBedrock: boolean;
  reason: string;
  kind: 'add-on' | 'resource-pack' | 'unknown' | 'incompatible';
}

export function classifyAddOn(source: string): ClassifyShape {
  const stat = fs.existsSync(source) ? fs.statSync(source) : null;
  if (!stat) {
    return { isBedrock: false, reason: `Not found: ${source}`, kind: 'unknown' };
  }

  const ext = path.extname(source).toLowerCase();
  if (stat.isDirectory()) {
    const m = readBedrockManifest(source);
    if (!m.ok) {
      return { isBedrock: false, reason: m.error || `Not a Bedrock add-on folder (no usable manifest.json)`, kind: 'unknown' };
    }
    if (m.moduleType === 'resource' || m.moduleType === 'client_data') return { isBedrock: true, reason: 'Resource pack', kind: 'resource-pack' };
    if (m.moduleType === 'behavior') return { isBedrock: true, reason: 'Behavior pack', kind: 'add-on' };
    if (m.moduleType === 'other') return { isBedrock: true, reason: `Bedrock add-on (other module type: ${m.typeLabel})`, kind: 'add-on' };
    return { isBedrock: true, reason: `Bedrock add-on (${m.typeLabel})`, kind: 'add-on' };
  }

  if (ext === '.jar') {
    return { isBedrock: false, reason: 'Java mod (not a Bedrock add-on)', kind: 'incompatible' };
  }

  const inspection = inspectArchive(source);
  if (!inspection.ok) {
    return { isBedrock: false, reason: inspection.error || `Not a Bedrock add-on`, kind: 'unknown' };
  }
  if (!inspection.manifest) {
    if (inspection.kind === 'mcworld') return { isBedrock: true, reason: 'Bedrock world archive (.mcworld) — import through the world importer', kind: 'add-on' };
    return { isBedrock: false, reason: 'Archive has no manifest.json', kind: 'unknown' };
  }
  const m = inspection.manifest;
  if (m.moduleType === 'resource' || m.moduleType === 'client_data') return { isBedrock: true, reason: m.typeLabel || 'Resource pack', kind: 'resource-pack' };
  if (m.moduleType === 'behavior') return { isBedrock: true, reason: m.typeLabel || 'Behavior pack', kind: 'add-on' };
  if (m.moduleType === 'other') return { isBedrock: true, reason: m.typeLabel || 'Bedrock add-on', kind: 'add-on' };
  return { isBedrock: true, reason: m.typeLabel || 'Bedrock add-on', kind: 'add-on' };
}

interface BedrockInstallInfoShape {
  installed: boolean;
  mango: string | null;
  error: string | null;
}

function bedrockInstallInfoInternal(): BedrockInstallInfoShape {
  const target = addOnTarget();
  return {
    installed: !!target.mango,
    mango: target.mango,
    error: target.error
  };
}

export function bedrockInstallInfo(): BedrockInstallInfoShape {
  return bedrockInstallInfoInternal();
}

export function placeAddOnFolder(target: { type: 'add-on' | 'resource-pack' | 'client_data'; source: string; name?: string; profile?: string | null }, profile?: string | null): { ok: boolean; alreadyExists: boolean; copiedTo: string | null; error: string | null } {
  const result = placeAddOn({ type: target.type, source: target.source, name: target.name || path.basename(target.source) }, profile);
  return {
    ok: result.ok,
    alreadyExists: result.alreadyExists,
    copiedTo: result.copiedTo ?? null,
    error: result.error ?? null
  };
}

export interface InstalledAddOn {
  id: string;
  name: string;
  type: string;
  kind: 'behavior' | 'resource' | 'other';
  uuid: string;
  version: string;
  versionHash: string;
  supportedXVersions: string[];
  source: string;
  placedBy: 'system' | 'profile';
  targetPath: string;
  manifestPath: string | null;
  teaser: string | null;
  author: string;
  sizeBytes: number;
  modifiedAt: number;
  at: number;
  duplicate: boolean;
  orphan: boolean;
}

function folderBytes(target: string, depth = 0): number {
  let total = 0;
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(target, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(target, entry.name);
    try {
      if (entry.isDirectory()) {
        if (depth < 8) total += folderBytes(full, depth + 1);
      } else {
        total += fs.statSync(full).size;
      }
    } catch {
      /* unreadable entry — ignore it rather than fail the list */
    }
  }
  return total;
}

function kindOfFromManifest(manifest: BedrockManifestInfo | null, type: string): 'behavior' | 'resource' | 'other' {
  if (manifest?.moduleType === 'behavior') return 'behavior';
  if (manifest?.moduleType === 'resource' || manifest?.moduleType === 'client_data') return 'resource';
  if (manifest?.moduleType === 'other') return 'other';
  return /resource/i.test(type) ? 'resource' : 'behavior';
}

export function listInstalledAddOns(profile?: string | null, detectOrphans = true): InstalledAddOn[] {
  const target = addOnTarget(profile);
  const placedBy = target.placedBy;
  const result: InstalledAddOn[] = [];
  const registry = readRegistry().filter((e) => e.placedBy === placedBy);
  const seen = new Set<string>();

  if (target.mango && detectOrphans) {
    for (const folder of ['resource_packs', 'behavior_packs', 'client_data']) {
      const dir = path.join(target.mango, folder);
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const targetPath = path.join(dir, entry.name);
        const versionHash = hashFolder(targetPath);
        const record = registry.find((e) => e.versionHash === versionHash && e.placedBy === placedBy && e.targetPath === targetPath);
        seen.add(targetPath);
        if (!record) {
          const manifest = fs.existsSync(path.join(targetPath, 'manifest.json'))
            ? readBedrockManifest(targetPath)
            : null;
          result.push({
            id: recordId(manifest, entry.name, targetPath),
            name: (manifest?.name || entry.name).trim(),
            type: folder,
            kind: kindOfFromManifest(manifest, folder),
            uuid: manifest?.id || '',
            version: manifest?.version || '',
            versionHash,
            supportedXVersions: manifest?.supportedXVersions || [],
            source: targetPath,
            placedBy,
            targetPath,
            manifestPath: fs.existsSync(path.join(targetPath, 'manifest.json')) ? path.join(targetPath, 'manifest.json') : null,
            teaser: manifest?.teaser || null,
            author: manifest?.author || '',
            sizeBytes: folderBytes(targetPath),
            modifiedAt: fs.statSync(targetPath).mtimeMs || 0,
            at: fs.statSync(targetPath).mtimeMs || 0,
            duplicate: false,
            orphan: true
          });
        }
      }
    }
  }

  for (const e of registry) {
    const id = e.id;
    if (seen.has(e.targetPath)) continue;
    seen.add(e.targetPath);
    const manifestPath = path.join(e.targetPath, 'manifest.json');
    const hasManifest = fs.existsSync(manifestPath);
    const manifest = hasManifest ? readBedrockManifest(e.targetPath) : null;
    let modifiedAt = e.at;
    const targetExists = fs.existsSync(e.targetPath);
    if (!targetExists && !hasManifest) {
      result.push({
        id,
        name: (manifest?.name || id).trim(),
        type: e.type,
                kind: kindOfFromManifest(manifest, e.type),
        uuid: manifest?.id || '',
        version: manifest?.version || '',
        versionHash: e.versionHash,
        supportedXVersions: manifest?.supportedXVersions ?? [],
        source: e.source,
        placedBy: e.placedBy,
        targetPath: e.targetPath,
        manifestPath: manifestPath,
        teaser: manifest?.teaser || null,
        author: manifest?.author || '',
        sizeBytes: 0,
        modifiedAt: e.at,
        at: e.at,
        duplicate: false,
        orphan: false
      });
      continue;
    }

    if (!targetExists) {
      result.push({
        id,
        name: (manifest?.name || id).trim(),
        type: e.type,
        kind: kindOfFromManifest(manifest, e.type),
        uuid: manifest?.id || '',
        version: manifest?.version || '',
        versionHash: e.versionHash,
        supportedXVersions: manifest?.supportedXVersions ?? [],
        source: e.source,
        placedBy: e.placedBy,
        targetPath: e.targetPath,
        manifestPath: manifestPath,
        teaser: manifest?.teaser || null,
        author: manifest?.author || '',
        sizeBytes: 0,
        modifiedAt: e.at,
        at: e.at,
        duplicate: false,
        orphan: false
      });
      continue;
    }
    try { modifiedAt = Math.max(fs.statSync(e.targetPath).mtimeMs, e.at); } catch { /* still list it */ }
    result.push({
      id,
      name: (manifest?.name || id).trim(),
      type: e.type,
      kind: kindOfFromManifest(manifest, e.type),
      uuid: manifest?.id || '',
      version: manifest?.version || '',
      versionHash: e.versionHash,
      supportedXVersions: manifest?.supportedXVersions ?? [],
      source: e.source,
      placedBy: e.placedBy,
      targetPath: e.targetPath,
      manifestPath: hasManifest ? manifestPath : null,
      teaser: manifest?.teaser || null,
      author: manifest?.author || '',
      sizeBytes: targetExists ? folderBytes(e.targetPath) : 0,
      modifiedAt,
      at: e.at,
      duplicate: false,
      orphan: false
    });
  }

  const counts = new Map<string, number>();
  for (const item of result) {
    if (item.uuid) counts.set(item.uuid, (counts.get(item.uuid) || 0) + 1);
  }
  for (const item of result) {
    item.duplicate = !!item.uuid && (counts.get(item.uuid) || 0) > 1;
  }
  return result.sort((a, b) => b.modifiedAt - a.modifiedAt);
}

function hashFolder(dir: string): string {
  const entries: string[] = [];
  try {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      let stat: fs.Stats;
      try { stat = fs.statSync(full); } catch { continue; }
      const stamp = String(stat.size).padStart(10, '0') + ':' + String(stat.mtimeMs).padStart(12, '0');
      entries.push((stat.isFile() ? 'F' : 'D') + enter(name) + ':' + stamp);
    }
  } catch { /* empty folder is still stable */ }
  return createHash('sha1').update(entries.join('|')).digest('hex').slice(0, 16);
}

function enter(name: string): string {
  return name.replace(/[/\\?%*:|"<>]/g, '_').slice(0, 200);
}

function recordId(manifest: BedrockManifestInfo | null, name: string, targetPath: string): string {
  return manifest?.id && manifest.id.trim()
    ? manifest.id.trim()
    : createHash('sha1').update(name + ':' + targetPath).digest('hex').slice(0, 16);
}

export function addOnRegistryPath(): string {
  return registryPath();
}

export function clearAddOnRegistry(): void {
  const entries = readRegistry();
  const filtered = entries.filter((e) => e.placedBy !== 'profile');
  writeRegistry(filtered);
}

export function placementConflicts(target: string, placedBy: 'system' | 'profile'): InstalledAddOn[] {
  if (!target) return [];
  const all = listInstalledAddOns(null, false);
  const conflicts: InstalledAddOn[] = [];
  const slots = new Map<string, InstalledAddOn>();
  for (const item of all) {
    if (item.placedBy !== placedBy) continue;
    const slotKey = path.relative(target, item.targetPath);
    const existing = slots.get(slotKey);
    if (!existing) {
      slots.set(slotKey, item);
      continue;
    }
    if (item.modifiedAt >= existing.modifiedAt) {
      conflicts.push(existing);
      slots.set(slotKey, item);
    } else {
      conflicts.push(item);
    }
  }
  return conflicts.sort((a, b) => b.modifiedAt - a.modifiedAt);
}

export function validateInstalled(target: string | null): BedrockValidationResult {
  const issues: BedrockValidationResult['issues'] = [];
  if (!target) {
    issues.push({ id: 'no-target', type: 'library', kind: 'error', message: 'No Bedrock com.mojang target on this PC.', fixable: false, targetPath: null });
    return { ok: false, issues };
  }
  const byFolder: Array<{ folder: string; label: string }> = [
    { folder: 'resource_packs', label: 'Resource pack' },
    { folder: 'behavior_packs', label: 'Behavior pack' },
    { folder: 'client_data', label: 'Client data' }
  ];
  for (const { folder, label } of byFolder) {
    const dir = path.join(target, folder);
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const targetPath = path.join(dir, entry.name);
      const manifestPath = path.join(targetPath, 'manifest.json');
      if (!fs.existsSync(manifestPath)) {
        issues.push({
          id: createHash('sha1').update(targetPath).digest('hex').slice(0, 16),
          type: folder,
          kind: 'warning' as const,
          message: `${label} '${entry.name}' has no manifest.json`,
          fixable: false,
          targetPath
        });
        continue;
      }
      let manifest: Record<string, unknown>;
      try {
        manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
      } catch {
        issues.push({
          id: createHash('sha1').update(targetPath).digest('hex').slice(0, 16),
          type: folder,
          kind: 'error' as const,
          message: `${label} '${entry.name}' has invalid JSON in manifest.json`,
          fixable: false,
          targetPath
        });
        continue;
      }
      const header = manifest.header as Record<string, unknown> | undefined;
      const id = safeString(header?.uuid ?? '');
      if (!id) {
        issues.push({
          id: createHash('sha1').update(targetPath).digest('hex').slice(0, 16),
          type: folder,
          kind: 'warning' as const,
          message: `${label} '${entry.name}' has no UUID`,
          fixable: true,
          targetPath
        });
      }
      if (!manifest.modules || !Array.isArray(manifest.modules) || manifest.modules.length === 0) {
        issues.push({
          id: createHash('sha1').update(targetPath).digest('hex').slice(0, 16),
          type: folder,
          kind: 'warning' as const,
          message: `${label} '${entry.name}' has no modules`,
          fixable: true,
          targetPath
        });
      }
    }
  }
  return { ok: issues.length === 0, issues };
}

export interface PackFileEntry {
  path: string;
  name: string;
  isDir: boolean;
  size: number;
  kind: 'folder' | 'file' | 'manifest' | 'image' | 'sound' | 'script' | 'other';
}

export function packFileTree(targetPath: string, maxFiles = 2000): { root: string; entries: PackFileEntry[]; truncated: boolean } {
  const entries: PackFileEntry[] = [];
  let dirs: string[] = [targetPath];
  let truncated = false;
  let dirsCount = 0;
  while (dirs.length && !truncated) {
    const current = dirs.pop()!;
    let stat: fs.Stats;
    try { stat = fs.statSync(current); } catch { continue; }
    if (stat.isFile()) {
      entries.push(fileEntry(current, fs.statSync(current).size));
      continue;
    }
    let childEntries: fs.Dirent[] = [];
    try { childEntries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const child of childEntries) {
      const childPath = path.join(current, child.name);
      if (child.isDirectory()) {
        if (dirsCount < 2000) {
          dirs.push(childPath);
          dirsCount++;
        } else { truncated = true; break; }
      } else {
        entries.push(fileEntry(childPath, fs.statSync(childPath).size));
        if (entries.length >= maxFiles) { truncated = true; break; }
      }
    }
  }
  entries.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.path.localeCompare(b.path);
  });
  return { root: targetPath, entries, truncated };
}

function fileEntry(fullPath: string, size: number): PackFileEntry {
  const name = path.basename(fullPath);
  const ext = path.extname(name).toLowerCase();
  let kind: PackFileEntry['kind'] = 'file';
  if (name === 'manifest.json') kind = 'manifest';
  else if (['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(ext)) kind = 'image';
  else if (['.wav', '.ogg', '.mp3', '.mo'].includes(ext)) kind = 'sound';
  else if (['.js', '.ts', '.mjs'].includes(ext)) kind = 'script';
  return { path: fullPath, name, isDir: false, size, kind };
}

export function packContents(targetPath: string, maxFiles = 2000): PackFileEntry[] {
  return packFileTree(targetPath, maxFiles).entries;
}

export function folderSizeBytes(dir: string, depth = 0): number {
  if (depth > 10) return 0;
  let total = 0;
  let entries: fs.Dirent[] = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return total; }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    try {
      if (entry.isDirectory()) total += folderSizeBytes(full, depth + 1);
      else total += fs.statSync(full).size;
    } catch { /* skip */ }
  }
  return total;
}

export function removePack(id: string, profile?: string | null, keepConversion = false): { removed: boolean; bakCopied: string | null; error: string | null; fileDeleted: boolean } {
  const target = addOnTarget(null);
  if (!target.mango) return { removed: false, bakCopied: null, error: 'No Bedrock com.mojang target on this PC.', fileDeleted: false };
  const entry = readRegistry().find((e) => e.id === id && e.placedBy === target.placedBy);
  if (!entry) return { removed: false, bakCopied: null, error: `No pack with id '${id}' is installed.`, fileDeleted: false };
  const targetPath = entry.targetPath;
  if (!fs.existsSync(targetPath)) {
    writeRegistry(readRegistry().filter((e) => e.id !== id));
    return { removed: true, bakCopied: null, error: null, fileDeleted: false };
  }
  const destFolder = path.dirname(targetPath);
  const otherInFolder = readRegistry().filter((e) => e.id !== id && e.placedBy === target.placedBy && path.dirname(e.targetPath) === destFolder);
  if (otherInFolder.length > 0) {
    return { removed: false, bakCopied: null, error: `Cannot remove — another installed pack uses the same folder '${path.basename(destFolder)}'. Remove or move that pack first.`, fileDeleted: false };
  }
  let bakCopied: string | null = null;
  let fileDeleted = false;
  try {
    if (keepConversion) {
      const bakDir = path.join(target.mango, 'backups', 'bedrock-packs');
      fs.mkdirSync(bakDir, { recursive: true });
      const bakName = `${id}-${Date.now()}${path.extname(targetPath)}`;
      const bakPath = path.join(bakDir, bakName);
      fs.cpSync(targetPath, bakPath, { recursive: true, force: true });
      bakCopied = bakPath;
    }
    fs.rmSync(targetPath, { recursive: true, force: true });
    fileDeleted = true;
    writeRegistry(readRegistry().filter((e) => e.id !== id));
  } catch (err: any) {
    return { removed: false, bakCopied, error: `Could not remove: ${err?.message || err}`, fileDeleted };
  }
  return { removed: true, bakCopied, error: null, fileDeleted };
}

export function addOnTargetPath(id: string, profile?: string | null): string | null {
  const target = addOnTarget(null);
  if (!target.mango) return null;
  const entry = readRegistry().find((e) => e.id === id && e.placedBy === target.placedBy);
  return entry?.targetPath ?? null;
}

export function addOnSourceArchive(id: string, profile?: string | null): string | null {
  const target = addOnTarget(null);
  if (!target.mango) return null;
  const entry = readRegistry().find((e) => e.id === id && e.placedBy === target.placedBy);
  return entry?.source ?? null;
}

export function resolveWorldsDetails(dataRoot: string | null): { ok: boolean; path: string | null; worldCount: number } {
  if (!dataRoot) return { ok: false, path: null, worldCount: 0 };
  const root = path.resolve(dataRoot);
  const worldsPath = path.join(root, 'minecraftWorlds');
  let worldCount = 0;
  try { worldCount = fs.readdirSync(worldsPath, { withFileTypes: true }).filter((entry) => entry.isDirectory()).length; } catch { worldCount = 0; }
  return { ok: fs.existsSync(worldsPath), path: worldsPath, worldCount };
}

function readWorlds(worldsPath: string): ImportedWorldInfo[] {
  const result: ImportedWorldInfo[] = [];
  let entries: fs.Dirent[] = [];
  try { entries = fs.readdirSync(worldsPath, { withFileTypes: true }); } catch { return result; }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const worldPath = path.join(worldsPath, entry.name);
    const levelDatPath = path.join(worldPath, 'level.dat');
    const created = fs.existsSync(levelDatPath) ? fs.statSync(levelDatPath).birthtimeMs : 0;
    const modified = fs.existsSync(worldPath) ? fs.statSync(worldPath).mtimeMs : 0;
    const sizeBytes = folderSizeBytes(worldPath);
    result.push({
      id: entry.name.slice(0, 32),
      name: entry.name,
      path: worldPath,
      sizeBytes,
      created,
      modified,
      root: worldsPath
    });
  }
  return result.sort((a, b) => b.modified - a.modified);
}

export interface ImportedWorldInfo {
  id: string;
  name: string;
  path: string;
  sizeBytes: number;
  created: number;
  modified: number;
  root: string | null;
  gameMode?: string;
  players?: number;
  seed?: string;
}

export interface BedrockContentLibrary {
  addons: import('./bedrockContent').PackInfo[];
  resourcePacks: import('./bedrockContent').PackInfo[];
  behaviorPacks: import('./bedrockContent').PackInfo[];
  worlds: ImportedWorldInfo[];
  worldSizeBytes: number;
  conflicts: BedrockContentConflict[];
  validation: BedrockValidationResult;
  registryPath: string;
  mango: string | null;
  error: string | null;
}

export interface BedrockContentConflict {
  slot: string;
  type: string;
  current: import('./bedrockContent').PackInfo;
  conflicting: import('./bedrockContent').PackInfo | null;
}

export interface BedrockValidationResult {
  ok: boolean;
  issues: { id: string; type: string; kind: 'error' | 'warning'; message: string; fixable: boolean; targetPath: string | null }[];
}

export function bedrockContentLibrary(profile?: string | null): BedrockContentLibrary {
  const { mango, placedBy } = addOnTarget(profile === 'system' ? null : profile);
  const addons = listInstalledAddOns(null, false).filter((item) => item.placedBy === placedBy)
    .map(packInfoOf);
  const resourcePacks = addons.filter((item) => item.kind === 'resource');
  const behaviorPacks = addons.filter((item) => item.kind === 'behavior');
  const { ok: worldsOk, path: worldsPath, worldCount } = resolveWorldsDetails(mango);
  const worlds = worldsOk ? readWorlds(worldsPath!) : [];
  const worldSizeBytes = worlds.reduce((acc, world) => acc + world.sizeBytes, 0);
  const mangoForConflicts = mango ?? '';
  const conflicts = placementConflicts(mangoForConflicts, placedBy)
    .map((item) => {
      const current = packInfoOf(item);
      const slot = path.relative(mangoForConflicts, item.targetPath);
      return { slot, type: item.type, current: current as import('./bedrockContent').PackInfo, conflicting: null as import('./bedrockContent').PackInfo | null };
    });
  const validation = mango ? validateInstalled(mango) : { ok: false, issues: [{ id: 'no-target', type: 'library', kind: 'error' as const, message: 'No Bedrock com.mojang target on this PC.', fixable: false, targetPath: null }] };
  const registryPathValue = registryPath();
  return {
    addons,
    resourcePacks,
    behaviorPacks,
    worlds,
    worldSizeBytes,
    conflicts,
    validation,
    registryPath: registryPathValue,
    mango,
    error: !mango ? 'No Bedrock com.mojang target found on this PC.' : null
  };
}

export function resolveAddonsFolder(profile?: string | null): string | null {
  const target = addOnTarget(null);
  return target.mango ?? null;
}

export function addOnsFolder(): string | null {
  return resolveAddonsFolder();
}

export function importBedrockWorld(source: string, targetDir: string): WorldImportResult {
  const ext = path.extname(source).toLowerCase();
  if (ext !== '.mcworld' && ext !== '.zip') {
    return { ok: false, worldId: '', worldPath: null, worldName: '', error: 'Only .mcworld or .zip world archives can be imported here.', action: 'not-a-world' };
  }
  const inspection = inspectArchive(source);
  if (!inspection.ok) {
    return { ok: false, worldId: '', worldPath: null, worldName: '', error: inspection.error || 'Not a valid Bedrock archive.', action: 'not-a-world' };
  }
  const topLevel = inspection.packPaths[0];
  const candidateName = inspection.worldNameCandidate || path.basename(source, path.extname(source)) || 'Imported world';
  const safeName = candidateName.replace(/[/\\?%*:|"<>]/g, '_').slice(0, 64) || 'Imported world';
  const worldPath = path.join(targetDir, safeName);
  if (fs.existsSync(worldPath)) {
    return { ok: true, worldId: createHash('sha1').update(worldPath).digest('hex').slice(0, 16), worldPath, worldName: safeName, error: null, action: 'already-exists' };
  }
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    const tmpExtract = path.join(path.dirname(targetDir), '.infinity-import-tmp');
    fs.mkdirSync(tmpExtract, { recursive: true });
    const zip = new (require('adm-zip'))(source);
    zip.extractAllTo(tmpExtract, true);
    const extractedEntries = fs.readdirSync(tmpExtract);
    if (extractedEntries.length === 1 && fs.statSync(path.join(tmpExtract, extractedEntries[0])).isDirectory()) {
      fs.cpSync(path.join(tmpExtract, extractedEntries[0]), worldPath, { recursive: true, force: true });
    } else {
      for (const name of extractedEntries) {
        fs.cpSync(path.join(tmpExtract, name), path.join(worldPath, name), { recursive: true, force: true });
      }
    }
    fs.rmSync(tmpExtract, { recursive: true, force: true });
    return { ok: true, worldId: createHash('sha1').update(worldPath).digest('hex').slice(0, 16), worldPath, worldName: safeName, error: null, action: 'imported' };
  } catch (err: any) {
    return { ok: false, worldId: '', worldPath: null, worldName: safeName, error: `Could not import: ${err?.message || err}`, action: 'not-a-world' };
  }
}

export interface WorldImportResult {
  ok: boolean;
  worldId: string;
  worldPath: string | null;
  worldName: string;
  error: string | null;
  action: 'imported' | 'already-exists' | 'archived-instead' | 'not-a-world' | 'no-target';
}
