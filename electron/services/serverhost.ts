import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dataDir, getState, updateState, type ServerEntry } from '../store';
import { clampMemory, lanIp } from './system';
import { javaVersion } from './launcher';
import {
  SERVER_SOFTWARE,
  prepareServer,
  softwareInfo,
  supportedVersions,
  writeVelocityConfig,
  type ServerSoftware
} from './servertemplates';
import { parsePlayerEvent, parseTickReport, sampleProcesses } from './serverstats';
import { checkPort, type PortStatus } from './portcheck';

/**
 * Local Minecraft server hosting, the way Feather Client does it: create a server, pick a
 * flavour and version, press start, and join it from the launcher. Everything runs on this PC.
 */

type Sink = (type: string, payload: unknown) => void;

let sink: Sink = () => {};
export function setServerSink(fn: Sink) {
  sink = fn;
}

export interface ServerSample {
  t: number;
  tps: number | null;
  mspt: number | null;
  ramMb: number;
  cpuPct: number | null;
  players: number;
}

interface Runtime {
  child: ChildProcessWithoutNullStreams;
  startedAt: number;
  logs: string[];
  stopping?: boolean;
  players: Set<string>;
  tps: number | null;
  mspt: number | null;
}

const runtimes = new Map<string, Runtime>();
const histories = new Map<string, ServerSample[]>();
const MAX_LOG_LINES = 600;
const MAX_SAMPLES = 120;

export function serverDir(id: string): string {
  return path.join(dataDir(), 'servers', id);
}

function cacheDir(): string {
  return path.join(dataDir(), 'servers', '_cache');
}

function requireServer(id: string): ServerEntry {
  const found = getState().servers.find((s) => s.id === id);
  if (!found) throw new Error('Server not found');
  return found;
}

function appendLog(id: string, line: string) {
  const runtime = runtimes.get(id);
  if (runtime) {
    runtime.logs.push(line);
    if (runtime.logs.length > MAX_LOG_LINES) runtime.logs.splice(0, runtime.logs.length - MAX_LOG_LINES);
    // Keep refreshing: the first report of a booting server says "0.0ms", later ones are real.
    const reading = parseTickReport(line);
    if (reading) {
      runtime.tps = reading.tps;
      runtime.mspt = reading.mspt;
    }
    const player = parsePlayerEvent(line);
    if (player) {
      if (player.joined) runtime.players.add(player.name);
      else runtime.players.delete(player.name);
    }
  }
  sink('server:log', { id, line });
}

function ingest(id: string, chunk: Buffer) {
  const text = String(chunk);
  for (const line of text.split(/\r?\n/)) {
    if (line.trim().length > 0) appendLog(id, line);
  }
}

function writeProperties(entry: ServerEntry) {
  const dir = serverDir(entry.id);
  const info = softwareInfo(entry.software);
  if (info.proxy) {
    writeVelocityConfig(
      dir,
      entry.port,
      entry.motd || `${entry.name} proxy`,
      entry.onlineMode !== false,
      entry.maxPlayers
    );
    return;
  }
  const props: Record<string, string> = {
    'server-port': String(entry.port),
    'max-players': String(entry.maxPlayers),
    motd: entry.motd || `${entry.name} - hosted by Infinity`,
    'online-mode': entry.onlineMode ? 'true' : 'false',
    'enforce-secure-profile': entry.onlineMode ? 'true' : 'false',
    'view-distance': '8',
    'simulation-distance': '6',
    'spawn-protection': '0',
    difficulty: entry.difficulty || 'easy',
    gamemode: entry.gamemode || 'survival',
    'level-seed': entry.seed || '',
    pvp: 'true',
    'white-list': entry.whitelist ? 'true' : 'false',
    'level-name': 'world'
  };
  const body = Object.entries(props)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  fs.writeFileSync(path.join(dir, 'server.properties'), `${body}\n`);
  fs.writeFileSync(path.join(dir, 'eula.txt'), `# Accepted in Infinity Launcher\neula=true\n`);
}

/** Everything the launcher knows about every server, with live numbers when it is running. */
export function listServers() {
  return getState().servers.map((entry) => {
    const runtime = runtimes.get(entry.id);
    const history = histories.get(entry.id) || [];
    const latest = history[history.length - 1];
    return {
      ...entry,
      software: entry.software || 'vanilla',
      running: !!runtime,
      pid: runtime?.child.pid,
      startedAt: runtime?.startedAt,
      address: `localhost:${entry.port}`,
      lanAddress: `${lanIp()}:${entry.port}`,
      uptimeMs: runtime ? Date.now() - runtime.startedAt : 0,
      players: runtime ? runtime.players.size : 0,
      tps: runtime?.tps ?? latest?.tps ?? null,
      mspt: runtime?.mspt ?? latest?.mspt ?? null
    };
  });
}

export interface CreateServerInput {
  name?: string;
  mcVersion: string;
  software?: ServerSoftware;
  port?: number;
  memoryMb?: number;
  motd?: string;
  maxPlayers?: number;
  onlineMode?: boolean;
  gamemode?: ServerEntry['gamemode'];
  difficulty?: ServerEntry['difficulty'];
  seed?: string;
  whitelist?: boolean;
}

export async function createServer(input: CreateServerInput): Promise<ServerEntry> {
  if (!input.mcVersion) throw new Error('Pick a Minecraft version for the server');
  const software: ServerSoftware = SERVER_SOFTWARE.some((s) => s.id === input.software)
    ? (input.software as ServerSoftware)
    : 'vanilla';
  const used = new Set(getState().servers.map((s) => s.port));
  let port = Number(input.port) || 25565;
  while (used.has(port) && port < 25600) port++;
  const memory = clampMemory(input.memoryMb, 2048);
  const entry: ServerEntry = {
    id: randomUUID(),
    name: input.name?.trim() || `${softwareInfo(software).label} ${input.mcVersion}`,
    mcVersion: input.mcVersion,
    software,
    port,
    memoryMb: memory,
    motd: input.motd?.trim() || `${input.name?.trim() || 'Infinity'} server`,
    maxPlayers: Math.max(1, Math.min(200, Number(input.maxPlayers) || 10)),
    onlineMode: input.onlineMode !== false,
    gamemode: input.gamemode || 'survival',
    difficulty: input.difficulty || 'easy',
    seed: (input.seed || '').trim(),
    whitelist: input.whitelist === true,
    created: Date.now()
  };
  fs.mkdirSync(serverDir(entry.id), { recursive: true });
  writeProperties(entry);
  updateState({ servers: [...getState().servers, entry] });
  return entry;
}

export function updateServer(id: string, patch: Partial<ServerEntry>): ServerEntry {
  const entry = requireServer(id);
  const next: ServerEntry = {
    ...entry,
    ...patch,
    memoryMb: clampMemory(patch.memoryMb ?? entry.memoryMb, entry.memoryMb),
    port: Number(patch.port) || entry.port
  };
  updateState({ servers: getState().servers.map((s) => (s.id === id ? next : s)) });
  const dir = serverDir(id);
  if (fs.existsSync(dir)) writeProperties(next);
  return next;
}

function spawnServer(java: string, file: string, args: string[], dir: string, kind: 'jar' | 'script' | 'javaargs') {
  if (kind === 'script') {
    // Forge/NeoForge run scripts call `java` from PATH and read the heap from user_jvm_args.txt.
    const javaDir = path.dirname(java);
    const env = { ...process.env, PATH: `${javaDir}${path.delimiter}${process.env.PATH ?? ''}` };
    const command = process.platform === 'win32' ? 'cmd.exe' : 'bash';
    const commandArgs = process.platform === 'win32' ? ['/c', file, ...args] : [file, ...args];
    return spawn(command, commandArgs, { cwd: dir, windowsHide: true, env });
  }
  // 'javaargs' launches the server directly; 'jar' launches our downloaded server.jar.
  return spawn(java, args, { cwd: dir, windowsHide: true });
}

export async function startServer(id: string) {
  const entry = requireServer(id);
  if (runtimes.has(id)) return { ok: true, alreadyRunning: true };
  const dir = serverDir(id);
  fs.mkdirSync(dir, { recursive: true });

  const settings = getState().settings;
  const java = settings.javaPath || 'java';
  const info = await javaVersion(java);
  if (!info) throw new Error(`Could not start "${java}". Set the Java path in Settings → Java runtime.`);
  if (info.major < 17) throw new Error(`Minecraft servers need Java 17+ and "${java}" is Java ${info.major}.`);

  const memory = clampMemory(entry.memoryMb, 2048);
  const software = softwareInfo(entry.software);
  appendLog(id, `Preparing ${entry.name} (${software.label} ${entry.mcVersion})…`);

  const prepared = await prepareServer({
    software: (entry.software as ServerSoftware) || 'vanilla',
    mcVersion: entry.mcVersion,
    dir,
    cacheDir: cacheDir(),
    java,
    memoryMb: memory,
    memoryDefaultMb: memory,
    log: (line) => appendLog(id, line)
  });

  writeProperties(entry);
  appendLog(id, `Starting ${software.label} ${entry.mcVersion} on localhost:${entry.port} with ${memory} MB`);

  const args =
    prepared.kind === 'jar' ? [`-Xms${Math.min(1024, memory)}M`, `-Xmx${memory}M`, ...prepared.args] : prepared.args;
  const child = spawnServer(java, prepared.file, args, dir, prepared.kind);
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

  child.stdout.on('data', (d) => ingest(id, d));
  child.stderr.on('data', (d) => ingest(id, d));
  child.on('error', (err) => appendLog(id, `Failed to start Java: ${err.message}`));
  child.on('close', (code) => {
    runtimes.delete(id);
    appendLog(id, `Server stopped (exit code ${code ?? 0})`);
    sink('server:state', listServers());
  });

  updateState({ servers: getState().servers.map((s) => (s.id === id ? { ...s, lastStarted: Date.now() } : s)) });
  sink('server:state', listServers());
  ensureStatsLoop();
  return { ok: true, pid: child.pid };
}

/**
 * Samples every running server: RAM/CPU from the OS, TPS from the server's own tick report.
 * Started lazily and stopped again when nothing is running, so an idle launcher costs nothing.
 */
let statsTimer: NodeJS.Timeout | null = null;
let statsTick = 0;

function ensureStatsLoop() {
  if (statsTimer) return;
  statsTimer = setInterval(() => void sampleAll(), 3000);
}

async function sampleAll() {
  if (runtimes.size === 0) {
    if (statsTimer) clearInterval(statsTimer);
    statsTimer = null;
    return;
  }
  const pids = [...runtimes.values()].map((runtime) => runtime.child.pid).filter((pid): pid is number => !!pid);
  const processes = await sampleProcesses(pids);
  statsTick++;
  const paint: Record<string, { samples: ServerSample[] }> = {};

  for (const [id, runtime] of runtimes) {
    const entry = getState().servers.find((server) => server.id === id);
    const info = softwareInfo(entry?.software);
    if (!info.proxy && statsTick % 2 === 0) {
      try {
        runtime.child.stdin.write('tick query\n');
      } catch {
        /* server shutting down */
      }
    }
    const proc = runtime.child.pid ? processes.get(runtime.child.pid) : undefined;
    // A single failed OS sample should not make the graph drop to zero.
    const previous = (histories.get(id) || []).slice(-1)[0];
    const sample: ServerSample = {
      t: Date.now(),
      tps: runtime.tps,
      mspt: runtime.mspt,
      ramMb: proc?.ramMb ?? previous?.ramMb ?? 0,
      cpuPct: proc?.cpuPct ?? previous?.cpuPct ?? null,
      players: runtime.players.size
    };
    const history = histories.get(id) || [];
    history.push(sample);
    if (history.length > MAX_SAMPLES) history.splice(0, history.length - MAX_SAMPLES);
    histories.set(id, history);
    paint[id] = { samples: history };
  }
  sink('server:stats', paint);
}

export function serverStats(id: string): ServerSample[] {
  return histories.get(id) || [];
}

/** Rewrites server.properties / velocity.toml after a settings change and returns the entry. */
export function rewriteConfig(id: string): ServerEntry {
  const entry = requireServer(id);
  if (fs.existsSync(serverDir(id))) writeProperties(entry);
  return entry;
}

export function serverTemplates() {
  return SERVER_SOFTWARE;
}

export async function serverVersions(software: ServerSoftware): Promise<string[]> {
  try {
    return await supportedVersions(software);
  } catch (err) {
    throw new Error(`Could not reach ${softwareInfo(software).label}: ${(err as Error).message}`);
  }
}

export async function serverPortStatus(id: string): Promise<PortStatus> {
  const entry = requireServer(id);
  return checkPort(entry.port);
}

export function sendCommand(id: string, command: string) {
  const runtime = runtimes.get(id);
  if (!runtime) throw new Error('That server is not running');
  const clean = String(command || '').replace(/[\r\n]+/g, ' ').trim();
  if (!clean) return false;
  runtime.child.stdin.write(`${clean}\n`);
  appendLog(id, `> ${clean}`);
  return true;
}

export async function stopServer(id: string, force = false) {
  const runtime = runtimes.get(id);
  if (!runtime) return { ok: true, alreadyStopped: true };
  runtime.stopping = true;
  if (!force) {
    try {
      runtime.child.stdin.write('stop\n');
    } catch {
      /* stdin already closed */
    }
    const started = Date.now();
    while (runtimes.has(id) && Date.now() - started < 12_000) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  if (runtimes.has(id)) {
    runtime.child.kill();
    appendLog(id, 'Server killed');
  }
  return { ok: true };
}

export async function deleteServer(id: string) {
  await stopServer(id, true).catch(() => {});
  runtimes.delete(id);
  histories.delete(id);
  updateState({ servers: getState().servers.filter((s) => s.id !== id) });
  fs.rmSync(serverDir(id), { recursive: true, force: true });
  return true;
}

export function serverLogs(id: string): string[] {
  return runtimes.get(id)?.logs ?? [];
}

/** Stops every server before the app quits so no orphaned Java process is left behind. */
export async function stopAllServers() {
  for (const id of [...runtimes.keys()]) {
    await stopServer(id, true).catch(() => {});
  }
}
