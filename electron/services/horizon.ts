import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

import { downloadFile, fetchJson, USER_AGENT } from '../http';
import { clientJarPath, getManifest, installVersion, isAllowed, missingVersionFiles, osContext, paths, resolveVersion } from './mojang';
import { downloadAll } from '../http';
import type { Instance, Settings } from '../store';

// ---------------------------------------------------------------------------
// Horizon (Minecraft Rust Edition) — https://github.com/horizon-rust/horizon
// Uses the official Launch API: github.com/horizon-rust/horizon/blob/main/docs/api/
// ---------------------------------------------------------------------------

export interface HorizonBuild {
  /** Stable release tag (e.g. "nightly-2026-10-15") or "nightly" */
  tag: string;
  /** Archive download URL */
  url: string;
  /** Expected SHA256 of the archive (from GitHub release asset) */
  sha256?: string;
  /** Archive filename, e.g. "horizon-windows-x64.zip" */
  archive: string;
  /** Platform this build targets */
  platform: 'windows-x64' | 'windows-arm64' | 'linux-x86_64' | 'macos-x64' | 'macos-arm64';
  /** Minecraft version Horizon was built against (e.g. "26.3") — from --launch-api */
  mcVersion?: string;
  /** Java major version required — from --launch-api */
  javaMajor?: number;
  /** When this build was published */
  publishedAt?: string;
}

export interface HorizonStatus {
  installed: boolean;
  buildTag?: string;
  mcVersion?: string;
  javaMajor?: number;
  prepareStatus?: 'ready' | 'stale' | 'missing';
  prepareDir?: string;
  error?: string;
}

export interface PrepareProgress {
  (current: number, total: number, label: string): void;
}

// ---------------------------------------------------------------------------
// Platform detection
// ---------------------------------------------------------------------------

function platformForHost(): HorizonBuild['platform'] {
  const arch = process.arch;
  if (process.platform === 'win32') {
    return arch === 'arm64' ? 'windows-arm64' : 'windows-x64';
  }
  if (process.platform === 'darwin') {
    return arch === 'arm64' ? 'macos-arm64' : 'macos-x64';
  }
  if (process.platform === 'linux') {
    return 'linux-x86_64';
  }
  throw new Error(`Unsupported platform: ${process.platform}`);
}

function archiveForPlatform(platform: HorizonBuild['platform']): string {
  if (platform === 'windows-x64') return 'horizon-windows-x64.zip';
  if (platform === 'windows-arm64') return 'horizon-windows-arm64.zip';
  if (platform === 'linux-x86_64') return 'horizon-linux-x86_64.tar.gz';
  if (platform === 'macos-x64') return 'horizon-macos-x64.zip';
  if (platform === 'macos-arm64') return 'horizon-macos-arm64.zip';
  throw new Error(`Unknown platform: ${platform}`);
}

// ---------------------------------------------------------------------------
// GitHub releases — list Horizon builds
// ---------------------------------------------------------------------------

const GITHUB_API = 'https://api.github.com/repos/horizon-rust/horizon/releases';

/** GitHub writes the checksum as "sha256:<hex>"; older releases have no digest. */
function digestToHex(digest: unknown): string | undefined {
  const text = String(digest || '');
  return text.startsWith('sha256:') ? text.slice(7).toLowerCase() : undefined;
}

export async function listReleases(): Promise<HorizonBuild[]> {
  const data = await fetchJson<{ tag_name: string; assets: { name: string; browser_download_url: string; digest?: string; sha256?: string }[]; published_at: string }[]>(
    `${GITHUB_API}?per_page=60`,
    { headers: { 'User-Agent': USER_AGENT } }
  );

  const platform = platformForHost();
  const archiveName = archiveForPlatform(platform);

  // Only the game builds are useful here. The same repository also publishes the Horizon launcher
  // (`launcher@0.2.x`), which this launcher must not install as the game.
  const builds: HorizonBuild[] = [];
  for (const rel of data) {
    const tag = String(rel.tag_name || '');
    if (tag !== 'nightly' && !tag.startsWith('nightly-')) continue;
    const asset = (rel.assets || []).find((a) => a.name === archiveName);
    if (!asset) continue;
    builds.push({
      tag,
      url: asset.browser_download_url,
      sha256: digestToHex(asset.digest) || asset.sha256,
      archive: asset.name,
      platform,
      publishedAt: rel.published_at
    });
    if (builds.length >= 10) break;
  }

  // The rolling `nightly` release is the newest build; dated ones follow, newest first.
  builds.sort((a, b) => {
    const aRolling = a.tag === 'nightly' ? 0 : 1;
    const bRolling = b.tag === 'nightly' ? 0 : 1;
    if (aRolling !== bRolling) return aRolling - bRolling;
    return (b.publishedAt || '').localeCompare(a.publishedAt || '');
  });

  return builds;
}

// ---------------------------------------------------------------------------
// Binary resolution
// ---------------------------------------------------------------------------

export function horizonRoot(horizonDir: string): string {
  return horizonDir;
}

export function buildDir(horizonDir: string): string {
  return path.join(horizonDir, 'horizon');
}

export function clientPath(horizonDir: string): string {
  return process.platform === 'win32'
    ? path.join(buildDir(horizonDir), 'horizon-client.exe')
    : path.join(buildDir(horizonDir), 'horizon-client');
}

export function preparePath(horizonDir: string): string {
  return process.platform === 'win32'
    ? path.join(buildDir(horizonDir), 'horizon-prepare.exe')
    : path.join(buildDir(horizonDir), 'horizon-prepare');
}

export function isInstalled(horizonDir: string): boolean {
  return fs.existsSync(clientPath(horizonDir)) && fs.existsSync(preparePath(horizonDir));
}

/**
 * The goal build pins its Minecraft version in research-lock.json, beside the binaries. Horizon
 * does not answer `--launch-api`; this file is the build's own statement of what it needs.
 */
function readResearchLock(horizonDir: string): { mcVersion?: string; javaMajor?: number } {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(buildDir(horizonDir), 'research-lock.json'), 'utf8'));
    const mc = raw?.minecraft || {};
    return {
      mcVersion: mc.version ? String(mc.version) : undefined,
      javaMajor: mc.java_major ? Number(mc.java_major) : undefined
    };
  } catch {
    return {};
  }
}

export async function readBuildInfo(horizonDir: string): Promise<{ tag?: string; mcVersion?: string; javaMajor?: number }> {
  const lock = readResearchLock(horizonDir);
  return { mcVersion: lock.mcVersion, javaMajor: lock.javaMajor };
}

/** What the installed build says it is and what it needs. Read fresh from the build folder. */
export async function buildApi(horizonDir: string): Promise<{ mcVersion?: string; javaMajor?: number; schema?: number; tag?: string }> {
  const lock = readResearchLock(horizonDir);
  return { mcVersion: lock.mcVersion, javaMajor: lock.javaMajor };
}

/** Folder Horizon's Prepare fills with the game's extracted resources. */
export function preparedDirFor(horizonDir: string, mcVersion: string): string {
  return path.join(buildDir(horizonDir), '.local', 'horizon-client', mcVersion);
}

// ---------------------------------------------------------------------------
// Unpacking builds
// ---------------------------------------------------------------------------

export async function installBuild(horizonDir: string, build: HorizonBuild, onProgress?: (current: number, total: number, label: string) => void): Promise<string> {
  const destDir = buildDir(horizonDir);
  const tmpDir = path.join(horizonDir, '.tmp');
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });
  const archivePath = path.join(tmpDir, build.archive);
  const extractDir = path.join(tmpDir, 'extract');

  try {
    await downloadFile({ url: build.url, dest: archivePath });
    onProgress?.(1, 2, 'Downloaded');

    // The release page lists each archive's SHA-256. Check the bytes before running any of them.
    if (build.sha256) {
      const hash = crypto.createHash('sha256').update(fs.readFileSync(archivePath)).digest('hex');
      if (hash !== build.sha256.toLowerCase()) {
        throw new Error('The Horizon download is damaged (checksum mismatch). Try again.');
      }
    }

    fs.mkdirSync(extractDir, { recursive: true });
    if (build.archive.endsWith('.zip')) {
      await unpackZip(archivePath, extractDir);
    } else {
      await unpackTarGz(archivePath, extractDir);
    }
    onProgress?.(2, 2, 'Unpacked');

    // Archives hold one top-level folder (horizon-windows-x64/). Find the folder with the binaries
    // so the rest of the launcher always looks in the same place.
    const root = findBuildRoot(extractDir);
    if (!root) throw new Error('The Horizon archive does not contain horizon-client');

    fs.rmSync(destDir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(destDir), { recursive: true });
    fs.renameSync(root, destDir);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  if (!isInstalled(horizonDir)) {
    throw new Error('Installed build does not contain horizon-client and horizon-prepare');
  }

  return destDir;
}

/** Finds the folder that holds the game binaries, at most two levels deep. */
function findBuildRoot(dir: string, depth = 0): string | null {
  const client = process.platform === 'win32' ? 'horizon-client.exe' : 'horizon-client';
  const prepare = process.platform === 'win32' ? 'horizon-prepare.exe' : 'horizon-prepare';
  if (fs.existsSync(path.join(dir, client)) && fs.existsSync(path.join(dir, prepare))) {
    return dir;
  }
  if (depth >= 2) return null;
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = findBuildRoot(path.join(dir, entry.name), depth + 1);
    if (found) return found;
  }
  return null;
}

function unpackZip(archive: string, dest: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const AdmZip = require('adm-zip');
    try {
      const zip = new AdmZip(archive);
      zip.extractAllTo(dest, true);
      resolve();
    } catch (err) {
      reject(err);
    }
  });
}

function unpackTarGz(archive: string, dest: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('tar', ['-xzf', archive, '-C', dest], { windowsHide: true });
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => {
      if (code === 0 || code === 1) resolve(); // tar sometimes exits 1 on warnings
      else reject(new Error(`tar failed: ${err || code}`));
    });
    child.on('error', reject);
  });
}

// ---------------------------------------------------------------------------
// Prepare
// ---------------------------------------------------------------------------

/**
 * Runs Horizon's own Prepare. It imports the pinned game files from the Minecraft folder, extracts
 * the client's data, and writes the resources to <build>/.local/horizon-client/<version>.
 * The first run takes several minutes, so it must never be cut short by a short timeout.
 */
export async function runPrepare(
  horizonDir: string,
  options: {
    /** The Minecraft folder that holds the version, client jar, libraries and assets. */
    minecraftDir: string;
    /** The pinned 26.3 server jar Prepare reads once. */
    serverJar: string;
    onProgress?: PrepareProgress;
  }
): Promise<void> {
  const prepare = preparePath(horizonDir);
  if (!fs.existsSync(prepare)) throw new Error('horizon-prepare not found');

  const args = [
    '--prepare',
    '--root',
    buildDir(horizonDir),
    '--minecraft-dir',
    options.minecraftDir,
    '--server-jar',
    options.serverJar
  ];

  await new Promise<void>((resolve, reject) => {
    const child = spawn(prepare, args, { windowsHide: true });
    let lastLine = '';

    const read = (d: Buffer | string) => {
      for (const raw of String(d).split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        lastLine = line;
        options.onProgress?.(0, 100, line.slice(0, 120));
      }
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);

    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Horizon Prepare stopped: ${lastLine || `exit code ${code}`}`));
    });
    child.on('error', reject);
    setTimeout(() => child.kill(), 45 * 60_000).unref(); // exporting the game can take many minutes
  });
}

// ---------------------------------------------------------------------------
// Check prepared
// ---------------------------------------------------------------------------

/** True when Horizon's Prepare finished and the resources the client reads are on disk. */
export async function checkPrepared(_horizonDir: string, preparedDir: string): Promise<boolean> {
  return [
    path.join(preparedDir, 'facts.json'),
    path.join(preparedDir, 'pack.png'),
    path.join(preparedDir, 'horizon-resources.json'),
    path.join(preparedDir, 'assets', 'minecraft', 'textures'),
    path.join(preparedDir, 'assets', 'minecraft', 'lang'),
    path.join(preparedDir, 'assets', 'minecraft', 'textures', 'gui', 'title', 'background', 'panorama_0.png')
  ].every((file) => fs.existsSync(file));
}

// ---------------------------------------------------------------------------
// Launch
// ---------------------------------------------------------------------------

export interface HorizonLaunchOptions {
  /** Folder where horizon-prepare output lives */
  preparedDir: string;
  /** Instance/game directory */
  gameDir: string;
  /** Window width */
  width: number;
  /** Window height */
  height: number;
  /** Session JSON: {name, uuid, access_token, user_type}. Offline accounts only need the name. */
  sessionJson: string;
  /** Player name for the game window and single player. */
  playerName?: string;
  /** Renderer Horizon uses: Vulkan when the PC has it, OpenGL when it does not. */
  graphicsApi?: 'vulkan' | 'opengl';
  /** Optional world for quick play */
  quickPlaySingleplayer?: string;
  /** Optional multiplayer host */
  quickPlayMultiplayer?: string;
}

export interface HorizonLaunchResult {
  pid?: number;
  command: string;
}

export async function launchHorizon(
  horizonDir: string,
  options: HorizonLaunchOptions,
  events: {
    onLog?: (stream: 'stdout' | 'stderr', line: string) => void;
    onExit?: (code: number | null) => void;
  } = {}
): Promise<HorizonLaunchResult> {
  const client = clientPath(horizonDir);
  if (!fs.existsSync(client)) throw new Error('horizon-client not found');

  let playerName = options.playerName || '';
  let offline = true;
  try {
    const parsed = JSON.parse(options.sessionJson);
    if (parsed && typeof parsed.name === 'string' && parsed.name) playerName = parsed.name;
    const token = typeof parsed?.access_token === 'string' ? parsed.access_token : '';
    offline = !token || token === '0';
  } catch {
    /* keep the name we were given */
  }

  const args = [
    '--resources', options.preparedDir,
    '--width', String(options.width),
    '--height', String(options.height)
  ];
  if (playerName) args.push('--name', playerName);

  // Horizon reads a signed-in account from a file once and deletes it. An offline account needs
  // no session: the player name is enough. Keep the folder in HORIZON_HOME so saves and options
  // stay in this instance's own game folder.
  let sessionFile: string | undefined;
  if (!offline) {
    sessionFile = path.join(options.gameDir, `.horizon-session-${process.pid}-${Date.now()}.json`);
    fs.writeFileSync(sessionFile, options.sessionJson, { mode: 0o600 });
    args.push('--session-file', sessionFile);
  }

  if (options.quickPlaySingleplayer) {
    args.push('--quickPlaySingleplayer', options.quickPlaySingleplayer);
  }
  if (options.quickPlayMultiplayer) {
    args.push('--quickPlayMultiplayer', options.quickPlayMultiplayer);
  }

  const command = `${client} ${args.join(' ')}`;

  const child = spawn(client, args, {
    windowsHide: false,
    cwd: options.gameDir,
    env: {
      ...process.env,
      HORIZON_HOME: options.gameDir,
      ...(options.graphicsApi ? { HORIZON_GRAPHICS_API: options.graphicsApi } : {})
    }
  });

  child.stdout.on('data', (d) => {
    const lines = String(d).split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      events.onLog?.('stdout', line);
    }
  });

  child.stderr.on('data', (d) => {
    const lines = String(d).split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      events.onLog?.('stderr', line);
    }
  });

      child.on('error', (err) => events.onLog?.('stderr', `Failed to start Horizon: ${err.message}`));

  child.on('close', (code) => {
    if (sessionFile) {
      try {
        fs.rmSync(sessionFile, { force: true });
      } catch {
        /* Horizon normally deletes it itself */
      }
    }
    events.onExit?.(code);
  });

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      resolve({ pid: child.pid, command });
    }, 3000);

    child.on('spawn', () => {
      clearTimeout(timeout);
      resolve({ pid: child.pid, command });
    });

    child.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

// ---------------------------------------------------------------------------
// Status check
// ---------------------------------------------------------------------------

export async function horizonStatus(horizonDir: string, instanceDir?: string): Promise<HorizonStatus> {
  const installed = isInstalled(horizonDir);
  if (!installed) {
    return { installed: false, error: 'Horizon not installed' };
  }

  try {
    const info = await buildApi(horizonDir);
    const preparedDir = info.mcVersion ? preparedDirFor(horizonDir, info.mcVersion) : path.join(horizonDir, 'prepared');
    let prepareStatus: 'ready' | 'stale' | 'missing' = 'missing';

    if (fs.existsSync(preparedDir)) {
      const check = await checkPrepared(horizonDir, preparedDir);
      prepareStatus = check ? 'ready' : 'stale';
    }

    return {
      installed: true,
      buildTag: info.tag,
      mcVersion: info.mcVersion,
      javaMajor: info.javaMajor,
      prepareStatus,
      prepareDir: preparedDir
    };
  } catch (err) {
    return {
      installed: true,
      error: (err as Error).message
    };
  }
}

// ---------------------------------------------------------------------------
// Minecraft files helper — Horizon needs the user's own Minecraft: Java Edition
// ---------------------------------------------------------------------------

export function findMinecraftDir(settingsGameDir: string): string | null {
  // Horizon uses the user's existing Minecraft installation.
  // We check the standard locations.
  const home = process.env.APPDATA || process.env.HOME || '';
  if (!home) return null;

  if (process.platform === 'win32') {
    const legacy = path.join(home, 'Minecraft');
    if (fs.existsSync(path.join(legacy, 'versions'))) return legacy;
    // Windows Store / Bedrock won't help; Horizon needs Java Edition
  }

  // Check the launcher's own game dir
  if (fs.existsSync(path.join(settingsGameDir, 'versions'))) {
    return settingsGameDir;
  }

  return null;
}

/**
 * Downloads the Minecraft version that the installed Horizon build reads (its version JSON, client
 * jar, libraries and assets) and the server jar preparation needs once. Files land in the normal
 * game folder, so the same copy serves Java and Horizon instances.
 */
export async function ensureMinecraftFiles(
  horizonDir: string,
  minecraftDir: string,
  mcVersion: string,
  onProgress?: PrepareProgress
): Promise<{ serverJar: string; versionJson: string }> {
  let version: any;
  try {
    version = await resolveVersion(mcVersion);
  } catch {
    throw new Error(`Minecraft ${mcVersion} is not in the version list. Check your internet connection and try again.`);
  }

  const missing = missingVersionFiles(version, minecraftDir);
  if (missing.labels.length > 0) {
    onProgress?.(0, 100, `Downloading Minecraft ${mcVersion}`);
    await installVersion(
      minecraftDir,
      mcVersion,
      path.join(horizonDir, 'game'),
      (_phase, current, total, label) => onProgress?.(current, total, label || `Minecraft ${mcVersion}`),
      (line) => onProgress?.(0, 100, line)
    );
  }

  // Horizon checks the version JSON against its own pin, and this launcher writes a merged copy
  // into the game folder. Keep Mojang's own bytes in the Horizon folder and give Prepare that file.
  const manifest = await getManifest();
  const entry = manifest.versions.find((row) => row.id === mcVersion);
  if (!entry) throw new Error(`Minecraft ${mcVersion} is not in Mojang's version list.`);
  const versionJson = path.join(horizonDir, `minecraft-${mcVersion}.json`);
  if (!fs.existsSync(versionJson)) {
    onProgress?.(0, 100, 'Downloading the version file');
    await downloadFile({ url: entry.url, dest: versionJson });
  }

  // The server jar is not part of a client install. Prepare needs it the first time only.
  const server = version.downloads?.server;
  const serverJar = path.join(horizonDir, `server-${mcVersion}.jar`);
  if (!fs.existsSync(serverJar)) {
    if (!server?.url) throw new Error(`Minecraft ${mcVersion} has no server jar to prepare with.`);
    onProgress?.(0, 100, 'Downloading the server jar');
    await downloadFile({ url: server.url, dest: serverJar, sha1: server.sha1 });
  }
  return { serverJar, versionJson };
}

function versionJsonRootId(versionJson: string): string | undefined {
  try {
    const json = JSON.parse(fs.readFileSync(versionJson, 'utf8'));
    return typeof json.id === 'string' ? json.id : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Installs the Minecraft files the build needs, then runs Horizon's own Prepare. This is what makes
 * a Rust Edition instance playable; it takes minutes the first time and is quick after that.
 */
const RESOURCES_URL = 'https://resources.download.minecraft.net';

/**
 * Downloads every file a version JSON describes into the game folder, so Horizon can read them
 * even when the player has never run this Minecraft version before. Assets are limited to the
 * index plus objects; sounds and textures download in the background-friendly pool.
 */
async function installFromVersionJson(
  version: any,
  gameDir: string,
  onProgress?: PrepareProgress
): Promise<void> {
  const ctx = osContext();
  const p = paths(gameDir);
  const rootId = String(version.id);

  // Client jar.
  if (version.downloads?.client?.url) {
    onProgress?.(0, 100, 'Downloading the client');
    await downloadFile({
      url: version.downloads.client.url,
      dest: clientJarPath(gameDir, rootId),
      sha1: version.downloads.client.sha1
    });
  }

  // Libraries + natives.
  const libTasks: { url: string; dest: string; sha1?: string }[] = [];
  for (const lib of version.libraries || []) {
    if (!isAllowed(lib.rules, ctx)) continue;
    const artifact = lib.downloads?.artifact;
    if (artifact?.url) {
      libTasks.push({ url: artifact.url, dest: path.join(p.libraries, artifact.path), sha1: artifact.sha1 });
    }
    const nativeKey = lib.natives?.[ctx.osName];
    if (nativeKey) {
      const classifier = nativeKey.replace('${arch}', process.arch === 'ia32' ? '32' : '64');
      const dl = lib.downloads?.classifiers?.[classifier];
      if (dl?.url) {
        libTasks.push({ url: dl.url, dest: path.join(p.libraries, dl.path), sha1: dl.sha1 });
      }
    }
  }
  if (libTasks.length > 0) {
    onProgress?.(0, 100, `Downloading ${libTasks.length} libraries`);
    await downloadAll(libTasks, (done, total, label) => onProgress?.(Math.round((done / total) * 100), 100, label));
  }

  // Assets.
  const assetIndex = version.assetIndex;
  if (assetIndex?.url) {
    const indexPath = path.join(p.indexes, `${assetIndex.id}.json`);
    onProgress?.(0, 100, 'Downloading the asset index');
    await downloadFile({ url: assetIndex.url, dest: indexPath, sha1: assetIndex.sha1 });
    try {
      const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
      const objectTasks = Object.entries<any>(index.objects || {}).map(([, obj]) => ({
        url: `${RESOURCES_URL}/${String(obj.hash).slice(0, 2)}/${obj.hash}`,
        dest: path.join(p.objects, String(obj.hash).slice(0, 2), String(obj.hash)),
        sha1: String(obj.hash)
      }));
      if (objectTasks.length > 0) {
        onProgress?.(0, 100, `Downloading ${objectTasks.length} assets`);
        await downloadAll(objectTasks, (done, total, label) =>
          onProgress?.(Math.round((done / total) * 100), 100, label)
        );
      }
      if (index.virtual) {
        const virtualDir = path.join(p.assets, 'virtual', index.id);
        for (const [name, obj] of Object.entries<any>(index.objects || {})) {
          const target = path.join(virtualDir, name);
          if (fs.existsSync(target)) continue;
          fs.mkdirSync(path.dirname(target), { recursive: true });
          const source = path.join(p.objects, String(obj.hash).slice(0, 2), String(obj.hash));
          if (fs.existsSync(source)) fs.copyFileSync(source, target);
        }
      }
    } catch {
      /* an asset problem must not block Prepare */
    }
  }

  // Logging config.
  if (version.logging?.client?.file?.url) {
    await downloadFile({
      url: version.logging.client.file.url,
      dest: path.join(p.assets, 'log_configs', version.logging.client.file.id),
      sha1: version.logging.client.file.sha1
    });
  }
}

export async function prepareHorizon(
  horizonDir: string,
  settings: Settings,
  onProgress?: PrepareProgress
): Promise<{ preparedDir: string; mcVersion?: string }> {
  if (!isInstalled(horizonDir)) throw new Error('Install a Horizon build first.');
  const info = await buildApi(horizonDir);
  if (!info.mcVersion) throw new Error('The Horizon build did not say which Minecraft version it needs.');
  const mcVersion = String(info.mcVersion);
  const gameDir = String(settings.gameDir || path.join(horizonDir, 'game'));
  const p = paths(gameDir);
  fs.mkdirSync(path.join(p.versions, mcVersion), { recursive: true });
  fs.mkdirSync(p.libraries, { recursive: true });
  fs.mkdirSync(p.assets, { recursive: true });
  const preparedDir = preparedDirFor(horizonDir, mcVersion);

  const knownPinned: Record<string, string> = {
    '26.3': 'https://piston-meta.mojang.com/v1/packages/11f1aefe473eefba0af62e3286c33b692807b2eb/26.3.json'
  };

  let versionJsonPath = path.join(horizonDir, `minecraft-${mcVersion}-pinned.json`);
  if (!fs.existsSync(versionJsonPath)) {
    const pinnedUrl = knownPinned[mcVersion];
    if (pinnedUrl) {
      onProgress?.(0, 100, 'Downloading the Minecraft version file Horizon expects');
      await downloadFile({ url: pinnedUrl, dest: versionJsonPath });
    } else {
      const manifest = await getManifest();
      const entry = manifest.versions.find((row) => row.id === mcVersion);
      if (!entry) throw new Error(`Minecraft ${mcVersion} is not in Mojang's version list.`);
      versionJsonPath = path.join(horizonDir, `minecraft-${mcVersion}.json`);
      if (!fs.existsSync(versionJsonPath)) {
        onProgress?.(0, 100, 'Downloading the version file');
        await downloadFile({ url: entry.url, dest: versionJsonPath });
      }
    }
  }

  let versionJson = JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'));

  // Horizon Prepare reads the version file from the Minecraft folder by its id. Write the exact
  // bytes it accepts there, next to the client jar and libraries.
  const installVersionJson = () => {
    fs.writeFileSync(path.join(p.versions, mcVersion, `${mcVersion}.json`), fs.readFileSync(versionJsonPath));
  };
  installVersionJson();

  const serverJar = path.join(horizonDir, `server-${mcVersion}.jar`);
  const ensureServer = async () => {
    if (fs.existsSync(serverJar) || !versionJson.downloads?.server?.url) return;
    onProgress?.(0, 100, 'Downloading the server jar');
    await downloadFile({ url: versionJson.downloads.server.url, dest: serverJar, sha1: versionJson.downloads.server.sha1 });
  };
  await ensureServer();

  onProgress?.(0, 100, 'Downloading Minecraft files');
  await installFromVersionJson(versionJson, gameDir, onProgress);

  const run = async () => {
    onProgress?.(0, 100, 'Preparing Horizon files');
    await runPrepare(horizonDir, { minecraftDir: gameDir, serverJar, onProgress });
  };

  try {
    await run();
  } catch (err) {
    const message = String((err as Error).message || '');
    const pinned = message.match(/https:\/\/piston-meta\.mojang\.com\/v1\/packages\/[a-f0-9]{40}\/[^\s]+\.json/);
    if (!pinned) throw err;
    const pinnedPath = path.join(horizonDir, `minecraft-${mcVersion}-pinned.json`);
    onProgress?.(0, 100, 'Downloading the Minecraft version file Horizon expects');
    await downloadFile({ url: pinned[0], dest: pinnedPath });
    versionJsonPath = pinnedPath;
    versionJson = JSON.parse(fs.readFileSync(pinnedPath, 'utf8'));
    installVersionJson();
    await ensureServer();
    await installFromVersionJson(versionJson, gameDir, onProgress);
    await run();
  }

  if (!(await checkPrepared(horizonDir, preparedDir))) {
    throw new Error('Horizon Prepare finished, but its files are still incomplete. Try again.');
  }
  return { preparedDir, mcVersion: info.mcVersion };
}
