import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { selectBedrockDataRoot } from './bedrockpaths';

// ---------------------------------------------------------------------------
// Minecraft Bedrock Edition — find an installed copy and open it.
//
// Bedrock on Windows is an MSIX/UWP package. It is not started from its exe
// (C:\Program Files\WindowsApps is ACL locked); the supported entry point is
// the App User Model ID:
//
//     explorer.exe shell:appsFolder\Microsoft.MinecraftUWP_8wekyb3d8bbwe!Game
//
// Note the app id is "Game", not "App" — it is read from each package's
// manifest rather than assumed, because it differs between Bedrock, Preview and
// Education.
//
// A Store copy, the free trial and the preview all live in the same package
// with different licences, so nothing here has to know which one you have: it
// finds what is registered and opens it. The minecraft:// protocol is the last
// resort when no package is registered with Windows.
//
// This module only detects and launches. It does not patch the game, its
// licence or its networking.
// ---------------------------------------------------------------------------

export interface BedrockInstall {
  kind: 'store' | 'beta' | 'education' | 'standalone';
  label: string;
  /** e.g. Microsoft.MinecraftUWP_8wekyb3d8bbwe */
  packageFamilyName?: string;
  /** App User Model IDs to try, most likely first */
  aumids?: string[];
  /** Install directory (WindowsApps / XboxGames / Program Files) */
  installPath?: string;
  /** Reached executable, when one is reachable without elevation */
  executablePath?: string;
  /** Package or executable version, e.g. 1.26.6501.0 */
  version?: string;
  /** Where the version came from, so the probe can show it honestly. */
  versionSource?: 'package' | 'file' | 'unknown';
  /** %LOCALAPPDATA%\Packages\<family>\LocalState — worlds, options, screenshots */
  dataPath?: string;
}

export interface DetectedBedrock {
  found: boolean;
  installs: BedrockInstall[];
  executablePath: string | null;
  installType: BedrockInstall['kind'] | 'unknown';
  version?: string;
  note: string;
  trialNote: string;
}

export interface BedrockLaunchResult {
  pid?: number;
  command: string;
  success: boolean;
  error?: string;
  install?: string;
  via?: 'aumid' | 'exe' | 'protocol';
}

const PACKAGE_KINDS: Record<string, { kind: BedrockInstall['kind']; label: string }> = {
  'Microsoft.MinecraftUWP': { kind: 'store', label: 'Minecraft: Bedrock Edition' },
  'Microsoft.MinecraftWindowsBeta': { kind: 'beta', label: 'Minecraft: Bedrock Edition Preview' },
  'Microsoft.MinecraftEducationEdition': { kind: 'education', label: 'Minecraft: Education Edition' }
};

const EXE_NAMES = ['Minecraft.Windows.exe', 'Minecraft.exe', 'MinecraftUWP.exe'];

// Directories a non-MSIX ("Minecraft for Windows") copy can live in.
const STANDALONE_DIRS = [
  () => path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Minecraft for Windows'),
  () => path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Minecraft Bedrock'),
  () => path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Minecraft'),
  () => path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Minecraft for Windows'),
  () => path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Minecraft'),
  () => path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Minecraft for Windows'),
  () => path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Minecraft Bedrock'),
  () => path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Minecraft')
];

const PS_FLAGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command'];

/** Non-blocking: the launcher UI keeps painting while PowerShell answers. */
function runPowerShell(script: string): Promise<string> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve('');
      return;
    }
    execFile(
      'powershell.exe',
      [...PS_FLAGS, script],
      { encoding: 'utf8', timeout: 20000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => resolve(error ? '' : (stdout || '').trim())
    );
  });
}

function parseJsonList(out: string): Record<string, any>[] {
  if (!out) return [];
  try {
    const parsed = JSON.parse(out);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Package discovery
// ---------------------------------------------------------------------------

/**
 * Registered MSIX packages with their real Application Id, so the AUMID is
 * `Family!Game` (Bedrock) rather than a guess.
 */
async function queryAppxPackages(): Promise<Record<string, any>[]> {
  if (process.platform !== 'win32') return [];
  const script = [
    "Get-AppxPackage -PackageTypeFilter Main -Name 'Microsoft.Minecraft*' | ForEach-Object {",
    '  $appIds = @();',
    '  try {',
    '    $ids = ($_ | Get-AppxPackageManifest).Package.Applications.Application.Id;',
    '    if ($ids) { $appIds = @($ids) }',
    '  } catch {}',
    '  [pscustomobject]@{',
    '    Name = $_.Name;',
    '    PackageFamilyName = $_.PackageFamilyName;',
    '    InstallLocation = $_.InstallLocation;',
    '    Version = $_.Version;',
    '    AppIds = $appIds',
    '  }',
    '} | ConvertTo-Json -Compress'
  ].join(' ');
  return parseJsonList(await runPowerShell(script));
}

/** App IDs Windows itself offers in the Start menu / app list. */
async function queryStartApps(): Promise<Record<string, any>[]> {
  if (process.platform !== 'win32') return [];
  return parseJsonList(
    await runPowerShell(
      'Get-StartApps | Where-Object { $_.AppID -like "Microsoft.Minecraft*" } | Select-Object Name,AppID | ConvertTo-Json -Compress'
    )
  );
}

function packageDataPath(packageFamilyName: string): string | null {
  const local = process.env.LOCALAPPDATA;
  if (!local) return null;
  const dir = path.join(local, 'Packages', packageFamilyName);
  if (!fs.existsSync(dir)) return null;
  const state = path.join(dir, 'LocalState');
  return fs.existsSync(state) ? state : dir;
}

/** Shallow search for a Bedrock executable, bounded so a scan never hangs. */
function findExecutable(dir: string, depth = 3): string | null {
  for (const name of EXE_NAMES) {
    const exe = path.join(dir, name);
    if (fs.existsSync(exe)) return exe;
  }
  if (depth <= 0) return null;
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const nested = findExecutable(path.join(dir, entry.name), depth - 1);
    if (nested) return nested;
  }
  return null;
}

/** C:\XboxGames\<Game>\Content — how the Xbox app lays Minecraft out. */
function scanXboxGames(): BedrockInstall[] {
  const root = path.join(process.env.SystemDrive || 'C:', 'XboxGames');
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: BedrockInstall[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !/minecraft/i.test(entry.name)) continue;
    const content = path.join(root, entry.name, 'Content');
    const exe = findExecutable(fs.existsSync(content) ? content : path.join(root, entry.name));
    if (!exe) continue;
    // The Xbox app usually uses "Minecraft for Windows" as the folder name, so
    // appending it unconditionally produced "Minecraft for Windows (Minecraft
    // for Windows)". Only add the folder when it says something new.
    const folder = entry.name.trim();
    const label = /^minecraft for windows$/i.test(folder)
      ? 'Minecraft for Windows'
      : `Minecraft for Windows (${folder})`;
    found.push({
      kind: 'standalone',
      label,
      installPath: content,
      executablePath: exe
    });
  }
  return found;
}

function scanStandalone(): BedrockInstall[] {
  const found: BedrockInstall[] = [];
  for (const resolve of STANDALONE_DIRS) {
    const dir = resolve();
    if (!dir || !fs.existsSync(dir)) continue;
    const exe = findExecutable(dir);
    if (!exe) continue;
    found.push({
      kind: 'standalone',
      label: 'Minecraft for Windows',
      installPath: dir,
      executablePath: exe
    });
  }
  return found;
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

/** Detection shells out to PowerShell, so results are cached for a minute. */
const CACHE_TTL_MS = 60_000;
let cache: { at: number; value: DetectedBedrock } | null = null;
let inFlight: Promise<DetectedBedrock> | null = null;

/** Drops the cache so the next call re-reads Windows (the Rescan button). */
export function invalidateBedrockCache(): void {
  cache = null;
}

/**
 * Async and memoised. A detection costs one or two PowerShell round trips, so
 * concurrent callers share a single in-flight run and the result is reused until
 * it goes stale — opening the panel repeatedly never spawns more PowerShell.
 */
export function detectBedrock(options: { force?: boolean } = {}): Promise<DetectedBedrock> {
  if (options.force) cache = null;
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return Promise.resolve(cache.value);
  if (inFlight) return inFlight;

  const run = detectBedrockUncached()
    .then((value) => {
      cache = { at: Date.now(), value };
      inFlight = null;
      return value;
    })
    .catch((error) => {
      inFlight = null;
      throw error;
    });

  inFlight = run;
  return run;
}

async function detectBedrockUncached(): Promise<DetectedBedrock> {
  if (process.platform !== 'win32') {
    return {
      found: false,
      installs: [],
      executablePath: null,
      installType: 'unknown',
      note: 'Minecraft Bedrock Edition runs on Windows only.',
      trialNote: trialUnlockNote()
    };
  }

  const installs: BedrockInstall[] = [];
  const seen = new Set<string>();
  const add = (install: BedrockInstall) => {
    const key = install.packageFamilyName || install.executablePath || install.installPath || install.label;
    if (seen.has(key)) return;
    seen.add(key);
    installs.push(install);
  };

  // App IDs Windows lists for these packages — the ground truth for launching.
  const startAppIds = new Map<string, string>();
  for (const app of await queryStartApps()) {
    const appId = String(app.AppID || '');
    const family = appId.split('!')[0];
    if (family && appId.includes('!')) startAppIds.set(family, appId);
  }

  // 1. Registered packages: Store copy, free trial and preview all show up here.
  for (const pkg of await queryAppxPackages()) {
    const name = String(pkg.Name || '');
    const meta = PACKAGE_KINDS[name];
    if (!meta) continue;

    const pathInfo = pkg.InstallLocation ? String(pkg.InstallLocation) : undefined;
    const familyFromPath = /Microsoft\.[A-Za-z]+_[a-z0-9]+/i.exec(pathInfo || '')?.[0];
    const family = String(pkg.PackageFamilyName || familyFromPath || `${name}_8wekyb3d8bbwe`);

    const aumids: string[] = [];
    const push = (id?: string | null) => {
      const value = (id || '').trim();
      if (!value) return;
      const full = value.includes('!') ? value : `${family}!${value}`;
      if (!aumids.includes(full)) aumids.push(full);
    };

    const appIds = Array.isArray(pkg.AppIds) ? pkg.AppIds : pkg.AppIds ? [pkg.AppIds] : [];
    for (const id of appIds) push(String(id));
    push(startAppIds.get(family));
    // Known ids, in case the manifest query was blocked.
    push('Game');
    push('App');

    const installPath = pathInfo;
    const exe = installPath ? findExecutable(installPath) : null;
    add({
      kind: meta.kind,
      label: meta.label,
      packageFamilyName: family,
      aumids,
      installPath,
      executablePath: exe || undefined,
      version: pkg.Version ? String(pkg.Version) : undefined,
      versionSource: pkg.Version ? 'package' : 'unknown',
      dataPath: packageDataPath(family) || undefined
    });
  }

  // 2. Directory scans, for copies the package query could not report.
  for (const install of scanXboxGames()) add(install);
  for (const install of scanStandalone()) add(install);

  if (installs.length === 0) {
    return {
      found: false,
      installs: [],
      executablePath: null,
      installType: 'unknown',
      note: 'No Minecraft Bedrock installation was found on this PC.',
      trialNote: trialUnlockNote()
    };
  }

  // Prefer the full Store build, then a standalone copy, then preview/education.
  const rank: Record<BedrockInstall['kind'], number> = { store: 0, standalone: 1, beta: 2, education: 3 };
  installs.sort((a, b) => rank[a.kind] - rank[b.kind]);
  const primary = installs[0];

  return {
    found: true,
    installs,
    executablePath: primary.executablePath || null,
    installType: primary.kind,
    version: primary.version,
    note:
      installs.length > 1
        ? `${installs.length} Minecraft installs found — ${primary.label} is used by default.`
        : `${primary.label}${primary.version ? ` ${primary.version}` : ''} found.`,
    trialNote: trialUnlockNote()
  };
}

// ---------------------------------------------------------------------------
// Launch
// ---------------------------------------------------------------------------

function openAumid(aumid: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    try {
      const child = spawn('explorer.exe', [`shell:appsFolder\\${aumid}`], {
        windowsHide: true,
        detached: true,
        stdio: 'ignore'
      });
      child.on('error', () => done(false));
      // explorer.exe exits 1 when it cannot resolve the AUMID.
      child.on('close', (code) => done(code === 0 || code === null));
      child.unref();
      // explorer can stay alive as the shell; do not block the UI on it.
      setTimeout(() => done(true), 4000).unref();
    } catch {
      done(false);
    }
  });
}

function openProtocol(): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    try {
      const child = spawn('cmd.exe', ['/c', 'start', '', 'minecraft://'], { windowsHide: true });
      child.on('error', () => done(false));
      child.on('close', (code) => done(code === 0));
      setTimeout(() => done(true), 4000).unref();
    } catch {
      done(false);
    }
  });
}

function spawnExecutable(exe: string): Promise<number | null> {
  return new Promise((resolve) => {
    try {
      const child = spawn(exe, [], {
        windowsHide: false,
        detached: true,
        stdio: 'ignore',
        cwd: path.dirname(exe)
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
}

/**
 * Opens whatever Bedrock copy is installed — Store build, trial, preview or a
 * standalone "Minecraft for Windows" — starting it exactly as the Start menu
 * does. Nothing is modified.
 */
export async function launchBedrock(): Promise<BedrockLaunchResult> {
  const detected = await detectBedrock();
  const failures: string[] = [];

  for (const install of detected.installs) {
    for (const aumid of install.aumids || []) {
      if (await openAumid(aumid)) {
        return {
          success: true,
          command: `shell:appsFolder\\${aumid}`,
          via: 'aumid',
          install: install.label
        };
      }
      failures.push(aumid);
    }
    if (install.executablePath) {
      const pid = await spawnExecutable(install.executablePath);
      if (pid !== null) {
        return {
          success: true,
          command: install.executablePath,
          via: 'exe',
          pid,
          install: install.label
        };
      }
      failures.push(install.executablePath);
    }
  }

  // No registered package: hand off to the minecraft:// handler, which is what
  // Windows itself uses for "Play" on the Store page.
  if (await openProtocol()) {
    return { success: true, command: 'minecraft://', via: 'protocol' };
  }

  return {
    success: false,
    command: 'minecraft://',
    error:
      detected.installs.length === 0
        ? 'Minecraft Bedrock is not installed. Install it from the Microsoft Store, or install the free trial.'
        : `Windows refused every launch target: ${failures.join(', ')}`
  };
}

// ---------------------------------------------------------------------------
// Notes and paths
// ---------------------------------------------------------------------------

/**
 * Bedrock authentication is handled by Xbox Live inside the game. A launcher
 * can open the game and open the sign-in page, but it cannot grant access to
 * servers the signed-in account is not entitled to; that check happens on the
 * server. This note states that plainly instead of promising a bypass.
 */
export function trialUnlockNote(): string {
  return [
    'Bedrock starts the same way it does from the Start menu, including the free trial.',
    '',
    'Multiplayer on Bedrock is authenticated by Xbox Live inside the game. Signing in',
    'with the Microsoft account that owns Minecraft is what unlocks Realms and premium',
    'servers; the launcher cannot grant that access on an account that does not have it.'
  ].join('\n');
}

const EXECUTABLE_VERSION_CACHE = new Map<string, string | undefined>();

/** Drops the executable-version cache so a Rescan re-reads Windows. */
export function invalidateVersionCache(): void {
  EXECUTABLE_VERSION_CACHE.clear();
}

/**
 * Reads the real file version Windows reports for a standalone executable.
 * Returns undefined when the path is missing or Windows exposes no version;
 * this never invents a version from a folder name or modification date.
 */
export async function versionFromExecutable(executablePath?: string | null): Promise<string | undefined> {
  if (!executablePath) return undefined;
  const key = executablePath.toLowerCase();
  if (EXECUTABLE_VERSION_CACHE.has(key)) return EXECUTABLE_VERSION_CACHE.get(key);

  if (!fs.existsSync(executablePath)) {
    EXECUTABLE_VERSION_CACHE.set(key, undefined);
    return undefined;
  }

  const escaped = executablePath.replace(/'/g, "''");
  const out = await runPowerShell(
    `$v = (Get-Item -LiteralPath '${escaped}').VersionInfo; ` +
      `if ($v.ProductVersion) { $v.ProductVersion } elseif ($v.FileVersion) { $v.FileVersion }`
  );
  const version = out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);

  EXECUTABLE_VERSION_CACHE.set(key, version);
  return version;
}

/** Version string reported by the package or executable, when Windows can report one. */
export async function getBedrockVersion(executablePath?: string | null): Promise<string | undefined> {
  const detected = await detectBedrock();
  const match = detected.installs.find((i) => i.executablePath && i.executablePath === executablePath);
  if (match?.version) return match.version;
  if (detected.version) return detected.version;
  return versionFromExecutable(executablePath);
}

/** The selected com.mojang root (the folder that contains minecraftWorlds). */
export async function bedrockDataPath(): Promise<string | null> {
  const detected = await detectBedrock();
  return selectBedrockDataRoot(detected.installs).selectedPath;
}

// ---------------------------------------------------------------------------
// Is a Bedrock game actually running? Used by the overlay shortcut so the HUD
// never appears over unrelated applications. tasklist is a documented Windows
// query; it is cached briefly because it is only read on a shortcut press or a
// status poll.
// ---------------------------------------------------------------------------
let processProbe: { at: number; running: boolean } = { at: 0, running: false };

export async function bedrockProcessRunning(): Promise<boolean> {
  if (Date.now() - processProbe.at < 4000) return processProbe.running;
  const images = ['Minecraft.Windows.exe', 'MinecraftPreview.exe', 'Minecraft.exe'];
  let running = false;
  for (const image of images) {
    running = await new Promise<boolean>((resolve) => {
      execFile(
        'tasklist',
        ['/FI', `IMAGENAME eq ${image}`, '/NH'],
        { windowsHide: true, timeout: 4000 },
        (err, stdout) => {
          if (err) return resolve(false);
          resolve(new RegExp(`\b${image.replace('.', '\.')}\b`, 'i').test(String(stdout || '')));
        }
      );
    });
    if (running) break;
  }
  processProbe = { at: Date.now(), running };
  return running;
}
