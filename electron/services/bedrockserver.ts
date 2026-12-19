import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import AdmZip from 'adm-zip';
import { dataDir, getState, updateState, type ServerEntry } from '../store';
import {
  SERVER_SOFTWARE,
  supportedVersions,
  softwareInfo,
  type ServerSoftware
} from './servertemplates';
import {
  applyOptions,
  readOptions,
  restoreBackup,
  createBackup,
  deleteBackup,
  listBackups,
  type BackupSummary
} from './bedrockWorkspace';
import { clampMemory, lanIp } from './system';
import { downloadFile, fetchText, USER_AGENT } from '../http';
import { parsePlayerEvent, parseTickReport, sampleProcesses } from './serverstats';
import { checkPort, type PortStatus } from './portcheck';
const OFFICIAL_DOWNLOAD_URL = 'https://minecraft.net/en-us/download/server/bedrock/';

export const BDS_VERSION = '1.21.60';

/**
 * Microsoft only serves the current build through its download page, and that page is HTML, so the
 * version is read from the zip file name it links. There is no API to agree with, and a page whose
 * markup changes falls back to the version already known rather than failing the whole list.
 */
const BDS_VERSION_REGISTRY = 'https://raw.githubusercontent.com/Bedrock-OSS/BDS-Versions/main/versions.json';

/** Known Bedrock Dedicated Server builds, newest first. Used when the network is unavailable. */
const BDS_FALLBACK_VERSIONS = [
  '1.21.60', '1.21.50', '1.21.40', '1.21.30', '1.21.20', '1.21.10', '1.21.0',
  '1.20.80', '1.20.70', '1.20.60', '1.20.50', '1.20.40', '1.20.30', '1.20.10', '1.20.0',
  '1.19.70', '1.19.60', '1.19.50', '1.19.40', '1.19.30', '1.19.20', '1.19.10', '1.19.0',
  '1.18.30', '1.18.10', '1.18.0', '1.17.40', '1.17.30', '1.17.10', '1.17.0',
  '1.16.200', '1.16.100', '1.16.0', '1.14.60', '1.14.30', '1.14.0', '1.13.0', '1.12.0',
  '1.11.0', '1.10.0', '1.9.0', '1.8.0', '1.7.0', '1.6.0', '1.5.0', '1.4.0', '1.2.0'
];

function versionParts(version: string): number[] {
  return String(version)
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map((part) => Number(part) || 0);
}

function compareVersions(a: string, b: string): number {
  const left = versionParts(a);
  const right = versionParts(b);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index++) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Microsoft only serves the current build through its download page, and that page is HTML, so the
 * version is read from the zip file name it links. There is no API to agree with, and a page whose
 * markup changes falls back to the version already known rather than failing the whole list.
 *
 * The Bedrock-OSS BDS-Versions registry lists every published build, so the picker can offer all of
 * them (downloading older ones is manual, since Microsoft only hosts the current zip).
 */
export async function availableBdsVersions(): Promise<string[]> {
  const collected = new Set<string>();
  for (const version of BDS_FALLBACK_VERSIONS) collected.add(version);
  collected.add(BDS_VERSION);

  // 1. Bedrock-OSS registry (authoritative list of every published build).
  try {
    const text = await fetchText(BDS_VERSION_REGISTRY);
    let parsed: any = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    const visit = (value: any) => {
      if (value == null) return;
      if (typeof value === 'string') {
        const match = value.match(/(\d+(?:\.\d+){1,3})/);
        if (match) collected.add(match[1]);
        return;
      }
      if (Array.isArray(value)) {
        for (const item of value) visit(item);
        return;
      }
      if (typeof value === 'object') {
        for (const key of Object.keys(value)) {
          if (/^\d+(\.\d+)*$/.test(key)) collected.add(key);
          visit(value[key]);
        }
      }
    };
    visit(parsed);
  } catch {
    /* network or parse failure: keep the fallback list */
  }

  // 2. Microsoft's download page (current build).
  try {
    const html = await fetchText('https://www.minecraft.net/en-us/download/server/bedrock');
    const match = html.match(/bedrock-server[_-]?(\d+(?:\.\d+){1,3})\.zip/i);
    if (match?.[1]) collected.add(match[1]);
  } catch {
    /* offline: keep what we have */
  }

  return [...collected]
    .filter((version) => /^\d+(\.\d+)*$/.test(version))
    .sort((a, b) => compareVersions(b, a));
}

const MAX_LOG_LINES = 600;
const MAX_SAMPLE_HISTORY = 120;

type Sink = (type: string, payload: unknown) => void;

let sink: Sink = () => {};
export function setServerSink(fn: Sink) {
  sink = fn;
}

interface Runtime {
  child: ChildProcessWithoutNullStreams;
  startedAt: number;
  logs: string[];
  players: Set<string>;
  tps: number | null;
  mspt: number | null;
}

const runtimes = new Map<string, Runtime>();
const histories = new Map<string, Sample[]>();

interface Sample {
  t: number;
  ramMb: number;
  cpuPct: number | null;
  players: number;
  tps: number | null;
  mspt: number | null;
}

export function serverDir(id: string): string {
  return path.join(dataDir(), 'bedrock-servers', id);
}

function runtimeOf(id: string): Runtime | undefined {
  return runtimes.get(id);
}

function appendLog(id: string, line: string) {
  const runtime = runtimes.get(id);
  if (runtime) {
    runtime.logs.push(line);
    if (runtime.logs.length > MAX_LOG_LINES) runtime.logs.splice(0, runtime.logs.length - MAX_LOG_LINES);
    const tick = parseTickReport(line);
    if (tick) {
      runtime.tps = tick.tps ?? null;
      runtime.mspt = tick.mspt ?? null;
    }
    const player = parsePlayerEvent(line);
    if (player) {
      if (player.joined) runtime.players.add(player.name);
      else runtime.players.delete(player.name);
    }
  }
  sink('bds:log', { id, line });
}

function ingest(id: string, chunk: Buffer) {
  for (const line of String(chunk).split(/\r?\n/)) {
    if (line.trim().length > 0) appendLog(id, line);
  }
}

/** server.properties keys worth editing in the UI. Anything else is shown as a plain text row. */
const SETTINGS: Record<
  string,
  { label: string; hint: string; kind: 'text' | 'number' | 'boolean' | 'enum'; options?: string[] }
> = {
  'server-name': { label: 'Server name', kind: 'text', hint: 'Shown in the player list and join screen.' },
  gamemode: {
    label: 'Game mode',
    kind: 'enum',
    options: ['Survival', 'Creative', 'Adventure', 'Spectator'],
    hint: 'The mode new players start in.'
  },
  difficulty: {
    label: 'Difficulty',
    kind: 'enum',
    options: ['Peaceful', 'Easy', 'Normal', 'Hard'],
    hint: 'Set from the world settings; Bedrock keeps this per world.'
  },
  'max-players': { label: 'Max players', kind: 'number', hint: 'Number of join slots.' },
  'online-mode': {
    label: 'Online-mode (Xbox Live auth)',
    kind: 'boolean',
    hint: 'On: players need a real Microsoft account. Off: offline accounts can join.'
  },
  'allow-cheats': {
    label: 'Allow cheats',
    kind: 'boolean',
    hint: 'Turns on the cheats toggle and command access for players.'
  },
  'default-player-permission-level': {
    label: 'Default player permission',
    kind: 'enum',
    options: ['Visitor', 'Member', 'Operator', 'Custom'],
    hint: 'Permission level new players get.'
  },
  'server-port': { label: 'Port', kind: 'number', hint: 'Usually 19132, the default Bedrock port.' },
  'server-portv6': { label: 'IPv6 port', kind: 'number', hint: 'Only needed if you serve over IPv6.' },
  'world-name': { label: 'World name', kind: 'text', hint: 'Shown in the world list on the client.' },
  'level-name': { label: 'World folder', kind: 'text', hint: 'The folder inside worlds/ the server loads at start.' },
  'view-distance': { label: 'View distance', kind: 'number', hint: 'Chunks each client renders around itself.' },
  'tick-distance': { label: 'Tick distance', kind: 'number', hint: 'How far the server ticks the world.' },
  'player-prediction-distance': {
    label: 'Player prediction distance',
    kind: 'number',
    hint: 'Higher is smoother, costs CPU.'
  },
  'sync-chunk-writes': {
    label: 'Sync chunk writes',
    kind: 'boolean',
    hint: 'On is safer for a long-running world.'
  },
  'entity-merge-distance': {
    label: 'Entity merge distance',
    kind: 'number',
    hint: 'Lower merges fewer entities, less CPU.'
  },
  'max-entity-count': { label: 'Max entity count', kind: 'number', hint: 'A negative value means no limit.' },
  'allow-color-correction': {
    label: 'Allow colour correction',
    kind: 'boolean',
    hint: 'Some old clients cannot show this.'
  },
  'disable-persona': {
    label: 'Disable Xbox persona',
    kind: 'boolean',
    hint: 'Hides the skin/persona from other players.'
  },
  'client-side-chunk-generation-enabled': {
    label: 'Client-side chunk generation',
    kind: 'boolean',
    hint: 'Experimental; leave on unless you know why not.'
  },
  'content-log-file-enabled': {
    label: 'Log content errors',
    kind: 'boolean',
    hint: 'Writes content errors to a file.'
  },
  'compression-threshold': {
    label: 'Compression threshold',
    kind: 'number',
    hint: 'Lower compresses more; the default is 256.'
  },
  'server-type': {
    label: 'Server type',
    kind: 'enum',
    options: ['Reactor', 'Catalyst', 'Integrated'],
    hint: 'Only for third-party builds.'
  },
  'file-version': { label: 'File version', kind: 'text', hint: 'The server fills this in from its own build.' }
};

export interface BdsSettings {
  [key: string]: string | number | boolean;
}

function propertyKind(key: string): { label: string; hint: string; kind: 'text' | 'number' | 'boolean' | 'enum'; options?: string[] } {
  const known = SETTINGS[key];
  if (known) return { label: known.label, hint: known.hint, kind: known.kind, options: known.options };
  return { label: key.replace(/-/g, ' '), hint: 'Not a known key — it is saved as written.', kind: 'text' };
}

function formatProperty(key: string, value: string | number | boolean): string {
  const kind = propertyKind(key).kind;
  if (kind === 'boolean') return value ? 'true' : 'false';
  if (kind === 'number') {
    const n = Number(value);
    return String(Number.isFinite(n) ? n : value);
  }
  return String(value);
}

/** Reads the live server.properties into the shape the UI edits. */
export function readServerProperties(dir: string): BdsSettings {
  const file = path.join(dir, 'server.properties');
  if (!fs.existsSync(file)) return {};
  const out: BdsSettings = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const at = line.indexOf('=');
    if (at <= 0) continue;
    const key = line.slice(0, at).trim();
    if (key) out[key] = line.slice(at + 1).trim();
  }
  return out;
}

/**
 * Writes back the known keys and keeps every other line (including keys the UI does not know) intact.
 * Re-reading on every write means a property the server changed itself is not overwritten blindly.
 */
function writeServerProperties(dir: string, values: BdsSettings): void {
  const file = path.join(dir, 'server.properties');
  const known = new Set(Object.keys(values));
  const escaped = (key: string) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let text: string;
  if (fs.existsSync(file)) {
    const kept: string[] = [];
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const at = line.indexOf('=');
      const key = at > 0 ? line.slice(0, at).trim() : '';
      if (key && known.has(key)) kept.push(`${key}=${formatProperty(key, values[key] as string | number | boolean)}`);
      else kept.push(line);
    }
    text = kept.join('\n');
  } else {
    text = '';
  }
  for (const key of known) {
    if (!new RegExp(`^${escaped(key)}=`).test(text)) {
      text += text.length > 0 && !text.endsWith('\n') ? '\n' : '';
      text += `${key}=${formatProperty(key, values[key] as string | number | boolean)}\n`;
    }
  }
  fs.writeFileSync(file, text.endsWith('\n') ? text : `${text}\n`);
}

export interface BdsBuild {
  arch: string;
  url: string;
  sizeHint: string;
}

/** Only Windows has an official package today; macOS/Linux cannot run BDS. */
export function officialBuild(version: string = BDS_VERSION): BdsBuild | null {
  if (process.platform !== 'win32') return null;
  return {
    arch: process.arch === 'arm64' ? 'arm64' : 'x86_64',
    url: `https://www.minecraft.net/bedrockdedicatedserver/bin-win/bedrock-server-${version}.zip`,
    sizeHint: 'about 60 MB'
  };
}

function extractZip(zipPath: string, target: string): string {
  const zip = new AdmZip(zipPath);
  const entries = zip.getEntries();
  if (entries.length === 0) throw new Error('The downloaded file is empty.');
  // The official archive has one top-level folder; unwrap it when it is the only entry.
  const rootEntries = entries.filter((entry) => !entry.entryName.includes('/'));
  const base = rootEntries.length === 1 && rootEntries[0].isDirectory ? rootEntries[0].entryName : '';
  const filter = (entry: { entryName: string }) =>
    base === '' || entry.entryName === base || entry.entryName.startsWith(`${base}/`);
  return path.join(target, base);
}

export async function downloadBds(id: string, version: string = BDS_VERSION): Promise<string> {
  const build = officialBuild(version);
  if (!build) throw new Error('Bedrock Dedicated Server is only supported on Windows.');
  const dir = serverDir(id);
  fs.mkdirSync(dir, { recursive: true });
  const zip = path.join(dir, 'bedrock-server.zip');
  try {
    await downloadFile({ url: build.url, dest: zip });
  } catch (error) {
    throw new Error(
      `The download failed: ${(error as Error).message}. Download it from ${OFFICIAL_DOWNLOAD_URL} and unzip it into the server folder, then press Rescan.`
    );
  }
  try {
    return extractZip(zip, dir);
  } finally {
    fs.rmSync(zip, { force: true });
  }
}

export interface BdsServer extends ServerEntry {
  /** The build this server was created for, before the binary reports its own. */
  bedrockVersion?: string;
  software: 'bedrock';
  hasServerFiles: boolean;
  version: string | null;
  installedBytes: number;
  worldCount: number;
  lastBackup: BackupSummary | null;
}

/** Everything a list row needs, with live process state merged in. */
export function listBdsServers() {
  return getState()
    .servers.filter((entry) => entry.software === 'bedrock' || entry.id.startsWith('bds-'))
    .map((entry) => {
      const dir = serverDir(entry.id);
      const runtime = runtimeOf(entry.id);
      const history = histories.get(entry.id) || [];
      const latest = history[history.length - 1];
      return {
        ...entry,
        software: 'bedrock' as const,
        running: !!runtime,
        pid: runtime?.child.pid,
        startedAt: runtime?.startedAt,
        address: `localhost:${entry.port}`,
        lanAddress: `${lanIp()}:${entry.port}`,
        uptimeMs: runtime ? Date.now() - runtime.startedAt : 0,
        players: runtime ? runtime.players.size : 0,
        maxPlayers: entry.maxPlayers,
        tps: runtime?.tps ?? latest?.tps ?? null,
        mspt: runtime?.mspt ?? latest?.mspt ?? null,
        hasServerFiles: fs.existsSync(path.join(dir, 'bedrock_server.exe')),
        // The build the server was created with; the running binary overwrites it with its own.
        version: readVersion(dir) || entry.bedrockVersion,
        installedBytes: directorySize(dir),
        worldCount: listBdsWorlds(entry.id).length,
        lastBackup: latestBackup(entry.id)
      };
    });
}

function readVersion(dir: string): string | null {
  const values = readServerProperties(dir);
  const raw = values['file-version'] ?? values['server-version'];
  return typeof raw === 'string' && raw ? raw : null;
}

export function latestBackup(id: string): BackupSummary | null {
  const backups = listBackups(path.join(serverDir(id), 'backups'));
  return backups.length > 0 ? backups[0] : null;
}

function directorySize(target: string, depth = 5): number {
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
      if (entry.isDirectory()) total += depth > 0 ? directorySize(full, depth - 1) : 0;
      else total += fs.statSync(full).size;
    } catch {
      /* an unreadable entry still counts as present */
    }
  }
  return total;
}

export interface BdsCreateInput {
  name?: string;
  port?: number;
  memoryMb?: number;
  motd?: string;
  maxPlayers?: number;
  onlineMode?: boolean;
  gamemode?: 'survival' | 'creative' | 'adventure' | 'spectator';
  levelName?: string;
  worldType?: 'flat' | 'default' | 'large_biomes' | 'amplified';
  seed?: string;
  allowCheats?: boolean;
  version?: string;
}

export function createBdsServer(input: BdsCreateInput): ServerEntry {
  const used = new Set(getState().servers.map((server) => server.port));
  // An omitted port means the default; an explicit 0 is a typo, not a request for it.
  const port = input.port === undefined || input.port === null ? 19132 : Number(input.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port must be a number between 1 and 65535.');
  if (used.has(port)) {
    const taken = getState().servers.find((server) => server.port === port);
    throw new Error(`Port ${port} is already used by ${taken ? taken.name : 'another server'}. Pick a different port.`);
  }
  const version = (input.version || BDS_VERSION).trim();
  if (!/^\d+(\.\d+)*$/.test(version)) throw new Error(`Unsupported Bedrock version: ${version}.`);

  const levelName = (input.levelName || input.name || 'world').trim().replace(/[/\\:*?"<>|]/g, '_') || 'world';
  const entry: ServerEntry = {
    id: `bds-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: (input.name || 'Bedrock server').trim() || 'Bedrock server',
    mcVersion: version,
    bedrockVersion: version,
    software: 'bedrock',
    port,
    memoryMb: clampMemory(input.memoryMb || 1024, 1024),
    motd: (input.motd || 'Bedrock server').trim() || 'Bedrock server',
    maxPlayers: Math.max(1, Math.min(100, Number(input.maxPlayers) || 10)),
    onlineMode: input.onlineMode !== false,
    gamemode: (input.gamemode || 'survival') as ServerEntry['gamemode'],
    difficulty: 'normal',
    seed: (input.seed || '').trim(),
    whitelist: false,
    created: Date.now()
  };
  const dir = serverDir(entry.id);
  fs.mkdirSync(dir, { recursive: true });
  writeBdsDefaults(dir, entry);
  // The folder itself is created before the process ever runs, so a "create" that fails is visible.
  appendLog(entry.id, `Created ${entry.name} on port ${entry.port}.`);
  updateState({ servers: [...getState().servers, entry] });
  return entry;
}

function writeBdsDefaults(dir: string, entry: ServerEntry): void {
  const properties: BdsSettings = {
    'server-name': entry.name,
    gamemode: entry.gamemode === 'creative' ? 'Creative' : entry.gamemode === 'adventure' ? 'Adventure' : 'Survival',
    difficulty: 'Normal',
    'max-players': entry.maxPlayers,
    'online-mode': entry.onlineMode ? 'true' : 'false',
    'allow-cheats': 'false',
    'server-port': entry.port,
    'server-portv6': 19133,
    'enable-lan-visibility': true,
    'view-distance': 8,
    'tick-distance': 4,
    'player-prediction-distance': 12,
    'sync-chunk-writes': true,
    'max-entity-count': -1,
    'disable-replication-constraints': false,
    'block-network-id-hashes': false,
    'compression-threshold': 256,
    'client-side-chunk-generation-enabled': true,
    'server-type': 'Reactor',
    'content-log-file-enabled': false,
    'initial-server-broadcast-packet': true,
    'require-resource-pack': false,
    'texture-pack-required': false,
    'default-player-permission-level': 'Member'
  };
  writeServerProperties(dir, properties);
}

function ensureStatsLoop() {
  if (statsTimer) return;
  statsTimer = setInterval(() => void sampleBds(), 5000);
}

let statsTimer: NodeJS.Timeout | null = null;

async function sampleBds() {
  if (runtimes.size === 0) {
    if (statsTimer) clearInterval(statsTimer);
    statsTimer = null;
    return;
  }
  const pids = [...runtimes.values()]
    .map((runtime) => runtime.child.pid)
    .filter((pid): pid is number => !!pid);
  let processes: Map<number, { ramMb: number; cpuPct: number | null }> = new Map();
  try {
    processes = await sampleProcesses(pids);
  } catch {
    /* a failed sample keeps the last known numbers */
  }
const stats: Record<string, { samples: Sample[] }> = {};
  for (const [id, runtime] of runtimes) {
    const proc = runtime.child.pid ? processes.get(runtime.child.pid) : undefined;
    const history = histories.get(id) || [];
    history.push({
      t: Date.now(),
      ramMb: proc?.ramMb ?? 0,
      cpuPct: proc?.cpuPct ?? null,
      players: runtime.players.size,
      tps: runtime.tps,
      mspt: runtime.mspt
    });
    if (history.length > MAX_SAMPLE_HISTORY) history.splice(0, history.length - MAX_SAMPLE_HISTORY);
    histories.set(id, history);
    stats[id] = { samples: history };
  }
  sink('bds:stats', stats);
}

export function bdsStats(id: string) {
  return histories.get(id) || [];
}

export function bdsLogs(id: string) {
  return runtimes.get(id)?.logs || [];
}

export function bdsServerVersion(id: string): string | null {
  return readVersion(serverDir(id));
}

export async function startBdsServer(id: string): Promise<{ ok: boolean; pid?: number; error?: string }> {
  const entry = getState().servers.find((server) => server.id === id);
  if (!entry) throw new Error('Server not found');
  if (runtimes.has(id)) return { ok: true, pid: undefined };

  const dir = serverDir(id);
  if (!fs.existsSync(path.join(dir, 'bedrock_server.exe'))) {
    await downloadBds(id);
  }

  appendLog(id, `Starting ${entry.name} on port ${entry.port}…`);
  const child = spawn(path.join(dir, 'bedrock_server.exe'), [], {
    cwd: dir,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe']
  }) as ChildProcessWithoutNullStreams;
  const runtime: Runtime = {
    child,
    startedAt: Date.now(),
    logs: [],
    players: new Set(),
    tps: null,
    mspt: null
  };
  runtimes.set(id, runtime);
  histories.set(id, []);
  child.stdout.on('data', (chunk: Buffer) => ingest(id, chunk));
  child.stderr.on('data', (chunk: Buffer) => ingest(id, chunk));
  child.on('error', (error) => appendLog(id, `Could not start the server: ${error.message}`));
  child.on('close', (code) => {
    runtimes.delete(id);
    appendLog(id, `The server process exited (code ${code ?? 0}).`);
    sink('bds:state', listBdsServers());
  });

  updateState({
    servers: getState().servers.map((server) =>
      server.id === id ? { ...server, lastStarted: Date.now() } : server
    )
  });
  sink('bds:state', listBdsServers());
  ensureStatsLoop();

  const started = await waitForReady(id, START_TIMEOUT_MS);
  if (!started.ok) {
    appendLog(id, `Did not see the server come online: ${started.reason}`);
    return { ok: false, error: started.reason };
  }
  return { ok: true, pid: child.pid };
}

async function waitForReady(id: string, timeoutMs: number): Promise<{ ok: boolean; reason?: string }> {
  const deadline = Date.now() + timeoutMs;
  let poll = 0;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const runtime = runtimes.get(id);
    if (!runtime) return { ok: false, reason: 'The server process stopped before it came online — see the log.' };
    if (/Server started\.|Default game server version/i.test(runtime.logs.join('\n'))) return { ok: true };
    poll++;
    if (runtime.logs.length === 0 && poll > 60) {
      return { ok: false, reason: 'The server printed nothing; it may have failed to start.' };
    }
  }
  return { ok: false, reason: 'Timed out waiting for the server to start.' };
}

export async function stopBdsServer(id: string, force = false): Promise<void> {
  const runtime = runtimes.get(id);
  if (!runtime) return;
  if (!force) {
    try {
      runtime.child.stdin.write('/stop\n');
    } catch {
      /* stdin closed */
    }
  }
  const deadline = Date.now() + 20_000;
  while (runtimes.has(id) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (runtimes.has(id)) {
    appendLog(id, 'Server did not stop in time; killing the process.');
    runtime.child.kill();
  }
}

export async function deleteBdsServer(id: string, keepWorlds = true) {
  await stopBdsServer(id, true).catch(() => {});
  runtimes.delete(id);
  histories.delete(id);
  updateState({ servers: getState().servers.filter((server) => server.id !== id) });
  if (!keepWorlds) fs.rmSync(serverDir(id), { recursive: true, force: true });
  return true;
}

export function sendBdsCommand(id: string, command: string): boolean {
  const runtime = runtimes.get(id);
  if (!runtime) throw new Error('The server is not running.');
  const clean = String(command || '').replace(/[\r\n]+/g, ' ').trim();
  if (!clean) return false;
  try {
    runtime.child.stdin.write(`${clean}\n`);
  } catch {
    appendLog(id, 'Could not send that command: the server console closed.');
    return false;
  }
  appendLog(id, `> ${clean}`);
  return true;
}

export async function bdsPortStatus(id: string): Promise<PortStatus> {
  const entry = getState().servers.find((server) => server.id === id);
  if (!entry) throw new Error('Server not found');
  return checkPort(entry.port);
}

/** Writes the given keys, refuses a port change (the port is only read at start). */
export function updateBdsSettings(id: string, values: BdsSettings): { ok: boolean } {
  const entry = getState().servers.find((server) => server.id === id);
  if (!entry) throw new Error('Server not found');
  const merged: BdsSettings = { ...readServerProperties(serverDir(id)) };
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === '') continue;
    merged[key] = value;
  }
  if (Number(merged['server-port'] ?? entry.port) !== entry.port) {
    throw new Error('The port is only read when the server starts — stop it, change the port, then start it again.');
  }
  writeServerProperties(serverDir(id), merged);
  if (runtimes.has(id)) sendBdsCommand(id, '/reload');
  return { ok: true };
}

export interface BdsWorld {
  id: string;
  name: string;
  path: string;
  sizeBytes: number;
  modified: number;
}

export function listBdsWorlds(id: string): BdsWorld[] {
  const root = path.join(serverDir(id), 'worlds');
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => {
      const full = path.join(root, entry.name);
      let size = 0;
      try {
        for (const file of fs.readdirSync(full, { recursive: true } as any)) {
          const stat = fs.statSync(path.join(full, file as string));
          if (stat.isFile()) size += stat.size;
        }
      } catch {
        /* an unreadable folder still shows up with its name */
      }
      return { id: entry.name, name: entry.name, path: full, sizeBytes: size, modified: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => b.modified - a.modified);
}

export function bdsWorldBackup(id: string, worldId?: string) {
  return createBackup(path.join(serverDir(id), 'backups'), worldId && worldId !== 'all' ? worldId : 'packs');
}

export function bdsRestoreBackup(id: string, file: string) {
  return restoreBackup(path.join(serverDir(id), 'backups'), file);
}

export function bdsDeleteBackup(id: string, file: string) {
  return deleteBackup(path.join(serverDir(id), 'backups'), file);
}

export function bdsBackupList(id: string): BackupSummary[] {
  return listBackups(path.join(serverDir(id), 'backups'));
}

export function bdsWorldProperties(id: string) {
  return readOptions(serverDir(id));
}

export function bdsApplyWorldOptions(id: string, values: Record<string, string>) {
  return applyOptions(serverDir(id), values);
}

export interface BdsBenchmark {
  ok: boolean;
  loginMs: number | null;
  worldLoadMs: number | null;
  message: string;
}

/**
 * Bedrock measures its own login and world-load times and logs them; this does not measure them
 * from outside, so it says so instead of inventing numbers. Wire up a real measurement when the
 * server log parsing for those lines exists.
 */
export async function benchmarkServer(id: string): Promise<BdsBenchmark> {
  if (!runtimes.has(id)) return { ok: false, loginMs: null, worldLoadMs: null, message: 'Start the server to benchmark it.' };
  return {
    ok: true,
    loginMs: null,
    worldLoadMs: null,
    message: 'Bedrock logs its own load times; the launcher does not measure them yet.'
  };
}

export interface BdsTestResult {
  ok: boolean;
  message: string;
  detail?: string;
}

/** Checks the folder looks like a real BDS install before the user starts it. */
export function diagnoseBds(id: string): BdsTestResult {
  const entry = getState().servers.find((server) => server.id === id);
  if (!entry) return { ok: false, message: 'That server does not exist.' };
  const dir = serverDir(id);
  const missing: string[] = [];
  if (!fs.existsSync(dir)) missing.push('The server folder is gone.');
  if (!fs.existsSync(path.join(dir, 'bedrock_server.exe'))) {
    missing.push('bedrock_server.exe is not in the folder. Create the server here so Infinity downloads it, or copy the official files in and press Rescan.');
  }
  if (!fs.existsSync(path.join(dir, 'server.properties'))) {
    missing.push('server.properties is missing — start the server once and it is written.');
  }
  if (missing.length) return { ok: false, message: missing.join(' '), detail: dir };
  const runtime = runtimes.get(id);
  return { ok: true, message: runtime ? 'The server is running.' : 'The folder looks right.', detail: dir };
}

export interface BdsDownloadState {
  downloading: boolean;
  progress: number;
  message: string;
}

const downloads = new Map<string, BdsDownloadState>();

export function downloadState(id: string): BdsDownloadState {
  return downloads.get(id) || { downloading: false, progress: 0, message: 'Ready to download.' };
}

export async function ensureBdsDownloaded(id: string, onProgress?: (percent: number) => void): Promise<void> {
  if (fs.existsSync(path.join(serverDir(id), 'bedrock_server.exe'))) return;
  if (process.platform !== 'win32') {
    throw new Error('Bedrock Dedicated Server is only available on Windows.');
  }
  if (!officialBuild()) throw new Error('Could not find a download for this PC.');
  const publish = (state: BdsDownloadState) => sink('bds:download', { id, ...state });
  downloads.set(id, { downloading: true, progress: 0, message: 'Downloading the official Bedrock server…' });
  publish(downloads.get(id)!);
  try {
    await downloadBds(id);
    downloads.set(id, { downloading: false, progress: 100, message: 'Downloaded and unzipped.' });
  } catch (error) {
    downloads.set(id, { downloading: false, progress: 0, message: (error as Error).message });
    throw error;
  }
  publish(downloads.get(id)!);
  onProgress?.(100);
}

export function bdsServerDir(id: string): string {
  return serverDir(id);
}

export function bdsProperties(id: string) {
  return readServerProperties(serverDir(id));
}

export function updateBdsProperty(id: string, key: string, value: string | number | boolean) {
  updateBdsSettings(id, { [key]: value });
  return readServerProperties(serverDir(id));
}

export const START_TIMEOUT_MS = 180_000;

