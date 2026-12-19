import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import AdmZip from 'adm-zip';
import { selectBedrockDataRoot } from './bedrockpaths';

// ---------------------------------------------------------------------------
// Bedrock Version Manager.
//
// Bedrock on Windows is delivered as a signed MSIX package in one of two shapes:
//
//   legacy UWP  — Microsoft.MinecraftUWP_8wekyb3d8bbwe, registered from
//                 C:\Program Files\WindowsApps, launched by AUMID.
//   modern GDK  — the Gaming Services layout under C:\XboxGames\<Game>\Content
//                 (an unpacked MSIX with an AppxManifest.xml), registered with
//                 the same Windows deployment API.
//
// Windows' own deployment service is the only supported way to have a version
// "installed": `Get-AppxPackage` reports it and `Add-AppxPackage` changes it.
// Microsoft serves only the current build per Store channel, so this module
// never downloads a build itself and never invents a version list. It manages:
//
//   * what Windows has registered right now (authoritative, one per family),
//   * GDK layouts present on disk,
//   * package files the user has archived in <data>/bedrock/versions,
//   * the Store channels (release 9NBLGGH2JHXJ, Preview 9P5X4QVLC2XR) whose
//     download and licence check are performed by the Store / Gaming Services.
//
// Installing or switching always: refuses while the game is running, copies
// minecraftWorlds to a backup folder first (never deletes), uses the Windows
// deployment API with a clear failure reason, and re-reads the registry to
// verify before the UI may enable Play. Nothing here touches licensing.
// ---------------------------------------------------------------------------

export type BedrockSystem = 'uwp' | 'gdk';
export type BedrockChannel = 'release' | 'preview' | 'education' | 'unknown';
export type BedrockEntrySource = 'registered' | 'gdk-layout' | 'package-file';
export type BedrockEntryState = 'installed' | 'downloaded' | 'available';

export interface RegisteredPackage {
  name: string;
  packageFullName: string | null;
  packageFamilyName: string | null;
  version: string | null;
  installLocation: string | null;
  status: string | null;
  statusOk: boolean;
  signatureKind: string | null;
  appIds: string[];
}

export interface GdkLayout {
  /** C:\XboxGames\<Game> */
  path: string;
  /** …\<Game>\Content (holds AppxManifest.xml) */
  contentPath: string;
  name: string | null;
  version: string | null;
  arch: string | null;
  executablePath: string | null;
}

export interface PackageFile {
  file: string;
  fileName: string;
  bytes: number;
  kind: 'msix' | 'msixbundle' | 'appx' | 'appxbundle' | 'unknown';
  name: string | null;
  version: string | null;
  arch: string | null;
  signed: boolean;
  error: string | null;
}

export interface BedrockChannelInfo {
  channel: Exclude<BedrockChannel, 'unknown'>;
  label: string;
  productId: string;
  packageName: string;
  pipeline: 'store' | 'gaming-services';
  /** Version Windows currently has registered for this channel, if any. */
  registeredVersion: string | null;
  registered: boolean;
  note: string;
}

export interface BedrockVersionEntry {
  id: string;
  name: string;
  label: string;
  version: string | null;
  channel: BedrockChannel;
  source: BedrockEntrySource;
  state: BedrockEntryState;
  /** Every package system this build exists in on this PC (separate detection paths). */
  systems: BedrockSystem[];
  /** Windows has this exact build registered right now. */
  registered: boolean;
  packageFamilyName: string | null;
  packageFullName: string | null;
  installPath: string | null;
  executablePath: string | null;
  dataPath: string | null;
  packageFile: string | null;
  gdkLayoutPath: string | null;
  aumid: string | null;
  installable: boolean;
  /** How the install would happen (Windows deployment API, GDK registration, Store…). */
  installMethod: 'appx-file' | 'gdk-register' | 'store';
  installHint: string;
  playable: boolean;
  playReason: string;
  /** Installing this entry replaces the registered package in the same family. */
  replacesRegistered: boolean;
  notes: string[];
}

export interface BedrockCatalogue {
  platform: string;
  checkedAt: number;
  entries: BedrockVersionEntry[];
  channels: BedrockChannelInfo[];
  registered: RegisteredPackage[];
  families: Array<{ family: string; name: string; version: string | null; label: string; systems: BedrockSystem[] }>;
  versionsDir: string;
  dataRoot: string | null;
  worldCount: number;
  gameRunning: boolean;
  gameProcesses: string[];
  gamingServices: { installed: boolean; version: string | null };
  warnings: string[];
  notes: string[];
}

export interface InstallOutcome {
  ok: boolean;
  kind: 'installed' | 'external' | 'refused' | 'failed';
  message: string;
  detail: string[];
  backupPath: string | null;
  registeredVersion: string | null;
  expectedVersion: string | null;
  verified: boolean;
}

export interface BackupOutcome {
  ok: boolean;
  path: string | null;
  worldCount: number;
  bytes: number;
  message: string;
}

/* ------------------------------------------------------------------ */
/* constants                                                           */
/* ------------------------------------------------------------------ */

export const STORE_RELEASE_ID = '9NBLGGH2JHXJ';
export const STORE_PREVIEW_ID = '9P5X4QVLC2XR';

/** Package-name → what it is, so the UI never has to guess. */
const PACKAGE_INFO: Record<string, { label: string; channel: BedrockChannel }> = {
  'Microsoft.MinecraftUWP': { label: 'Minecraft for Windows', channel: 'release' },
  'Microsoft.MinecraftWindowsBeta': { label: 'Minecraft Preview', channel: 'preview' },
  'Microsoft.MinecraftEducationEdition': { label: 'Minecraft Education', channel: 'education' }
};

const GAME_PROCESSES = ['Minecraft.Windows', 'Minecraft', 'MinecraftUWP'];
const PACKAGE_EXTENSIONS = ['.msix', '.msixbundle', '.appx', '.appxbundle'];
const PS_FLAGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command'];

/* ------------------------------------------------------------------ */
/* pure helpers (unit tested without Windows)                          */
/* ------------------------------------------------------------------ */

export function channelForPackage(name: string | null | undefined): BedrockChannel {
  if (!name) return 'unknown';
  return PACKAGE_INFO[name]?.channel ?? 'unknown';
}

export function labelForPackage(name: string | null | undefined, fallback = 'Minecraft Bedrock'): string {
  if (!name) return fallback;
  return PACKAGE_INFO[name]?.label ?? `${fallback} (${name})`;
}

function attributeOf(tag: string, key: string): string | null {
  const match = new RegExp(`${key}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
  return match ? match[1] : null;
}

/**
 * Identity block of an AppxManifest.xml or an AppxBundleManifest.xml. Attribute
 * order differs between Microsoft's manifests, so attributes are read by name.
 */
export function parsePackageIdentity(xml: string): {
  name: string | null;
  version: string | null;
  arch: string | null;
} {
  const identity = /<Identity\b[^>]*>/i.exec(xml || '');
  if (!identity) return { name: null, version: null, arch: null };
  return {
    name: attributeOf(identity[0], 'Name'),
    version: attributeOf(identity[0], 'Version'),
    arch: attributeOf(identity[0], 'ProcessorArchitecture')
  };
}

/** `1.26.6501.0` → [1, 26, 6501, 0]; anything non-numeric becomes 0. */
export function versionParts(version: string | null | undefined): number[] {
  if (!version) return [];
  return version
    .split(/[.\-+]/)
    .map((piece) => Number.parseInt(piece.replace(/\D.*$/, ''), 10) || 0);
}

export function compareVersions(a: string | null | undefined, b: string | null | undefined): number {
  const left = versionParts(a);
  const right = versionParts(b);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index++) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function sameVersion(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && compareVersions(a, b) === 0;
}

/**
 * Windows reports package health as an enum: 0 in JSON, but PowerShell's
 * `[string]` cast sometimes yields "Ok". Both mean healthy; anything else is a
 * package that needs repairing before it can launch.
 */
export function isHealthyStatus(value: unknown): boolean {
  if (value == null) return true;
  const text = String(value).trim();
  if (!text) return true;
  const numeric = Number(text);
  return Number.isFinite(numeric) ? numeric === 0 : /^ok$/i.test(text);
}

export function entryId(input: { name: string | null; version: string | null; source: BedrockEntrySource; file?: string | null }): string {
  const name = (input.name || 'unknown').toLowerCase();
  const version = (input.version || 'unknown').toLowerCase();
  const suffix = input.source === 'package-file' ? `:${(input.file || '').toLowerCase()}` : '';
  return `${input.source}:${name}@${version}${suffix}`;
}

/**
 * Turns a Windows deployment failure into something a person can act on. The
 * raw text is always kept: the point is to explain it, not to hide it.
 */
export function describePackageError(raw: string): { code: string | null; summary: string; hint: string; raw: string } {
  const text = String(raw || '').trim();
  const codeMatch = /0x[0-9A-Fa-f]{8}/.exec(text);
  const code = codeMatch ? codeMatch[0].toUpperCase() : null;

  const known: Record<string, { summary: string; hint: string }> = {
    '0X80073CF3': {
      summary: 'Windows rejected the package: dependency or conflict validation failed.',
      hint: 'Either a dependency package is missing, or a different build of the same package family is registered. Close the game, then try again from a clean state.'
    },
    '0X80073CF9': {
      summary: 'Windows could not register the package.',
      hint: 'This usually means another install of the same family is mid-update, or the package is already being deployed. Sign out of the Store app and retry.'
    },
    '0X80073CFB': {
      summary: 'That exact package is already installed.',
      hint: 'Windows treats this as a no-op. Pick a different build if you wanted to change versions.'
    },
    '0X80073CF0': {
      summary: 'Windows could not open the package file.',
      hint: 'The file is incomplete or not a valid MSIX/APPX package. Re-export it from the Store cache and try again.'
    },
    '0X80073D02': {
      summary: 'Windows could not change the package because the app is running.',
      hint: 'Close Minecraft, then install again. Infinity stops the game for you when you press “Close Minecraft”.'
    },
    '0X80073D06': {
      summary: 'A newer version of this package is already installed.',
      hint: 'Windows does not let a Store app be replaced by an older build without a forced update. Infinity requests the forced update; if Windows still refuses, remove the newer build first.'
    },
    '0X800B0109': {
      summary: 'Windows does not trust this package’s signature.',
      hint: 'Only install packages signed by Microsoft. A repacked or modified package cannot be installed, and Infinity will not work around that.'
    },
    '0X80073CFF': {
      summary: 'Windows requires sideloading to accept this package.',
      hint: 'Enable “Sideload apps” or Developer Mode in Windows settings, or install through the Store / Xbox app instead.'
    },
    '0X80070005': {
      summary: 'Access denied.',
      hint: 'Windows only lets the account that owns the package change it. Sign in as that account, or install through the Store.'
    },
    '0X803F8001': {
      summary: 'Microsoft’s licensing check refused this package for the signed-in account.',
      hint: 'Minecraft has to be owned (or covered by Game Pass) on this Microsoft account. Infinity never bypasses licensing — sign in with the account that owns the game, or buy it from the Store.'
    },
    '0X803F8003': {
      summary: 'This account is not entitled to install Minecraft on this device.',
      hint: 'Windows applies the Store licence before installing. Sign in with the owning account; Infinity does not and cannot bypass this check.'
    }
  };

  if (code && known[code]) {
    return { code, ...known[code], raw: text };
  }
  return {
    code,
    summary: code ? `Windows refused the package (${code}).` : 'Windows refused the package.',
    hint: 'The full message from Windows is shown below. Nothing was modified.',
    raw: text
  };
}

/* ------------------------------------------------------------------ */
/* catalogue merge (pure)                                              */
/* ------------------------------------------------------------------ */

export interface CatalogueInput {
  packages: RegisteredPackage[];
  gdkLayouts: GdkLayout[];
  files: PackageFile[];
  channels: BedrockChannelInfo[];
}

/**
 * Merges what Windows has registered, GDK layouts on disk and local package
 * files into one list where a build appears **once**. A GDK layout whose
 * identity matches a registered package is the same installation, not a second
 * one — Windows only ever has one package per family.
 */
export function buildCatalogueEntries(input: CatalogueInput): BedrockVersionEntry[] {
  const entries = new Map<string, BedrockVersionEntry>();

  const put = (entry: BedrockVersionEntry) => {
    const existing = entries.get(entry.id);
    if (!existing) {
      entries.set(entry.id, entry);
      return;
    }
    existing.systems = Array.from(new Set([...existing.systems, ...entry.systems]));
    existing.notes = Array.from(new Set([...existing.notes, ...entry.notes]));
    existing.registered = existing.registered || entry.registered;
    existing.playable = existing.playable || entry.playable;
    existing.gdkLayoutPath = existing.gdkLayoutPath || entry.gdkLayoutPath;
    existing.executablePath = existing.executablePath || entry.executablePath;
    existing.packageFile = existing.packageFile || entry.packageFile;
    if (entry.installable && !existing.installable) {
      existing.installable = entry.installable;
      existing.installMethod = entry.installMethod;
      existing.installHint = entry.installHint;
    }
  };

  // 1. Registered packages: the authoritative "installed" state.
  for (const pkg of input.packages) {
    const channel = channelForPackage(pkg.name);
    const dataPath = pkg.packageFamilyName
      ? path.join(
          process.env.LOCALAPPDATA || '',
          'Packages',
          pkg.packageFamilyName,
          'LocalState'
        )
      : null;
    const healthy = pkg.statusOk;
    const layout = input.gdkLayouts.find(
      (candidate) => candidate.name === pkg.name && sameVersion(candidate.version, pkg.version)
    );
    const noteParts: string[] = [];
    if (!healthy) noteParts.push(`Windows reports package status ${pkg.status ?? 'unknown'} — repair it from the Store.`);
    if (layout) noteParts.push('A Gaming Services (GDK) layout of this build is present on disk.');

    put({
      id: entryId({ name: pkg.name, version: pkg.version, source: 'registered' }),
      name: pkg.name,
      label: labelForPackage(pkg.name),
      version: pkg.version,
      channel,
      source: 'registered',
      state: 'installed',
      systems: layout ? ['uwp', 'gdk'] : ['uwp'],
      registered: true,
      packageFamilyName: pkg.packageFamilyName,
      packageFullName: pkg.packageFullName,
      installPath: pkg.installLocation,
      executablePath: layout?.executablePath ?? null,
      dataPath: dataPath && fs.existsSync(dataPath) ? dataPath : null,
      packageFile: null,
      gdkLayoutPath: layout?.contentPath ?? null,
      aumid: pkg.packageFamilyName ? `${pkg.packageFamilyName}!${pkg.appIds[0] || 'Game'}` : null,
      installable: false,
      installMethod: 'store',
      installHint: 'This build is already registered with Windows.',
      playable: healthy,
      playReason: healthy
        ? ''
        : `Windows reports this package as unhealthy (status ${pkg.status ?? 'unknown'}). Repair it from the Microsoft Store.`,
      replacesRegistered: false,
      notes: noteParts
    });
  }

  // 2. GDK layouts that are not the registered build.
  for (const layout of input.gdkLayouts) {
    const registered = input.packages.find(
      (pkg) => pkg.name === layout.name && sameVersion(pkg.version, layout.version)
    );
    if (registered) continue; // already merged into the registered entry
    const otherRegistered = input.packages.find((pkg) => pkg.name === layout.name);
    const channel = channelForPackage(layout.name);
    put({
      id: entryId({ name: layout.name, version: layout.version, source: 'gdk-layout' }),
      name: layout.name || 'Minecraft Bedrock',
      label: `${labelForPackage(layout.name)} (GDK)`,
      version: layout.version,
      channel,
      source: 'gdk-layout',
      state: 'downloaded',
      systems: ['gdk'],
      registered: false,
      packageFamilyName: otherRegistered?.packageFamilyName ?? null,
      packageFullName: null,
      installPath: layout.contentPath,
      executablePath: layout.executablePath,
      dataPath: null,
      packageFile: null,
      gdkLayoutPath: layout.contentPath,
      aumid: null,
      installable: true,
      installMethod: 'gdk-register',
      installHint:
        'Register this Gaming Services layout with Windows (`Add-AppxPackage -Register`), after backing up worlds and closing the game.',
      playable: false,
      playReason: otherRegistered
        ? `Windows has ${otherRegistered.version ?? 'another build'} registered instead. Windows keeps one package per family, so this build has to be registered (which replaces it).`
        : 'This GDK layout is not registered with Windows yet, so it cannot be launched.',
      replacesRegistered: Boolean(otherRegistered),
      notes: [
        'Registering a GDK layout needs the package to be signed and Windows sideloading enabled.',
        'Nothing is deleted from the layout folder.'
      ]
    });
  }

  // 3. Package files the user archived under <data>/bedrock/versions.
  for (const file of input.files) {
    if (!file.name) continue;
    const registered = input.packages.find(
      (pkg) => pkg.name === file.name && sameVersion(file.version, pkg.version)
    );
    const otherRegistered = input.packages.find((pkg) => pkg.name === file.name);
    const channel = channelForPackage(file.name);
    put({
      id: entryId({ name: file.name, version: file.version, source: 'package-file', file: file.fileName }),
      name: file.name,
      label: labelForPackage(file.name),
      version: file.version,
      channel,
      source: 'package-file',
      state: 'downloaded',
      systems: ['uwp'],
      registered: Boolean(registered),
      packageFamilyName: otherRegistered?.packageFamilyName ?? null,
      packageFullName: registered?.packageFullName ?? null,
      installPath: registered?.installLocation ?? null,
      executablePath: null,
      dataPath: null,
      packageFile: file.file,
      gdkLayoutPath: null,
      aumid: null,
      installable: !registered,
      installMethod: 'appx-file',
      installHint: registered
        ? 'This file is the build Windows already has registered.'
        : 'Install this package with Windows’ deployment API (`Add-AppxPackage`), after backing up worlds and closing the game.',
      playable: Boolean(registered),
      playReason: registered
        ? ''
        : otherRegistered
          ? `Windows has ${otherRegistered.version ?? 'a different build'} of ${file.name} registered, so this build is downloaded but not installed. Installing it replaces that build.`
          : 'Downloaded but not installed — install it before Play is enabled.',
      replacesRegistered: Boolean(otherRegistered && !registered),
      notes: [
        file.signed ? 'The package carries an Appx signature.' : 'No Appx signature was found in the file — Windows will refuse it.',
        ...(registered ? ['This archive is the build Windows already has registered.'] : []),
        ...(file.error ? [`Could not read the manifest: ${file.error}`] : [])
      ]
    });
  }

  const list = Array.from(entries.values());
  for (const entry of list) {
    // Play is only ever possible for a build Windows has registered right now.
    if (!entry.registered) {
      entry.playable = false;
      if (!entry.playReason) entry.playReason = 'Not registered with Windows.';
    } else if (!entry.playable && !entry.playReason) {
      entry.playReason = 'Windows cannot launch this build.';
    }
  }
  return list;
}

/** The warnings that stop someone from being surprised by Windows' rules. */
export function catalogueWarnings(entries: BedrockVersionEntry[], packages: RegisteredPackage[]): string[] {
  const warnings: string[] = [];
  for (const pkg of packages) {
    const sameFamily = packages.filter((other) => other.name === pkg.name);
    if (sameFamily.length > 1) {
      warnings.push(
        `Windows reports ${sameFamily.length} registered builds of ${pkg.name}. That is unusual — reinstall the one you want from the Store.`
      );
    }
  }
  for (const entry of entries) {
    if (entry.replacesRegistered && entry.installable) {
      const target = packages.find((pkg) => pkg.name === entry.name);
      warnings.push(
        `Installing ${entry.label} ${entry.version ?? ''} replaces ${target?.version ?? 'the registered build'} of ${entry.name}: Windows keeps only one package per app family.`
      );
    }
  }
  return Array.from(new Set(warnings));
}

/* ------------------------------------------------------------------ */
/* Windows queries                                                     */
/* ------------------------------------------------------------------ */

function runPowerShell(script: string, timeout = 30_000): Promise<{ out: string; error: string }> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ out: '', error: 'not-windows' });
      return;
    }
    execFile(
      'powershell.exe',
      [...PS_FLAGS, script],
      { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        resolve({ out: (stdout || '').trim(), error: error ? (stderr || error.message).trim() : '' });
      }
    );
  });
}

function parseJsonList<T>(out: string): T[] {
  if (!out) return [];
  try {
    const parsed = JSON.parse(out);
    return (Array.isArray(parsed) ? parsed : [parsed]) as T[];
  } catch {
    return [];
  }
}

export async function readRegisteredPackages(): Promise<RegisteredPackage[]> {
  if (process.platform !== 'win32') return [];
  const script = [
    "Get-AppxPackage -PackageTypeFilter Main -Name 'Microsoft.Minecraft*' | ForEach-Object {",
    '  $ids = @();',
    '  try { $ids = @((($_ | Get-AppxPackageManifest).Package.Applications.Application.Id)) } catch {}',
    '  [pscustomobject]@{',
    '    Name = [string]$_.Name;',
    '    PackageFullName = [string]$_.PackageFullName;',
    '    PackageFamilyName = [string]$_.PackageFamilyName;',
    '    Version = [string]$_.Version;',
    '    InstallLocation = [string]$_.InstallLocation;',
    '    Status = [int]$_.Status;',
    '    SignatureKind = [string]$_.SignatureKind;',
    '    AppIds = $ids',
    '  }',
    '} | ConvertTo-Json -Compress'
  ].join(' ');
  const { out } = await runPowerShell(script);
  return parseJsonList<Record<string, any>>(out).map((pkg) => ({
    name: String(pkg.Name || ''),
    packageFullName: pkg.PackageFullName ? String(pkg.PackageFullName) : null,
    packageFamilyName: pkg.PackageFamilyName ? String(pkg.PackageFamilyName) : null,
    version: pkg.Version ? String(pkg.Version) : null,
    installLocation: pkg.InstallLocation ? String(pkg.InstallLocation) : null,
    status: pkg.Status != null ? String(pkg.Status) : null,
    statusOk: isHealthyStatus(pkg.Status),
    signatureKind: pkg.SignatureKind != null ? String(pkg.SignatureKind) : null,
    appIds: Array.isArray(pkg.AppIds) ? pkg.AppIds.map(String).filter(Boolean) : []
  }));
}

export async function readGamingServices(): Promise<{ installed: boolean; version: string | null }> {
  if (process.platform !== 'win32') return { installed: false, version: null };
  const { out } = await runPowerShell(
    "Get-AppxPackage -Name Microsoft.GamingServices | Select-Object Name,Version | ConvertTo-Json -Compress"
  );
  const first = parseJsonList<Record<string, any>>(out)[0];
  return { installed: Boolean(first?.Name), version: first?.Version ? String(first.Version) : null };
}

export async function readGameProcesses(): Promise<string[]> {
  if (process.platform !== 'win32') return [];
  const names = GAME_PROCESSES.map((name) => `'${name}'`).join(',');
  const { out } = await runPowerShell(
    `Get-Process -Name ${names} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty ProcessName`
  );
  return Array.from(new Set(out.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)));
}

/** XboxGames folder: how Gaming Services lays a GDK game out on disk. */
export function scanGdkLayouts(root = path.join(process.env.SystemDrive || 'C:', 'XboxGames')): GdkLayout[] {
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const layouts: GdkLayout[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !/minecraft/i.test(entry.name)) continue;
    const gameDir = path.join(root, entry.name);
    const contentPath = path.join(gameDir, 'Content');
    const manifestPath = path.join(contentPath, 'AppxManifest.xml');
    if (!fs.existsSync(manifestPath)) continue;
    let identity = { name: null as string | null, version: null as string | null, arch: null as string | null };
    try {
      identity = parsePackageIdentity(fs.readFileSync(manifestPath, 'utf8'));
    } catch {
      /* an unreadable manifest still shows up as a layout without identity */
    }
    const exe = ['Minecraft.Windows.exe', 'Minecraft.exe']
      .map((name) => path.join(contentPath, name))
      .find((candidate) => fs.existsSync(candidate));
    layouts.push({
      path: gameDir,
      contentPath,
      name: identity.name,
      version: identity.version,
      arch: identity.arch,
      executablePath: exe ?? null
    });
  }
  return layouts;
}

export function versionsDir(dataDir: string): string {
  return path.join(dataDir, 'bedrock', 'versions');
}

/** Reads package archives the user put in <data>/bedrock/versions. Read-only. */
export function scanPackageFiles(dir: string): PackageFile[] {
  let files: string[] = [];
  try {
    files = fs.readdirSync(dir).filter((name) => PACKAGE_EXTENSIONS.includes(path.extname(name).toLowerCase()));
  } catch {
    return [];
  }
  return files.sort().map((fileName) => {
    const file = path.join(dir, fileName);
    const result: PackageFile = {
      file,
      fileName,
      bytes: 0,
      kind: 'unknown',
      name: null,
      version: null,
      arch: null,
      signed: false,
      error: null
    };
    try {
      result.bytes = fs.statSync(file).size;
    } catch {
      /* size is cosmetic */
    }
    const ext = path.extname(fileName).toLowerCase();
    result.kind =
      ext === '.msix' ? 'msix' : ext === '.msixbundle' ? 'msixbundle' : ext === '.appx' ? 'appx' : ext === '.appxbundle' ? 'appxbundle' : 'unknown';
    try {
      const zip = new AdmZip(file);
      const names = zip.getEntries().map((entry) => entry.entryName);
      result.signed = names.includes('AppxSignature.p7x');
      const manifestName = names.find((name) => /(^|\/)AppxBundleManifest\.xml$/i.test(name))
        || names.find((name) => /(^|\/)AppxManifest\.xml$/i.test(name));
      if (manifestName) {
        const xml = zip.readAsText(manifestName);
        const identity = parsePackageIdentity(xml);
        result.name = identity.name;
        result.version = identity.version;
        result.arch = identity.arch;
      } else {
        result.error = 'No AppxManifest.xml or AppxBundleManifest.xml inside the package.';
      }
    } catch (error) {
      result.error = (error as Error).message;
    }
    return result;
  });
}

/* ------------------------------------------------------------------ */
/* catalogue                                                           */
/* ------------------------------------------------------------------ */

let cached: { at: number; value: BedrockCatalogue } | null = null;
const CACHE_TTL = 20_000;

export function invalidateVersionCatalogue(): void {
  cached = null;
}

export function storeChannels(packages: RegisteredPackage[]): BedrockChannelInfo[] {
  const byName = (name: string) => packages.find((pkg) => pkg.name === name) || null;
  return [
    {
      channel: 'release',
      label: 'Minecraft for Windows',
      productId: STORE_RELEASE_ID,
      packageName: 'Microsoft.MinecraftUWP',
      pipeline: 'store',
      registeredVersion: byName('Microsoft.MinecraftUWP')?.version ?? null,
      registered: Boolean(byName('Microsoft.MinecraftUWP')),
      note: 'Microsoft distributes the current release build through the Store. Older builds cannot be downloaded from Microsoft; archive a package yourself if you need one.'
    },
    {
      channel: 'preview',
      label: 'Minecraft Preview',
      productId: STORE_PREVIEW_ID,
      packageName: 'Microsoft.MinecraftWindowsBeta',
      pipeline: 'store',
      registeredVersion: byName('Microsoft.MinecraftWindowsBeta')?.version ?? null,
      registered: Boolean(byName('Microsoft.MinecraftWindowsBeta')),
      note: 'Preview is a separate package family, so it can stay registered alongside the release build. Owning Minecraft is required.'
    }
  ];
}

export async function listBedrockVersions(options: { dataDir: string; force?: boolean }): Promise<BedrockCatalogue> {
  if (!options.force && cached && Date.now() - cached.at < CACHE_TTL) return cached.value;

  const dir = versionsDir(options.dataDir);
  if (process.platform === 'win32') {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      /* the folder is created on first import if this fails */
    }
  }

  const [packages, processes, gamingServices] = await Promise.all([
    readRegisteredPackages(),
    readGameProcesses(),
    readGamingServices()
  ]);
  const gdkLayouts = scanGdkLayouts();
  const files = scanPackageFiles(dir);
  const channels = storeChannels(packages);
  const entries = buildCatalogueEntries({ packages, gdkLayouts, files, channels });

  const selection = selectBedrockDataRoot(
    packages.map((pkg) => ({
      kind: channelForPackage(pkg.name) === 'release' ? 'store' : 'beta',
      label: labelForPackage(pkg.name),
      packageFamilyName: pkg.packageFamilyName ?? undefined,
      installPath: pkg.installLocation ?? undefined
    }))
  );

  const warnings = catalogueWarnings(entries, packages);
  if (processes.length > 0) {
    warnings.push(
      `Minecraft is running (${processes.join(', ')}). Versions cannot be changed while the game is open.`
    );
  }
  if (files.length === 0) {
    warnings.push(
      'No archived package files were found in the versions folder. Microsoft only serves current builds through the Store and Xbox app, so older versions can only be installed from packages you archived yourself.'
    );
  }

  const value: BedrockCatalogue = {
    platform: process.platform,
    checkedAt: Date.now(),
    entries: entries.sort(
      (a, b) =>
        Number(b.registered) - Number(a.registered) ||
        String(a.name).localeCompare(String(b.name)) ||
        compareVersions(b.version, a.version) * -1
    ),
    channels,
    registered: packages,
    families: packages.map((pkg) => ({
      family: pkg.packageFamilyName || pkg.name,
      name: pkg.name,
      version: pkg.version,
      label: labelForPackage(pkg.name),
      systems: gdkLayouts.some((layout) => layout.name === pkg.name)
        ? (['uwp', 'gdk'] as BedrockSystem[])
        : (['uwp'] as BedrockSystem[])
    })),
    versionsDir: dir,
    dataRoot: selection.selectedPath,
    worldCount: selection.worldCount,
    gameRunning: processes.length > 0,
    gameProcesses: processes,
    gamingServices,
    warnings,
    notes: [
      'Windows keeps exactly one registered package per app family, so “installed” below is what this PC can launch right now.',
      'Infinity installs through Windows’ own deployment API and never touches Microsoft licences or entitlements.'
    ]
  };
  cached = { at: Date.now(), value };
  return value;
}

/* ------------------------------------------------------------------ */
/* world backup                                                        */
/* ------------------------------------------------------------------ */

function directorySize(target: string, depth = 4): number {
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
        total += depth > 0 ? directorySize(full, depth - 1) : 0;
      } else {
        total += fs.statSync(full).size;
      }
    } catch {
      /* a file that vanished mid-walk is skipped */
    }
  }
  return total;
}

export function backupRoot(dataDir: string): string {
  return path.join(dataDir, 'bedrock', 'backups');
}

/**
 * Copies minecraftWorlds and the Bedrock settings file into
 * <data>/bedrock/backups/<stamp>. Nothing is moved or deleted: the game folder
 * is only read, so an interrupted switch never costs a world.
 */
export async function backupBedrockWorlds(options: {
  dataDir: string;
  dataRoot: string | null;
  reason: string;
}): Promise<BackupOutcome> {
  const root = options.dataRoot;
  // No data folder means Minecraft has never run here: there are no worlds to
  // protect, so an install may continue. This is the normal case on a fresh PC.
  if (!root) {
    return {
      ok: true,
      path: null,
      worldCount: 0,
      bytes: 0,
      message: 'No Bedrock data folder exists yet, so there are no worlds to back up.'
    };
  }
  const worlds = path.join(root, 'minecraftWorlds');
  const worldsExists = fs.existsSync(worlds);
  const settings = ['options.txt', path.join('minecraftpe', 'options.txt')]
    .map((relative) => path.join(root, relative))
    .filter((file) => fs.existsSync(file));

  if (!worldsExists && settings.length === 0) {
    return {
      ok: true,
      path: null,
      worldCount: 0,
      bytes: 0,
      message: 'That data folder has no worlds or settings yet, so there was nothing to back up.'
    };
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeReason = options.reason.replace(/[^a-z0-9-]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'switch';
  const dest = path.join(backupRoot(options.dataDir), `${stamp}-${safeReason}`);
  try {
    fs.mkdirSync(path.join(dest, 'minecraftpe'), { recursive: true });
    let worldCount = 0;
    if (worldsExists) {
      await fs.promises.cp(worlds, path.join(dest, 'minecraftWorlds'), { recursive: true });
      worldCount = fs
        .readdirSync(worlds, { withFileTypes: true })
        .filter((entry) => entry.isDirectory()).length;
    }
    for (const file of settings) {
      const relative = path.relative(root, file);
      const target = path.join(dest, relative);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      await fs.promises.copyFile(file, target);
    }
    const bytes = directorySize(dest);
    fs.writeFileSync(
      path.join(dest, 'backup.json'),
      JSON.stringify(
        {
          createdAt: new Date().toISOString(),
          reason: options.reason,
          source: root,
          worldsCopied: worldCount,
          settingsCopied: settings.map((file) => path.relative(root, file)),
          bytes
        },
        null,
        2
      )
    );
    return {
      ok: true,
      path: dest,
      worldCount,
      bytes,
      message: `Backed up ${worldCount} world${worldCount === 1 ? '' : 's'} to ${dest}`
    };
  } catch (error) {
    return {
      ok: false,
      path: dest,
      worldCount: 0,
      bytes: 0,
      message: `The world backup failed: ${(error as Error).message}. Nothing was changed.`
    };
  }
}

/* ------------------------------------------------------------------ */
/* install / switch / verify / launch                                  */
/* ------------------------------------------------------------------ */

function openWithShell(target: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn('cmd.exe', ['/c', 'start', '', target], { windowsHide: true, detached: false });
      child.on('error', () => resolve(false));
      child.on('close', (code) => resolve(code === 0 || code === null));
    } catch {
      resolve(false);
    }
  });
}

export async function stopBedrockGame(): Promise<{ stopped: boolean; remaining: string[]; message: string }> {
  const before = await readGameProcesses();
  if (before.length === 0) {
    return { stopped: true, remaining: [], message: 'Minecraft is not running.' };
  }
  const names = GAME_PROCESSES.map((name) => `'${name}'`).join(',');
  await runPowerShell(`Get-Process -Name ${names} -ErrorAction SilentlyContinue | Stop-Process -Force`);
  for (let attempt = 0; attempt < 20; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const remaining = await readGameProcesses();
    if (remaining.length === 0) {
      invalidateVersionCatalogue();
      return { stopped: true, remaining: [], message: 'Minecraft was closed.' };
    }
  }
  const remaining = await readGameProcesses();
  return {
    stopped: remaining.length === 0,
    remaining,
    message: remaining.length
      ? `Minecraft is still running (${remaining.join(', ')}). Close it from the taskbar, then try again.`
      : 'Minecraft was closed.'
  };
}

async function addAppx(args: string[], timeout = 15 * 60_000): Promise<{ ok: boolean; message: string }> {
  const script = [
    '$ErrorActionPreference = "Stop";',
    'try {',
    `  Add-AppxPackage ${args.join(' ')} -ErrorAction Stop;`,
    '  "INFINITY_OK"',
    '} catch {',
    '  "INFINITY_ERROR " + $_.Exception.Message',
    '}'
  ].join(' ');
  const { out, error } = await runPowerShell(script, timeout);
  const text = `${out}${out && error ? '\n' : ''}${error}`.trim();
  if (out.includes('INFINITY_OK')) return { ok: true, message: 'Windows accepted the package.' };
  const detail = text.replace(/INFINITY_ERROR\s*/, '');
  const explained = describePackageError(detail);
  return {
    ok: false,
    message: `${explained.summary} ${explained.hint}`.trim()
  };
}

/**
 * Installs (or switches to) one catalogue entry using Windows' deployment API.
 * Pre-flight is deliberately strict: running game → stop first, worlds → backup
 * first, then deploy, then re-read the registry and verify the version.
 */
export async function installBedrockVersion(options: {
  dataDir: string;
  id: string;
  allowStop?: boolean;
  skipBackup?: boolean;
}): Promise<InstallOutcome> {
  const catalogue = await listBedrockVersions({ dataDir: options.dataDir, force: true });
  const entry = catalogue.entries.find((candidate) => candidate.id === options.id);
  const detail: string[] = [];
  const base: InstallOutcome = {
    ok: false,
    kind: 'failed',
    message: 'That version is no longer in the catalogue. Press Rescan.',
    detail,
    backupPath: null,
    registeredVersion: null,
    expectedVersion: null,
    verified: false
  };
  if (!entry) return base;

  if (entry.state === 'installed' && entry.registered) {
    return {
      ...base,
      kind: 'refused',
      message: `${entry.label} ${entry.version ?? ''} is already registered with Windows.`,
      verified: true,
      registeredVersion: entry.version,
      expectedVersion: entry.version
    };
  }

  if (entry.source === 'package-file' && !entry.packageFile) {
    return { ...base, kind: 'refused', message: 'The package file for that version is missing from the versions folder.' };
  }
  if (entry.source === 'gdk-layout' && !entry.gdkLayoutPath) {
    return { ...base, kind: 'refused', message: 'The GDK layout folder for that version is missing.' };
  }

  // 5. Stop Minecraft before switching.
  if (catalogue.gameRunning) {
    if (!options.allowStop) {
      return {
        ...base,
        kind: 'refused',
        message: `Minecraft is running (${catalogue.gameProcesses.join(', ')}). Close it first — Infinity can close it for you, then install.`,
        detail: ['No files were changed.']
      };
    }
    detail.push('Minecraft was running; closing it before the switch…');
    const stopped = await stopBedrockGame();
    detail.push(stopped.message);
    if (!stopped.stopped) {
      return { ...base, kind: 'refused', message: stopped.message };
    }
  }

  // 4. Back up worlds before changing versions.
  let backupPath: string | null = null;
  if (!options.skipBackup) {
    const backup = await backupBedrockWorlds({
      dataDir: options.dataDir,
      dataRoot: catalogue.dataRoot,
      reason: `before-${entry.version ?? 'switch'}`
    });
    detail.push(backup.message);
    if (!backup.ok) {
      return { ...base, kind: 'refused', message: `${backup.message} The version was not changed.` };
    }
    backupPath = backup.path;
  }

  // 2/6/7. Windows' own deployment path for each package system.
  let deployed: { ok: boolean; message: string };
  if (entry.source === 'gdk-layout' && entry.gdkLayoutPath) {
    const manifest = path.join(entry.gdkLayoutPath, 'AppxManifest.xml');
    if (!fs.existsSync(manifest)) {
      return { ...base, kind: 'refused', message: `The GDK layout has no AppxManifest.xml: ${manifest}`, backupPath };
    }
    detail.push(`Registering the Gaming Services layout with Windows: ${manifest}`);
    const args = [`-Register "${manifest}"`, '-ForceApplicationShutdown'];
    if (entry.replacesRegistered) args.push('-ForceUpdateFromAnyVersion');
    deployed = await addAppx(args);
  } else if (entry.source === 'package-file' && entry.packageFile) {
    detail.push(`Installing ${entry.packageFile} through Add-AppxPackage.`);
    const args = [`-Path "${entry.packageFile}"`, '-ForceApplicationShutdown'];
    // 6. One package per family: a second build replaces the registered one.
    if (entry.replacesRegistered) args.push('-ForceUpdateFromAnyVersion');
    deployed = await addAppx(args);
  } else {
    return {
      ...base,
      kind: 'refused',
      message: 'That entry has no package file or GDK layout behind it, so Windows has nothing to install.',
      backupPath
    };
  }

  detail.push(deployed.message);
  if (!deployed.ok) {
    return { ...base, kind: 'failed', message: deployed.message, detail, backupPath };
  }

  // 9. Verify the package Windows now reports before Play is allowed.
  invalidateVersionCatalogue();
  const after = await listBedrockVersions({ dataDir: options.dataDir, force: true });
  const installed = after.registered.find((pkg) => pkg.name === entry.name);
  const verified = Boolean(installed) && (!entry.version || sameVersion(installed?.version, entry.version));
  detail.push(
    installed
      ? `Windows now reports ${installed.name} ${installed.version} (${installed.packageFullName ?? installed.packageFamilyName}).`
      : 'Windows does not report that package after the install.'
  );

  return {
    ok: verified,
    kind: verified ? 'installed' : 'failed',
    message: verified
      ? `${entry.label} ${installed?.version} is registered and ready to launch.`
      : `Windows accepted the package but does not report ${entry.version} for ${entry.name}. Play stays disabled until the installed build matches.`,
    detail,
    backupPath,
    registeredVersion: installed?.version ?? null,
    expectedVersion: entry.version,
    verified
  };
}

/**
 * Store channels: the Store performs the download and the licence check, so the
 * launcher backs up worlds, closes the game when asked, opens the listing and
 * then verifies whatever Windows actually installed.
 */
export async function installStoreChannel(options: {
  dataDir: string;
  channel: 'release' | 'preview';
  allowStop?: boolean;
}): Promise<InstallOutcome> {
  const catalogue = await listBedrockVersions({ dataDir: options.dataDir, force: true });
  const channel = catalogue.channels.find((candidate) => candidate.channel === options.channel);
  const detail: string[] = [];
  const base: InstallOutcome = {
    ok: false,
    kind: 'failed',
    message: 'Unknown Store channel.',
    detail,
    backupPath: null,
    registeredVersion: null,
    expectedVersion: null,
    verified: false
  };
  if (!channel) return base;

  if (catalogue.gameRunning) {
    if (!options.allowStop) {
      return {
        ...base,
        kind: 'refused',
        message: `Minecraft is running (${catalogue.gameProcesses.join(', ')}). Close it first — the Store cannot update a running app.`
      };
    }
    const stopped = await stopBedrockGame();
    detail.push(stopped.message);
    if (!stopped.stopped) return { ...base, kind: 'refused', message: stopped.message };
  }

  const backup = await backupBedrockWorlds({
    dataDir: options.dataDir,
    dataRoot: catalogue.dataRoot,
    reason: `before-store-${options.channel}`
  });
  detail.push(backup.message);
  if (!backup.ok) return { ...base, kind: 'refused', message: `${backup.message} Nothing was changed.` };

  const ok = await openWithShell(`ms-windows-store://pdp/?ProductId=${channel.productId}`);
  detail.push(`Opened ms-windows-store://pdp/?ProductId=${channel.productId}`);
  return {
    ok: false,
    kind: 'external',
    message: ok
      ? `${channel.label} opened in the Microsoft Store. Windows performs the download and the licence check there; press Verify when it finishes.`
      : 'Windows could not open the Microsoft Store. Open it manually from the Start menu.',
    detail,
    backupPath: backup.path,
    registeredVersion: channel.registeredVersion,
    expectedVersion: null,
    verified: false
  };
}

/** Re-reads Windows and reports whether the selected build is really registered. */
export async function verifyBedrockVersion(options: { dataDir: string; id: string }): Promise<{
  verified: boolean;
  registeredVersion: string | null;
  expectedVersion: string | null;
  playable: boolean;
  message: string;
}> {
  const catalogue = await listBedrockVersions({ dataDir: options.dataDir, force: true });
  const entry = catalogue.entries.find((candidate) => candidate.id === options.id);
  if (!entry) {
    return { verified: false, registeredVersion: null, expectedVersion: null, playable: false, message: 'That version is not in the catalogue any more.' };
  }
  const registered = catalogue.registered.find((pkg) => pkg.name === entry.name);
  const verified = Boolean(registered) && (!entry.version || sameVersion(registered?.version, entry.version));
  return {
    verified,
    registeredVersion: registered?.version ?? null,
    expectedVersion: entry.version,
    playable: verified,
    message: verified
      ? `Windows reports ${registered?.name} ${registered?.version} registered.`
      : registered
        ? `Windows reports ${registered.version} registered, not ${entry.version ?? 'that build'}.`
        : `${entry.name} is not registered with Windows.`
  };
}

/**
 * Launches the selected installed build: AUMID for UWP, the layout's executable
 * for GDK, and nothing at all when Windows does not have it registered.
 */
export async function launchBedrockEntry(options: {
  dataDir: string;
  id: string;
}): Promise<{ success: boolean; command: string; error?: string; via?: 'aumid' | 'exe' }> {
  const catalogue = await listBedrockVersions({ dataDir: options.dataDir, force: true });
  const entry = catalogue.entries.find((candidate) => candidate.id === options.id);
  if (!entry) return { success: false, command: '', error: 'That version is not in the catalogue any more.' };
  if (!entry.registered) {
    return {
      success: false,
      command: '',
      error: `${entry.label} ${entry.version ?? ''} is not installed. Install it first — Windows can only launch a registered build.`
    };
  }
  if (!entry.playable) {
    return { success: false, command: '', error: entry.playReason || 'Windows cannot launch this build.' };
  }

  if (entry.aumid) {
    const ok = await openWithShell(`shell:appsFolder\\${entry.aumid}`);
    if (ok) return { success: true, command: `shell:appsFolder\\${entry.aumid}`, via: 'aumid' };
  }
  if (entry.executablePath && fs.existsSync(entry.executablePath)) {
    const pid = await new Promise<number | null>((resolve) => {
      try {
        const child = spawn(entry.executablePath!, [], {
          windowsHide: false,
          detached: true,
          stdio: 'ignore',
          cwd: path.dirname(entry.executablePath!)
        });
        child.on('error', () => resolve(null));
        child.on('spawn', () => {
          child.unref();
          resolve(child.pid ?? null);
        });
      } catch {
        resolve(null);
      }
    });
    if (pid !== null) return { success: true, command: entry.executablePath, via: 'exe' };
  }
  return { success: false, command: '', error: 'Windows refused to launch that build.' };
}

/** Copies a chosen package into <data>/bedrock/versions so it can be installed later. */
export async function addPackageFile(options: { dataDir: string; sourcePath: string }): Promise<{
  ok: boolean;
  file: string | null;
  message: string;
}> {
  const dir = versionsDir(options.dataDir);
  const ext = path.extname(options.sourcePath).toLowerCase();
  if (!PACKAGE_EXTENSIONS.includes(ext)) {
    return { ok: false, file: null, message: 'Choose an .msix, .msixbundle, .appx or .appxbundle package.' };
  }
  try {
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, path.basename(options.sourcePath));
    if (path.resolve(target) !== path.resolve(options.sourcePath)) {
      await fs.promises.copyFile(options.sourcePath, target);
    }
    const [file] = scanPackageFiles(dir).filter((candidate) => candidate.file === target);
    invalidateVersionCatalogue();
    if (!file?.name) {
      return { ok: false, file: target, message: 'The package could not be read as an MSIX/APPX file.' };
    }
    return {
      ok: true,
      file: target,
      message: `Added ${file.name} ${file.version ?? ''} to ${dir}. It shows up as downloaded until Windows installs it.`
    };
  } catch (error) {
    return { ok: false, file: null, message: `Could not copy the package: ${(error as Error).message}` };
  }
}

/** GDK installs are handled by Xbox / Gaming Services; this only drives that UI. */
export async function openGamingServices(options: { gamingServices: { installed: boolean } }): Promise<{
  ok: boolean;
  message: string;
}> {
  if (!options.gamingServices.installed) {
    return {
      ok: false,
      message:
        'Microsoft Gaming Services is not installed. The Xbox app installs it automatically — via Microsoft Store, then try again.'
    };
  }
  const ok = await openWithShell('shell:appsFolder\\Microsoft.GamingApp_8wekyb3d8bbwe!Microsoft.Xbox.App');
  return {
    ok,
    message: ok
      ? 'Xbox app opened. Gaming Services performs the download, licence check and registration for GDK installs; Infinity verifies the result with Windows afterwards.'
      : 'Windows could not open the Xbox app. Install Minecraft from the Microsoft Store instead.'
  };
}
