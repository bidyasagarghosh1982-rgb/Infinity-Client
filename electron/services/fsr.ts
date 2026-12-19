import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { fetchJson, sha1File, downloadFile } from '../http';
import * as clientsettings from './clientsettings';
import {
  FSR_MOD_ID,
  FSR_SLUG,
  compatibility,
  describeTarget,
  isFsrJarName,
  parseFabricManifest,
  pickCompatible,
  preferredFile,
  statusLabel,
  type FabricManifest,
  type FsrStatus,
  type FsrTarget,
  type FsrVersionMeta
} from './fsrmatch';

/**
 * The FSR upscaler (FSR Reloaded) for Fabric/Quilt instances.
 *
 * An FSR jar only helps — and only avoids crashing the game — when the exact build supports the
 * instance's Minecraft version and loader. This module proves that from two real sources: the
 * jar in mods/ is hashed and looked up in Modrinth's file index, and the compatibility comes from
 * that version's published metadata (falling back to the jar's own fabric.mod.json when Modrinth
 * has never seen the file). A wrong or unusable jar is swapped for the compatible build, or moved
 * out of mods/ when the project publishes nothing for that Minecraft version.
 */
const BASE = 'https://api.modrinth.com/v2';

export interface FsrInstance extends FsrTarget {
  dir: string;
}

export interface FsrJar {
  file: string;
  path: string;
  sizeBytes: number;
  sha1: string | null;
  manifest: FabricManifest | null;
  version: FsrVersionMeta | null;
}

export interface FsrCandidate {
  versionNumber: string;
  versionType: string;
  filename: string;
  url: string;
  size: number | null;
  sha1: string | null;
  gameVersions: string[];
  loaders: string[];
}

export interface FsrState {
  name: string;
  loader: string;
  mcVersion: string;
  status: FsrStatus;
  statusLabel: string;
  /** An FSR jar exists in mods/ (whether or not it fits). */
  installed: boolean;
  /** Installed and its metadata lists this Minecraft version and loader. */
  compatible: boolean;
  jar: string | null;
  version: string | null;
  gameVersions: string[];
  loaders: string[];
  /** Where the verdict came from: Modrinth metadata, the jar manifest, or only the file name. */
  source: 'modrinth' | 'manifest' | 'filename';
  requested: boolean;
  reason: string;
  candidate: FsrCandidate | null;
  /** Other FSR jars in mods/ that should not be there. */
  extras: string[];
}

export interface FsrRepairResult {
  action: 'none' | 'installed' | 'replaced' | 'removed' | 'unavailable' | 'failed' | 'unsupported-loader';
  ok: boolean;
  message: string;
  detail: string[];
  state: FsrState;
}

function modsDir(instance: FsrInstance): string {
  return path.join(instance.dir, 'mods');
}

function isSupportedLoader(loader: string): boolean {
  return loader === 'fabric' || loader === 'quilt';
}

function readManifest(file: string): FabricManifest | null {
  try {
    const zip = new AdmZip(file);
    const entry = zip.getEntry('fabric.mod.json');
    if (!entry) return null;
    return parseFabricManifest(entry.getData().toString('utf8'));
  } catch {
    return null;
  }
}

/** Every jar in mods/ that is FSR Reloaded — by its manifest id, not by its name. */
export function findFsrJars(dir: string): FsrJar[] {
  const mods = path.join(dir, 'mods');
  let names: string[] = [];
  try {
    names = fs.readdirSync(mods).filter((name) => name.toLowerCase().endsWith('.jar'));
  } catch {
    return [];
  }
  const jars: FsrJar[] = [];
  for (const name of names) {
    const file = path.join(mods, name);
    let manifest: FabricManifest | null = null;
    const named = isFsrJarName(name);
    // A renamed jar still has to prove what it is, and an oddly named one is caught by its id.
    if (named || names.length <= 250) manifest = readManifest(file);
    const isFsr = manifest ? manifest.id === FSR_MOD_ID || named : named;
    if (!isFsr) continue;
    let sizeBytes = 0;
    try {
      sizeBytes = fs.statSync(file).size;
    } catch {
      continue;
    }
    jars.push({ file: name, path: file, sizeBytes, sha1: sha1File(file), manifest, version: null });
  }
  return jars;
}

async function lookupInstalledVersion(jar: FsrJar): Promise<FsrVersionMeta | null> {
  if (!jar.sha1) return null;
  try {
    return await fetchJson<FsrVersionMeta>(`${BASE}/version_file/${jar.sha1}`, {}, 0);
  } catch {
    return null;
  }
}

/**
 * All published builds for this Minecraft version. `null` means Modrinth could not be reached —
 * which is very different from "the project has no build", and must never trigger a removal.
 */
async function publishedVersions(mcVersion: string): Promise<FsrVersionMeta[] | null> {
  try {
    return await fetchJson<FsrVersionMeta[]>(
      `${BASE}/project/${FSR_SLUG}/version?game_versions=${encodeURIComponent(JSON.stringify([mcVersion]))}`,
      {},
      1
    );
  } catch {
    return null;
  }
}

async function allVersions(): Promise<FsrVersionMeta[] | null> {
  try {
    return await fetchJson<FsrVersionMeta[]>(`${BASE}/project/${FSR_SLUG}/version`, {}, 1);
  } catch {
    return null;
  }
}

export function summarisePublished(versions: FsrVersionMeta[]): string {
  const gameVersions = [...new Set(versions.flatMap((version) => version.game_versions))];
  const loaders = [...new Set(versions.flatMap((version) => version.loaders))];
  if (gameVersions.length === 0) return 'no builds at all';
  return `${gameVersions.join(', ')} (loaders: ${loaders.join(', ')})`;
}

function toCandidate(version: FsrVersionMeta): FsrCandidate | null {
  const file = preferredFile(version);
  if (!file) return null;
  return {
    versionNumber: version.version_number,
    versionType: version.version_type || 'unknown',
    filename: file.filename,
    url: file.url,
    size: typeof file.size === 'number' ? file.size : null,
    sha1: file.hashes?.sha1 || null,
    gameVersions: version.game_versions,
    loaders: version.loaders
  };
}

export async function findCompatibleBuild(instance: FsrInstance): Promise<FsrCandidate | null> {
  if (!isSupportedLoader(instance.loader)) return null;
  const versions = await publishedVersions(instance.mcVersion);
  if (!versions) return null;
  const picked = pickCompatible(versions, instance);
  return picked ? toCandidate(picked) : null;
}

/**
 * Reads the real state of mods/ for this instance: which FSR jar is there, what build it is
 * (Modrinth hash → version metadata) and whether that build lists this Minecraft version/loader.
 */
export async function inspectFsr(instance: FsrInstance, requested = false): Promise<FsrState> {
  const base = {
    name: instance.name,
    loader: instance.loader,
    mcVersion: instance.mcVersion,
    requested
  };
  if (!isSupportedLoader(instance.loader)) {
    return {
      ...base,
      status: 'unsupported-loader',
      statusLabel: statusLabel('unsupported-loader'),
      installed: false,
      compatible: false,
      jar: null,
      version: null,
      gameVersions: [],
      loaders: [],
      source: 'filename',
      reason: `FSR Reloaded is a Fabric/Quilt client mod, so a ${instance.loader} instance cannot load it.`,
      candidate: null,
      extras: []
    };
  }

  const jars = findFsrJars(instance.dir);
  const versions = await publishedVersions(instance.mcVersion);
  const reachable = versions !== null;
  const picked = versions ? pickCompatible(versions, instance) : null;
  const candidate = picked ? toCandidate(picked) : null;
  const offlineReason =
    `Modrinth could not be reached, so FSR's ${describeTarget(instance)} support cannot be checked right now. ` +
    'Nothing was installed or removed.';

  if (jars.length === 0) {
    if (!reachable) {
      return {
        ...base,
        status: 'offline',
        statusLabel: statusLabel('offline'),
        installed: false,
        compatible: false,
        jar: null,
        version: null,
        gameVersions: [],
        loaders: [],
        source: 'filename',
        reason: offlineReason,
        candidate: null,
        extras: []
      };
    }
    const reason = candidate
      ? `FSR Reloaded is not installed. Build ${candidate.versionNumber} is published for ${describeTarget(instance)}.`
      : `No FSR Reloaded build exists for ${describeTarget(instance)}, so nothing can be installed. ` +
        `The project publishes ${summarisePublished(versions!)}.`;
    return {
      ...base,
      status: candidate ? 'missing' : 'unavailable',
      statusLabel: statusLabel(candidate ? 'missing' : 'unavailable'),
      installed: false,
      compatible: false,
      jar: null,
      version: null,
      gameVersions: [],
      loaders: [],
      source: 'filename',
      reason,
      candidate,
      extras: []
    };
  }

  const primary = jars[0];
  primary.version = await lookupInstalledVersion(primary);
  const extras = jars.slice(1).map((jar) => jar.file);

  if (!reachable) {
    const verdict = primary.version ? compatibility(primary.version, instance) : null;
    if (verdict?.compatible) {
      return {
        ...base,
        status: 'ok',
        statusLabel: statusLabel('ok'),
        installed: true,
        compatible: true,
        jar: primary.file,
        version: primary.version!.version_number,
        gameVersions: primary.version!.game_versions,
        loaders: primary.version!.loaders,
        source: 'modrinth',
        reason: verdict.reason,
        candidate,
        extras
      };
    }
    return {
      ...base,
      status: 'offline',
      statusLabel: statusLabel('offline'),
      installed: true,
      compatible: false,
      jar: primary.file,
      version: primary.version?.version_number || primary.manifest?.version || null,
      gameVersions: primary.version?.game_versions || [],
      loaders: primary.version?.loaders || [],
      source: primary.version ? 'modrinth' : primary.manifest ? 'manifest' : 'filename',
      reason: `The installed jar (${primary.file}) cannot be checked against Modrinth while the network is unavailable. Nothing was changed.`,
      candidate: null,
      extras
    };
  }

  if (primary.version) {
    const verdict = compatibility(primary.version, instance);
    const reason = verdict.compatible
      ? verdict.reason
      : `Build ${primary.version.version_number} is installed but ${verdict.reason}` +
        (candidate ? ` Build ${candidate.versionNumber} does support it.` : ' No compatible build is published.');
    return {
      ...base,
      status: verdict.compatible ? 'ok' : 'incompatible',
      statusLabel: statusLabel(verdict.compatible ? 'ok' : 'incompatible'),
      installed: true,
      compatible: verdict.compatible,
      jar: primary.file,
      version: primary.version.version_number,
      gameVersions: primary.version.game_versions,
      loaders: primary.version.loaders,
      source: 'modrinth',
      reason,
      candidate,
      extras
    };
  }

  const manifest = primary.manifest;
  const reason = manifest
    ? `The installed jar (${primary.file}) is not in Modrinth's file index, so its ` +
      `${describeTarget(instance)} support cannot be verified from metadata` +
      (manifest.minecraft ? ` (its manifest asks for Minecraft ${manifest.minecraft})` : '') +
      (candidate ? `. Build ${candidate.versionNumber} is published for ${describeTarget(instance)}.` : '.')
    : `The installed jar (${primary.file}) has no readable fabric.mod.json and is not in Modrinth's file index, ` +
      `so it cannot be verified for ${describeTarget(instance)}.`;
  return {
    ...base,
    status: 'unverified',
    statusLabel: statusLabel('unverified'),
    installed: true,
    compatible: false,
    jar: primary.file,
    version: manifest?.version || null,
    gameVersions: [],
    loaders: [],
    source: manifest ? 'manifest' : 'filename',
    reason,
    candidate,
    extras
  };
}

/** True when the player switched FSR Upscaler on in the Infinity client menu. */
export function fsrRequested(dir: string): boolean {
  try {
    const file = path.join(dir, 'config', 'infinity-client.settings');
    if (!fs.existsSync(file)) return false;
    return clientsettings.fsrEnabled(fs.readFileSync(file, 'utf8'));
  } catch {
    return false;
  }
}

function backupJar(instance: FsrInstance, jar: FsrJar, detail: string[]): string | null {
  const backup = `${jar.path}.bak`;
  try {
    fs.rmSync(backup, { force: true });
    fs.renameSync(jar.path, backup);
    detail.push(`Moved ${jar.file} to ${path.basename(backup)}.`);
    return backup;
  } catch (err) {
    detail.push(`Could not move ${jar.file} aside: ${(err as Error).message}`);
    return null;
  }
}

/**
 * Puts mods/ into the correct state: installs the compatible build, or replaces a mismatched one,
 * or moves an unusable jar out of the load path when the project has nothing for this version.
 */
export async function repairFsr(instance: FsrInstance): Promise<FsrRepairResult> {
  const detail: string[] = [];
  const requested = fsrRequested(instance.dir);
  const before = await inspectFsr(instance, requested);

  if (before.status === 'unsupported-loader') {
    return { action: 'unsupported-loader', ok: false, message: before.reason, detail, state: before };
  }

  if (before.status === 'offline') {
    return {
      action: 'failed',
      ok: false,
      message: `Cannot verify or install FSR Reloaded for ${describeTarget(instance)} while the network is unavailable. mods/ was left exactly as it was.`,
      detail,
      state: before
    };
  }

  if (before.status === 'ok') {
    let cleaned = 0;
    for (const extra of before.extras) {
      const jar = findFsrJars(instance.dir).find((entry) => entry.file === extra);
      if (jar && backupJar(instance, jar, detail)) {
        fs.rmSync(`${jar.path}.bak`, { force: true });
        cleaned++;
      }
    }
    return {
      action: 'none',
      ok: true,
      message:
        `FSR Reloaded ${before.version} already supports ${describeTarget(instance)} — nothing to change.` +
        (cleaned ? ` Removed ${cleaned} duplicate FSR jar(s).` : ''),
      detail,
      state: await inspectFsr(instance, requested)
    };
  }

  const candidate = before.candidate;
  if (!candidate) {
    // Nothing published for this Minecraft version: mods/ must not keep a jar that cannot load.
    const jars = findFsrJars(instance.dir);
    let moved = 0;
    for (const jar of jars) if (backupJar(instance, jar, detail)) moved++;
    const everyVersion = await allVersions();
    if (!everyVersion) {
      return {
        action: 'failed',
        ok: false,
        message: `Modrinth could not be reached, so FSR Reloaded cannot be installed for ${describeTarget(instance)} right now. mods/ was left exactly as it was.`,
        detail,
        state: await inspectFsr(instance, requested)
      };
    }
    const published = summarisePublished(everyVersion);
    const message =
      `No FSR Reloaded build exists for ${describeTarget(instance)}. The project publishes ${published}.` +
      (moved ? ` Moved ${moved} FSR jar(s) to .bak so mods/ stays clean.` : ' Nothing was installed.');
    const state = await inspectFsr(instance, requested);
    return { action: moved ? 'removed' : 'unavailable', ok: false, message, detail, state };
  }

  const mods = modsDir(instance);
  const staging = path.join(mods, '.infinity-fsr');
  const temp = path.join(staging, candidate.filename);
  try {
    fs.mkdirSync(staging, { recursive: true });
    await downloadFile({ url: candidate.url, dest: temp, sha1: candidate.sha1 || undefined, size: candidate.size || undefined });
    detail.push(`Downloaded ${candidate.filename} (${candidate.versionNumber}) from Modrinth.`);
  } catch (err) {
    fs.rmSync(staging, { recursive: true, force: true });
    return {
      action: 'failed',
      ok: false,
      message: `Could not download FSR Reloaded ${candidate.versionNumber}: ${(err as Error).message}`,
      detail,
      state: await inspectFsr(instance, requested)
    };
  }

  const downloadedHash = sha1File(temp);
  if (candidate.sha1 && downloadedHash !== candidate.sha1) {
    fs.rmSync(staging, { recursive: true, force: true });
    return {
      action: 'failed',
      ok: false,
      message: `The downloaded FSR Reloaded jar does not match Modrinth's checksum, so it was not installed.`,
      detail,
      state: await inspectFsr(instance, requested)
    };
  }
  const manifest = readManifest(temp);
  if (!manifest || manifest.id !== FSR_MOD_ID) {
    fs.rmSync(staging, { recursive: true, force: true });
    return {
      action: 'failed',
      ok: false,
      message: `The downloaded file is not an FSR Reloaded jar (its fabric.mod.json does not say ${FSR_MOD_ID}), so it was not installed.`,
      detail,
      state: await inspectFsr(instance, requested)
    };
  }
  detail.push(`Verified the download: sha1 ${downloadedHash || 'unknown'}, fabric.mod.json id ${manifest.id}.`);

  // The old jar stays as .bak until the replacement is in place and verified.
  const backups: string[] = [];
  for (const jar of findFsrJars(instance.dir)) {
    const backup = backupJar(instance, jar, detail);
    if (backup) backups.push(backup);
  }
  const dest = path.join(mods, candidate.filename);
  try {
    fs.rmSync(dest, { force: true });
    fs.renameSync(temp, dest);
  } catch (err) {
    detail.push(`Could not move the new jar into mods/: ${(err as Error).message}`);
    for (const backup of backups) {
      try {
        fs.renameSync(backup, backup.replace(/\.bak$/, ''));
      } catch {}
    }
    fs.rmSync(staging, { recursive: true, force: true });
    return {
      action: 'failed',
      ok: false,
      message: `Could not put FSR Reloaded ${candidate.versionNumber} into mods/; the previous jar was restored.`,
      detail,
      state: await inspectFsr(instance, requested)
    };
  }
  fs.rmSync(staging, { recursive: true, force: true });

  const installedHash = sha1File(dest);
  const verified = !candidate.sha1 || installedHash === candidate.sha1;
  if (!verified) {
    // Put the old jar back rather than leave a corrupt one in the load path.
    try {
      fs.rmSync(dest, { force: true });
      for (const backup of backups) {
        try {
          fs.renameSync(backup, backup.replace(/\.bak$/, ''));
        } catch {}
      }
    } catch {}
    return {
      action: 'failed',
      ok: false,
      message: `The installed FSR Reloaded jar failed its checksum check, so the previous state was restored.`,
      detail,
      state: await inspectFsr(instance, requested)
    };
  }

  for (const backup of backups) {
    try {
      fs.rmSync(backup, { force: true });
    } catch {}
  }
  if (backups.length > 0) detail.push('Removed the .bak copy now that the replacement verified.');

  const state = await inspectFsr(instance, requested);
  const action = before.installed ? 'replaced' : 'installed';
  const message =
    `${before.installed ? 'Replaced' : 'Installed'} FSR Reloaded ${candidate.versionNumber} for ` +
    `${describeTarget(instance)} — ` +
    (state.compatible ? 'Modrinth metadata lists this exact Minecraft version and loader.' : 'but verification still reports a mismatch.');
  return { action, ok: state.compatible, message, detail, state };
}

/**
 * The pre-launch check: verify what is in mods/, repair it when the player asked for FSR, and
 * return one honest log line describing what happened.
 */
export async function ensureBeforeLaunch(
  instance: FsrInstance,
  options: { requested?: boolean } = {}
): Promise<{ log: string; action: FsrRepairResult['action'] | 'verified' | 'skipped'; state: FsrState }> {
  if (!isSupportedLoader(instance.loader)) {
    const state = await inspectFsr(instance, false);
    return { log: '', action: 'skipped', state };
  }
  const requested = options.requested ?? fsrRequested(instance.dir);
  const state = await inspectFsr(instance, requested);
  if (state.status === 'offline') {
    return {
      log: `FSR Upscaler: offline — skipped the Modrinth check for ${describeTarget(instance)}, mods/ left unchanged.`,
      action: 'skipped',
      state
    };
  }
  if (state.status === 'ok') {
    return { log: `FSR Upscaler verified before launch: build ${state.version} lists ${describeTarget(instance)}.`, action: 'verified', state };
  }
  if (state.status === 'missing' && !requested) {
    return { log: '', action: 'skipped', state };
  }
  if (state.status === 'missing' && !state.candidate) {
    return { log: `FSR Upscaler not installed: ${state.reason}`, action: 'unavailable', state };
  }
  const repaired = await repairFsr(instance);
  return {
    log: `FSR Upscaler: ${repaired.message}${repaired.detail.length ? ` (${repaired.detail.join(' ')})` : ''}`,
    action: repaired.action,
    state: repaired.state
  };
}
