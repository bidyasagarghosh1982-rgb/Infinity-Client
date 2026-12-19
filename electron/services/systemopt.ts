import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { app, shell } from 'electron';

const run = promisify(execFile);

/** Windows' built-in High performance plan. Balanced is the usual default. */
const HIGH_PERFORMANCE = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
const BALANCED = '381b4222-f694-41f0-9685-ff5bb260df2e';

const TEMP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SCAN_ENTRY_LIMIT = 4000;

export interface PowerPlan {
  guid: string;
  name: string;
}

export interface OptimizerScan {
  cpu: string;
  cores: number;
  threads: number;
  ramTotalMb: number;
  ramFreeMb: number;
  gpu: string;
  os: string;
  powerPlan: PowerPlan;
  temp: { path: string; files: number; bytes: number };
  gameDirSizeMb: number;
  admin: boolean;
  scannedAt: number;
}

export interface OptimizeAction {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface OptimizeResult {
  actions: OptimizeAction[];
  freedBytes: number;
  previousPlan: PowerPlan | null;
  plan: PowerPlan;
  finishedAt: number;
}

function userDataDir(): string {
  try {
    return app.getPath('userData');
  } catch {
    return path.join(os.homedir(), '.infinity-launcher');
  }
}

function stateFile(): string {
  return path.join(userDataDir(), 'optimizer-state.json');
}

function readSavedPlan(): string | null {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(), 'utf8')) as { previousPlanGuid?: string };
    return raw.previousPlanGuid || null;
  } catch {
    return null;
  }
}

function savePreviousPlan(guid: string): void {
  try {
    fs.mkdirSync(userDataDir(), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify({ previousPlanGuid: guid }, null, 2));
  } catch {
    /* best effort */
  }
}

function parsePowerPlan(text: string): PowerPlan {
  const match = text.match(/GUID:\s*([0-9a-f-]{36})\s*(?:\(([^)]*)\))?/i);
  if (!match) return { guid: '', name: 'Unknown' };
  return { guid: match[1], name: (match[2] || match[1]).trim() };
}

export async function activePowerPlan(): Promise<PowerPlan> {
  if (process.platform !== 'win32') return { guid: '', name: 'Not Windows' };
  try {
    const { stdout } = await run('powercfg', ['/getactivescheme'], { timeout: 4000, windowsHide: true });
    return parsePowerPlan(stdout);
  } catch {
    return { guid: '', name: 'Unknown' };
  }
}

function isAdmin(): boolean {
  if (process.platform !== 'win32') return false;
  try {
    // `net session` only succeeds from an elevated prompt; it is a read-only probe here.
    execFileSync('net', ['session'], { stdio: 'ignore', timeout: 2000 });
    return true;
  } catch {
    return false;
  }
}

async function gpuName(): Promise<string> {
  if (process.platform !== 'win32') return 'Unknown';
  try {
    const { stdout } = await run(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name'
      ],
      { timeout: 6000, windowsHide: true }
    );
    const names = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    return names.join(' / ') || 'Unknown';
  } catch {
    return 'Unknown';
  }
}

/** Only walks the temp folder, and only counts files old enough to be cleaned. */
async function measureTemp(dir: string): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  let seen = 0;
  const cutoff = Date.now() - TEMP_MAX_AGE_MS;

  async function walk(current: string, depth: number): Promise<void> {
    if (depth > 2 || seen > SCAN_ENTRY_LIMIT) return;
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (++seen > SCAN_ENTRY_LIMIT) return;
      const full = path.join(current, entry.name);
      try {
        const stat = await fsp.lstat(full);
        if (stat.mtimeMs >= cutoff) continue;
        if (entry.isDirectory()) await walk(full, depth + 1);
        else if (entry.isFile()) {
          files++;
          bytes += stat.size;
        }
      } catch {
        /* locked or vanished */
      }
    }
  }

  await walk(dir, 0);
  return { files, bytes };
}

function dirSizeMb(dir: string): number {
  let bytes = 0;
  let seen = 0;
  const walk = (current: string, depth: number) => {
    if (depth > 2 || seen > 2500) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (++seen > 2500) return;
      const full = path.join(current, entry.name);
      try {
        const stat = fs.lstatSync(full);
        if (entry.isDirectory()) walk(full, depth + 1);
        else bytes += stat.size;
      } catch {
        /* ignore */
      }
    }
  };
  walk(dir, 0);
  return Math.round((bytes / 1048576) * 10) / 10;
}

function minecraftDir(): string {
  const home = os.homedir();
  const candidates = [
    path.join(home, 'AppData', 'Roaming', '.minecraft'),
    path.join(home, 'AppData', 'Roaming', 'com.modrinth.theseus', 'profiles')
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return '';
}

export async function scan(): Promise<OptimizerScan> {
  const cpus = os.cpus();
  const plan = await activePowerPlan();
  const tmp = os.tmpdir();
  const temp = await measureTemp(tmp);
  const mcDir = minecraftDir();
  return {
    cpu: cpus[0]?.model?.trim() || 'Unknown CPU',
    cores: cpus.length,
    threads: cpus.length,
    ramTotalMb: Math.round(os.totalmem() / 1048576),
    ramFreeMb: Math.round(os.freemem() / 1048576),
    gpu: await gpuName(),
    os: `${os.type()} ${os.release()} (${process.arch})`,
    powerPlan: plan,
    temp: { path: tmp, files: temp.files, bytes: temp.bytes },
    gameDirSizeMb: mcDir ? dirSizeMb(mcDir) : 0,
    admin: isAdmin(),
    scannedAt: Date.now()
  };
}

async function setPowerPlan(guid: string): Promise<boolean> {
  if (process.platform !== 'win32') return false;
  try {
    await run('powercfg', ['/setactive', guid], { timeout: 6000, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

async function cleanTemp(dir: string): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  let seen = 0;
  const root = path.resolve(dir) + path.sep;
  const cutoff = Date.now() - TEMP_MAX_AGE_MS;

  async function walk(current: string, depth: number): Promise<void> {
    if (depth > 2 || seen > SCAN_ENTRY_LIMIT) return;
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (++seen > SCAN_ENTRY_LIMIT) return;
      const full = path.join(current, entry.name);
      if (!path.resolve(full).startsWith(root)) continue;
      try {
        const stat = await fsp.lstat(full);
        if (stat.mtimeMs >= cutoff) continue;
        if (entry.isDirectory()) {
          await walk(full, depth + 1);
          await fsp.rmdir(full).catch(() => {});
        } else if (entry.isFile()) {
          const size = stat.size;
          await fsp.unlink(full);
          files++;
          bytes += size;
        }
      } catch {
        /* in use */
      }
    }
  }

  await walk(dir, 0);
  return { files, bytes };
}

/**
 * Two safe actions only:
 *  - switch to the High performance power plan (restorable),
 *  - delete temp files older than a day.
 * No registry, services, startup apps or processes are touched. Recommendations for those are
 * links into Windows Settings on the Optimizer page.
 */
export async function optimize(): Promise<OptimizeResult> {
  const before = await activePowerPlan();
  const actions: OptimizeAction[] = [];

  if (before.guid && before.guid !== HIGH_PERFORMANCE) {
    savePreviousPlan(before.guid);
    const ok = await setPowerPlan(HIGH_PERFORMANCE);
    actions.push({
      id: 'power',
      label: 'High performance power plan',
      ok,
      detail: ok ? `Switched from ${before.name}` : 'Windows refused the change (run the launcher as administrator to allow it)'
    });
  } else {
    actions.push({
      id: 'power',
      label: 'High performance power plan',
      ok: true,
      detail: before.guid === HIGH_PERFORMANCE ? 'Already active' : 'Not available on this system'
    });
  }

  const cleaned = await cleanTemp(os.tmpdir());
  actions.push({
    id: 'temp',
    label: 'Clean temporary files older than 24 h',
    ok: true,
    detail: cleaned.files
      ? `${cleaned.files} files · ${(cleaned.bytes / 1048576).toFixed(1)} MB freed`
      : 'Nothing old enough to remove'
  });

  return {
    actions,
    freedBytes: cleaned.bytes,
    previousPlan: before.guid ? before : null,
    plan: await activePowerPlan(),
    finishedAt: Date.now()
  };
}

export async function restore(): Promise<OptimizeResult> {
  const previous = readSavedPlan();
  const actions: OptimizeAction[] = [];
  if (previous) {
    const ok = await setPowerPlan(previous);
    actions.push({
      id: 'power',
      label: 'Restore the previous power plan',
      ok,
      detail: ok ? 'Previous plan restored' : 'Windows refused the change'
    });
    try {
      fs.unlinkSync(stateFile());
    } catch {
      /* already gone */
    }
  } else {
    actions.push({ id: 'power', label: 'Restore the previous power plan', ok: true, detail: 'No saved plan' });
  }
  return { actions, freedBytes: 0, previousPlan: null, plan: await activePowerPlan(), finishedAt: Date.now() };
}

const SETTINGS_PAGES: Record<string, string> = {
  startup: 'ms-settings:startupapps',
  power: 'ms-settings:powersleep',
  display: 'ms-settings:display',
  graphics: 'ms-settings:display-advancedgraphics',
  storage: 'ms-settings:storagesense',
  update: 'ms-settings:windowsupdate'
};

export async function openSettings(page: string): Promise<boolean> {
  const target = SETTINGS_PAGES[page];
  if (!target) return false;
  try {
    await shell.openExternal(target);
    return true;
  } catch {
    return false;
  }
}
