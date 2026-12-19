import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { downloadAll, downloadFile, fetchJson } from '../http';
import { getState } from '../store';
import { isOnline, offlineError } from './net';

const MANIFEST_URL = 'https://launchermeta.mojang.com/mc/game/version_manifest_v2.json';
const RESOURCES_URL = 'https://resources.download.minecraft.net';

export interface ManifestEntry {
  id: string;
  type: string;
  url: string;
  time: string;
  releaseTime: string;
  sha1: string;
}

export interface VersionManifest {
  latest: { release: string; snapshot: string };
  versions: ManifestEntry[];
}

export interface OsContext {
  osName: 'windows' | 'osx' | 'linux';
  arch: string;
  features: Record<string, boolean>;
}

export function osContext(): OsContext {
  const platform = process.platform;
  const osName = platform === 'win32' ? 'windows' : platform === 'darwin' ? 'osx' : 'linux';
  return { osName, arch: process.arch === 'ia32' ? 'x86' : process.arch === 'arm64' ? 'arm64' : 'x86_64', features: {} };
}

let manifestCache: { at: number; data: VersionManifest } | null = null;

function manifestCachePath(): string {
  return path.join(getState().settings.gameDir, 'infinity-version-manifest.json');
}

/** The last good manifest, so the version picker still works offline. */
function readManifestCache(): VersionManifest | null {
  try {
    const raw = JSON.parse(fs.readFileSync(manifestCachePath(), 'utf8')) as VersionManifest;
    return Array.isArray(raw?.versions) ? raw : null;
  } catch {
    return null;
  }
}

export async function getManifest(force = false): Promise<VersionManifest> {
  if (!force && manifestCache && Date.now() - manifestCache.at < 10 * 60_000) return manifestCache.data;
  try {
    const data = await fetchJson<VersionManifest>(MANIFEST_URL);
    manifestCache = { at: Date.now(), data };
    try {
      fs.mkdirSync(path.dirname(manifestCachePath()), { recursive: true });
      fs.writeFileSync(manifestCachePath(), JSON.stringify(data));
    } catch {
      /* a full disk must not break the version list */
    }
    return data;
  } catch (err) {
    const cached = readManifestCache();
    if (cached) {
      manifestCache = { at: Date.now(), data: cached };
      return cached;
    }
    if (!(await isOnline())) throw offlineError('The Minecraft version list');
    throw err;
  }
}

/** Versions that are already installed on this PC, as manifest-shaped entries. */
export function localVersions(gameDir: string): { latest: { release: string; snapshot: string }; versions: ManifestEntry[] } {
  const dir = paths(gameDir).versions;
  const versions: ManifestEntry[] = [];
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    names = [];
  }
  for (const id of names) {
    const file = path.join(dir, id, `${id}.json`);
    if (!fs.existsSync(file)) continue;
    try {
      const json = JSON.parse(fs.readFileSync(file, 'utf8'));
      versions.push({
        id,
        type: String(json.type || 'release'),
        url: '',
        time: String(json.time || ''),
        releaseTime: String(json.releaseTime || json.time || ''),
        sha1: ''
      });
    } catch {
      /* unreadable profile: it cannot be launched either */
    }
  }
  versions.sort((a, b) => Date.parse(b.releaseTime || '') - Date.parse(a.releaseTime || '') || a.id.localeCompare(b.id));
  const release = versions.find((entry) => entry.type === 'release') || versions[0];
  const snapshot = versions.find((entry) => entry.type === 'snapshot') || release;
  return { latest: { release: release?.id || '', snapshot: snapshot?.id || '' }, versions };
}

const versionJsonCache = new Map<string, any>();

/**
 * Saves a resolved version file next to the jars. This is what makes the *next* launch work with
 * no connection: the vanilla profile is public data, so keeping it on disk costs a few hundred kB
 * and removes the last network call from launching an installed instance.
 */
function persistVersionJson(gameDir: string, id: string, json: any): void {
  try {
    const file = path.join(paths(gameDir).versions, id, `${id}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(json));
  } catch {
    /* a cache write must never block a launch */
  }
}

/** Another launcher's copy of the same public version file — a legitimate source when offline. */
function otherLauncherVersionJson(id: string): any | null {
  try {
    const appData =
      process.env.APPDATA ||
      (process.platform === 'darwin'
        ? path.join(os.homedir(), 'Library', 'Application Support')
        : path.join(os.homedir(), '.local', 'share'));
    const file = path.join(appData, '.minecraft', 'versions', id, `${id}.json`);
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export async function getVersionJson(id: string): Promise<any> {
  if (versionJsonCache.has(id)) return versionJsonCache.get(id);
  const gameDir = getState().settings.gameDir;
  // Loader profiles (Fabric/Quilt/Forge/NeoForge) are written to <gameDir>/versions/<id>/<id>.json
  // by the installer, so always prefer the local copy before asking Mojang for it.
  const local = path.join(paths(gameDir).versions, id, `${id}.json`);
  if (fs.existsSync(local)) {
    try {
      const json = JSON.parse(fs.readFileSync(local, 'utf8'));
      versionJsonCache.set(id, json);
      return json;
    } catch {
      /* corrupt local profile - fall through to the other launchers and the manifest */
    }
  }
  const shared = otherLauncherVersionJson(id);
  if (shared) {
    persistVersionJson(gameDir, id, shared);
    versionJsonCache.set(id, shared);
    return shared;
  }
  const manifest = await getManifest();
  const entry = manifest.versions.find((v) => v.id === id);
  if (!entry) throw new Error(`Unknown Minecraft version "${id}"`);
  try {
    const json = await fetchJson(entry.url);
    persistVersionJson(gameDir, id, json);
    versionJsonCache.set(id, json);
    return json;
  } catch (err) {
    if (!(await isOnline())) throw offlineError(`Minecraft ${id} (its version file is not on this PC)`);
    throw err;
  }
}

function mergeArguments(parent: any, child: any, key: 'jvm' | 'game') {
  const a = parent?.arguments?.[key];
  const b = child?.arguments?.[key];
  if (!a && !b) return undefined;
  return [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])];
}

function libraryKey(lib: any): string {
  const parts = String(lib.name || '').split(':');
  return `${parts[0]}:${parts[1]}:${parts[3] || ''}`;
}

/**
 * Resolve `inheritsFrom` chains (vanilla -> loader profile) into a single runnable version object.
 */
export async function resolveVersion(id: string): Promise<any> {
  const chain: any[] = [];
  let current = id;
  for (let depth = 0; depth < 6; depth++) {
    const json = await getVersionJson(current);
    chain.unshift(json);
    if (!json.inheritsFrom) break;
    current = json.inheritsFrom;
  }

  const root = chain[0];
  const merged: any = {
    ...root,
    id,
    rootId: root.id,
    libraries: [],
    arguments: { jvm: [], game: [] }
  };

  const byKey = new Map<string, any>();
  for (const layer of chain) {
    for (const lib of layer.libraries || []) {
      byKey.set(libraryKey(lib), lib);
    }
    merged.mainClass = layer.mainClass ?? merged.mainClass;
    merged.minecraftArguments = layer.minecraftArguments ?? merged.minecraftArguments;
    merged.assets = layer.assets ?? merged.assets;
    merged.assetIndex = layer.assetIndex ?? merged.assetIndex;
    merged.javaVersion = layer.javaVersion ?? merged.javaVersion;
    merged.type = layer.type ?? merged.type;
    merged.releaseTime = layer.releaseTime ?? merged.releaseTime;
    merged.logging = layer.logging ?? merged.logging;
    const jvm = mergeArguments({ arguments: merged.arguments }, layer, 'jvm');
    if (jvm) merged.arguments.jvm = jvm;
    const game = mergeArguments({ arguments: merged.arguments }, layer, 'game');
    if (game) merged.arguments.game = game;
    if (layer.inheritsFrom && layer.jar) merged.jar = layer.jar;
  }
  merged.libraries = [...byKey.values()];
  return merged;
}

function ruleMatches(rule: any, ctx: OsContext): boolean {
  if (rule.os) {
    if (rule.os.name && rule.os.name !== ctx.osName) return false;
    if (rule.os.arch && rule.os.arch !== ctx.arch) return false;
    if (rule.os.version) {
      try {
        if (!new RegExp(rule.os.version).test(os.release())) return false;
      } catch {
        return false;
      }
    }
  }
  if (rule.features) {
    for (const [key, value] of Object.entries(rule.features)) {
      if (ctx.features[key] !== value) return false;
    }
  }
  return true;
}

export function isAllowed(rules: any[] | undefined, ctx: OsContext): boolean {
  if (!rules || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) {
    if (ruleMatches(rule, ctx)) allowed = rule.action === 'allow';
  }
  return allowed;
}

export function mavenToPath(name: string): string {
  const [group, artifact, version, classifier] = String(name).split(':');
  const ext = classifier && classifier.includes('@') ? classifier.split('@')[1] : 'jar';
  const cls = classifier && classifier.includes('@') ? classifier.split('@')[0] : classifier;
  return path.join(
    group.replace(/\./g, '/'),
    artifact,
    version,
    `${artifact}-${version}${cls ? `-${cls}` : ''}.${ext}`
  );
}

export function paths(gameDir: string) {
  return {
    versions: path.join(gameDir, 'versions'),
    libraries: path.join(gameDir, 'libraries'),
    assets: path.join(gameDir, 'assets'),
    indexes: path.join(gameDir, 'assets', 'indexes'),
    objects: path.join(gameDir, 'assets', 'objects')
  };
}

export function clientJarPath(gameDir: string, rootId: string): string {
  return path.join(paths(gameDir).versions, rootId, `${rootId}.jar`);
}

export interface InstallProgress {
  (current: number, total: number, label: string): void;
}

/**
 * Downloads everything Vanilla needs to run: client jar, libraries, assets and log config.
 */
export interface MissingFiles {
  /** Human labels for what has to be downloaded, e.g. "client jar", "18 libraries", "asset index". */
  labels: string[];
  files: string[];
  /**
   * Asset objects that are not on disk. These are sounds and textures, not code: Minecraft starts
   * without them (the online launch always did), so they must never block an offline launch.
   */
  missingAssets: number;
}

/**
 * What this version still needs from the network. A fully installed version reports nothing, which
 * is what makes an offline launch possible.
 */
export function missingVersionFiles(version: any, gameDir: string): MissingFiles {
  const ctx = osContext();
  const p = paths(gameDir);
  const files: string[] = [];
  const labels: string[] = [];
  let missingAssets = 0;
  const rootId = version.rootId || version.id;

  const jar = clientJarPath(gameDir, rootId);
  if (!fs.existsSync(jar)) {
    files.push(jar);
    labels.push('client jar');
  }

  let missingLibs = 0;
  for (const lib of version.libraries || []) {
    if (!isAllowed(lib.rules, ctx)) continue;
    const artifact = lib.downloads?.artifact;
    const dest = artifact?.path
      ? path.join(p.libraries, artifact.path)
      : lib.name
        ? path.join(p.libraries, mavenToPath(lib.name))
        : null;
    if (dest && !fs.existsSync(dest)) {
      missingLibs++;
      files.push(dest);
    }
    const nativeKey = lib.natives?.[ctx.osName];
    if (nativeKey) {
      const classifier = nativeKey.replace('${arch}', process.arch === 'ia32' ? '32' : '64');
      const dl = lib.downloads?.classifiers?.[classifier];
      if (dl?.path) {
        const nativePath = path.join(p.libraries, dl.path);
        if (!fs.existsSync(nativePath)) {
          missingLibs++;
          files.push(nativePath);
        }
      }
    }
  }
  if (missingLibs > 0) labels.push(`${missingLibs} librar${missingLibs === 1 ? 'y' : 'ies'}`);

  const assetIndex = version.assetIndex;
  if (assetIndex?.id) {
    const indexPath = path.join(p.indexes, `${assetIndex.id}.json`);
    if (!fs.existsSync(indexPath)) {
      files.push(indexPath);
      labels.push('asset index');
    } else {
      try {
        const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
        for (const obj of Object.values<any>(index.objects || {})) {
          const objectPath = path.join(p.objects, String(obj.hash).slice(0, 2), String(obj.hash));
          if (!fs.existsSync(objectPath)) missingAssets++;
        }
      } catch {
        // An unreadable index is a real problem: the game cannot build its resource list.
        labels.push('asset index');
      }
    }
  }

  return { labels, files, missingAssets };
}

export async function installVersion(
  gameDir: string,
  versionId: string,
  instanceDir: string,
  onProgress?: (phase: string, current: number, total: number, label: string) => void,
  onLog?: (line: string) => void
): Promise<any> {
  const version = await resolveVersion(versionId);
  const ctx = osContext();
  const p = paths(gameDir);

  // Offline, the only honest outcome for an incomplete install is a precise error: no half
  // downloads, no minutes of timeouts. Missing assets are cosmetic and never block the launch.
  const missing = missingVersionFiles(version, gameDir);
  if (missing.labels.length > 0 && !(await isOnline())) {
    throw new Error(
      `Minecraft ${versionId} is not fully downloaded (missing ${missing.labels.join(', ')}). ` +
        'Connect to the internet once so Infinity can finish installing it — after that it launches offline.'
    );
  }
  if (missing.missingAssets > 0 && !(await isOnline())) {
    onLog?.(
      `Offline — ${missing.missingAssets} sound/texture file${missing.missingAssets === 1 ? ' is' : 's are'} missing; ` +
        'the game still starts. Connect once to fill them in.'
    );
  }

  fs.mkdirSync(path.join(p.versions, versionId), { recursive: true });

  // 1. Client jar (owned by the root version)
  const rootId = version.rootId || versionId;
  if (version.downloads?.client?.url) {
    await downloadFile({
      url: version.downloads.client.url,
      dest: clientJarPath(gameDir, rootId),
      sha1: version.downloads.client.sha1
    });
  }

  // 2. Libraries + natives
  const libTasks: { url: string; dest: string; sha1?: string }[] = [];
  const natives: { path: string; extract?: any }[] = [];
  for (const lib of version.libraries || []) {
    if (!isAllowed(lib.rules, ctx)) continue;
    const artifact = lib.downloads?.artifact;
    if (artifact?.url) {
      libTasks.push({ url: artifact.url, dest: path.join(p.libraries, artifact.path), sha1: artifact.sha1 });
    } else if (lib.url && lib.name) {
      const rel = mavenToPath(lib.name);
      libTasks.push({ url: `${lib.url.replace(/\/$/, '')}/${rel}`, dest: path.join(p.libraries, rel) });
    }
    const nativeKey = lib.natives?.[ctx.osName];
    if (nativeKey) {
      const classifier = nativeKey.replace('${arch}', process.arch === 'ia32' ? '32' : '64');
      const dl = lib.downloads?.classifiers?.[classifier];
      if (dl?.url) {
        const dest = path.join(p.libraries, dl.path);
        libTasks.push({ url: dl.url, dest, sha1: dl.sha1 });
        natives.push({ path: dest, extract: lib.extract });
      }
    }
  }
  onProgress?.('libraries', 0, libTasks.length, 'Libraries');
  await downloadAll(libTasks, (c, t, l) => onProgress?.('libraries', c, t, l));

  // 3. Assets
  const assetIndex = version.assetIndex;
  if (assetIndex?.url) {
    const indexPath = path.join(p.indexes, `${assetIndex.id}.json`);
    await downloadFile({ url: assetIndex.url, dest: indexPath, sha1: assetIndex.sha1 });
    const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    const objectTasks = Object.entries<any>(index.objects || {}).map(([, obj]) => ({
      url: `${RESOURCES_URL}/${obj.hash.slice(0, 2)}/${obj.hash}`,
      dest: path.join(p.objects, obj.hash.slice(0, 2), obj.hash),
      sha1: obj.hash
    }));
    onProgress?.('assets', 0, objectTasks.length, 'Assets');
    await downloadAll(objectTasks, (c, t, l) => onProgress?.('assets', c, t, l));

    if (index.virtual) {
      const virtualDir = path.join(p.assets, 'virtual', index.id);
      for (const [name, obj] of Object.entries<any>(index.objects || {})) {
        const target = path.join(virtualDir, name);
        if (fs.existsSync(target)) continue;
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(path.join(p.objects, obj.hash.slice(0, 2), obj.hash), target);
      }
    }
    if (index.map_to_resources) {
      const resDir = path.join(instanceDir, 'resources');
      for (const [name, obj] of Object.entries<any>(index.objects || {})) {
        const target = path.join(resDir, name);
        if (fs.existsSync(target)) continue;
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(path.join(p.objects, obj.hash.slice(0, 2), obj.hash), target);
      }
    }
  }

  // 4. Logging config
  if (version.logging?.client?.file?.url) {
    await downloadFile({
      url: version.logging.client.file.url,
      dest: path.join(p.assets, 'log_configs', version.logging.client.file.id),
      sha1: version.logging.client.file.sha1
    });
  }

  return { version, natives };
}

/** Extract native libraries into the instance natives folder. */
export function extractNatives(natives: { path: string; extract?: any }[], nativesDir: string): void {
  if (natives.length === 0) return;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const AdmZip = require('adm-zip');
  fs.mkdirSync(nativesDir, { recursive: true });
  for (const nat of natives) {
    if (!fs.existsSync(nat.path)) continue;
    const exclude = new Set(['META-INF/', ...(nat.extract?.exclude || [])]);
    const zip = new AdmZip(nat.path);
    for (const entry of zip.getEntries()) {
      if (entry.isDirectory) continue;
      if ([...exclude].some((ex) => entry.entryName.startsWith(ex))) continue;
      zip.extractEntryTo(entry, nativesDir, false, true);
    }
  }
}

export function supportedVersions(manifest: VersionManifest) {
  return manifest.versions.map((v) => ({ id: v.id, type: v.type, releaseTime: v.releaseTime }));
}
