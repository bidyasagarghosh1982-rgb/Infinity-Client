import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { installVersion, extractNatives, isAllowed, osContext, paths, clientJarPath, resolveVersion } from './mojang';
import type { Account, Instance, Settings } from '../store';
import { getState } from '../store';
import { clampMemory } from './system';

export interface LaunchEvents {
  onProgress?: (phase: string, current: number, total: number, label: string) => void;
  onLog?: (stream: 'stdout' | 'stderr', line: string) => void;
  onExit?: (code: number | null) => void;
}

export interface LaunchResult {
  pid?: number;
  command: string;
}

function buildClasspath(version: any, gameDir: string): string {
  const ctx = osContext();
  const entries: string[] = [];
  for (const lib of version.libraries || []) {
    if (!isAllowed(lib.rules, ctx)) continue;
    const artifact = lib.downloads?.artifact;
    if (artifact?.path) entries.push(path.join(paths(gameDir).libraries, artifact.path));
    else if (lib.name && !lib.natives) entries.push(path.join(paths(gameDir).libraries, mavenPath(lib.name)));
  }
  entries.push(clientJarPath(gameDir, version.rootId || version.id));
  return entries.join(path.delimiter);
}

function mavenPath(name: string): string {
  const parts = String(name).split(':');
  const [group, artifact, ver, rest] = parts;
  const classifier = rest?.replace('@jar', '');
  return path.join(
    group.replace(/\./g, '/'),
    artifact,
    ver,
    `${artifact}-${ver}${classifier ? `-${classifier}` : ''}.jar`
  );
}

function substitute(template: string, vars: Record<string, string>): string {
  return template.replace(/\$\{([^}]+)\}/g, (match, key) => (key in vars ? vars[key] : match));
}

function flattenArgs(args: any[], vars: Record<string, string>, ctx = osContext()): string[] {
  const out: string[] = [];
  for (const arg of args || []) {
    if (typeof arg === 'string') {
      out.push(substitute(arg, vars));
    } else if (arg && typeof arg === 'object') {
      if (!isAllowed(arg.rules, ctx)) continue;
      const values = Array.isArray(arg.value) ? arg.value : [arg.value];
      for (const value of values) if (typeof value === 'string') out.push(substitute(value, vars));
    }
  }
  return out;
}

export async function javaVersion(javaPath: string): Promise<{ major: number; raw: string } | null> {
  return new Promise((resolve) => {
    const child = spawn(javaPath, ['-version'], { windowsHide: true });
    let out = '';
    const done = () => {
      const match = out.match(/version "?(\d+)(?:\.(\d+))?/);
      if (!match) return resolve(null);
      const major = match[1] === '1' ? Number(match[2] || 0) : Number(match[1]);
      resolve({ major, raw: out.trim() });
    };
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('error', () => resolve(null));
    child.on('close', done);
  });
}

/**
 * Writes the launcher's graphics preferences into the instance's options.txt before launch.
 * Minecraft reads this file on startup, so the FPS cap and perf toggles apply immediately.
 */
function applyGameOptions(instanceDir: string, settings: Settings) {
  const file = path.join(instanceDir, 'options.txt');
  let lines: string[] = [];
  try {
    lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  } catch {
    /* first launch - the game will fill in the rest */
  }
  const set = (key: string, value: string) => {
    const index = lines.findIndex((line) => line.startsWith(`${key}:`));
    if (index >= 0) lines[index] = `${key}:${value}`;
    else lines.push(`${key}:${value}`);
  };
  if (settings.maxFps && settings.maxFps > 0) set('maxFps', String(Math.round(settings.maxFps)));
  // Minecraft 26.3 stores these as strings: graphicsPreset:"fast", renderClouds:"false".
  if (settings.performanceMode) {
    set('graphicsPreset', '"fast"');
    set('renderDistance', '8');
    set('simulationDistance', '8');
    set('entityShadows', 'false');
    set('particles', '2');
    set('renderClouds', '"false"');
    set('biomeBlendRadius', '1');
    set('entityDistanceScaling', '0.5');
  }
  // Frozen: maximum FPS on OpenGL 2.2.
  if (settings.graphicsApi === 'frozen') {
    set('graphicsPreset', '"fast"');
    set('renderDistance', '4');
    set('simulationDistance', '4');
    set('entityShadows', 'false');
    set('particles', '2');
    set('renderClouds', '"false"');
    set('mipmapLevels', '0');
    set('biomeBlendRadius', '0');
    set('entityDistanceScaling', '0.4');
    set('maxFps', '9999');
  }
  // Write the file when the game already has one, or when this launch set options itself, so the
  // first launch of a new instance already starts with the chosen fast settings.
  if (lines.length > 0) fs.writeFileSync(file, `${lines.filter((line) => line.length > 0).join('\n')}\n`);
}

export async function launchInstance(
  instance: Instance,
  account: Account,
  settings: Settings,
  versionIdForInstance: string,
  events: LaunchEvents = {}
): Promise<LaunchResult> {
  const gameDir = settings.gameDir;
  const instanceDir = path.join(gameDir, 'instances', instance.id);
  fs.mkdirSync(instanceDir, { recursive: true });

  const version = await resolveVersion(versionIdForInstance);
  const installed = await installVersion(gameDir, versionIdForInstance, instanceDir, events.onProgress, (line) =>
    events.onLog?.('stdout', line)
  );
  const nativesDir = path.join(instanceDir, 'natives');
  extractNatives(installed.natives, nativesDir);
  applyGameOptions(instanceDir, settings);
  const dhFile = path.join(instanceDir, 'infinity-distant-horizons.json');
  if (settings.distantHorizons) {
    try {
      fs.writeFileSync(dhFile, JSON.stringify({
        enabled: true,
        lodDistance: Math.min(64, Math.max(8, settings.dhLodDistance ?? 32)),
        quality: settings.dhQuality ?? 'medium',
        threads: Math.min(4, Math.max(1, settings.dhThreads ?? 2))
      }, null, 2));
    } catch { /* ignore */ }
  } else {
    try { fs.rmSync(dhFile, { force: true }); } catch { /* ignore */ }
  }

  const java = instance.javaPath || settings.javaPath || 'java';
  const javaInfo = await javaVersion(java);
  if (!javaInfo) {
    throw new Error(
      `Could not run "${java}". Install Java 21+ or set the path in Settings. Minecraft needs Java to start.`
    );
  }
  const required = version.javaVersion?.majorVersion || 8;
  if (javaInfo.major < required) {
    throw new Error(
      `This version needs Java ${required} but "${java}" is Java ${javaInfo.major}. Point Settings → Java at a Java ${required} install.`
    );
  }

  const classpath = buildClasspath(version, gameDir);
  const assetsIndexName = version.assetIndex?.id || version.assets || 'legacy';
  const variables: Record<string, string> = {
    auth_player_name: account.name,
    version_name: versionIdForInstance,
    game_directory: instanceDir,
    assets_root: path.join(paths(gameDir).assets),
    game_assets: path.join(paths(gameDir).assets, 'virtual', assetsIndexName),
    assets_index_name: assetsIndexName,
    auth_uuid: account.uuid,
    auth_access_token: account.accessToken || '0',
    auth_session: account.accessToken || '0',
    user_type: account.type === 'microsoft' ? 'msa' : 'legacy',
    version_type: version.type || 'release',
    user_properties: '{}',
    clientid: 'Infinity',
    auth_xuid: account.xuid || '',
    natives_directory: nativesDir,
    launcher_name: 'Infinity',
    launcher_version: '1.0.0',
    classpath,
    library_directory: paths(gameDir).libraries,
    classpath_separator: path.delimiter,
    resolution_width: String(settings.gameWidth || 1280),
    resolution_height: String(settings.gameHeight || 720)
  };

  const jvmArgs = version.arguments?.jvm
    ? flattenArgs(version.arguments.jvm, variables)
    : [
        `-Djava.library.path=${nativesDir}`,
        '-Dminecraft.launcher.brand=Infinity',
        '-Dminecraft.launcher.version=1.0.0',
        '-cp',
        classpath
      ];

  let gameArgs: string[];
  if (version.arguments?.game) {
    gameArgs = flattenArgs(version.arguments.game, variables);
    // Infinity always sets its own resolution/window flags for legacy profiles
    if (!gameArgs.includes('--width')) {
      gameArgs.push('--width', String(settings.gameWidth || 1280), '--height', String(settings.gameHeight || 720));
    }
    if (settings.fullscreen && !gameArgs.includes('--fullscreen')) gameArgs.push('--fullscreen');
  } else {
    gameArgs = substitute(version.minecraftArguments || '', variables).split(' ').filter(Boolean);
  }

  // Never hand the JVM more than the machine can actually back.
  const memory = clampMemory(instance.memoryMb || settings.memoryMb, 2048);
  const extraJvm = `${instance.jvmArgs ?? settings.jvmArgs ?? ''}`.split(/\s+/).filter(Boolean);
  const graphicsApi = settings.graphicsApi || 'opengl';
  const graphicsJvm = [`-Dinfinity.graphicsApi=${graphicsApi}`];
  if (graphicsApi === 'frozen') {
    graphicsJvm.push(
      '-Dinfinity.graphics.frozen.opengl=2.2',
      '-Dorg.lwjgl.opengl.Display.allowSoftwareOpenGL=false',
      '-Dorg.lwjgl.opengl.Display.vsync=false',
      '-Dfrozen.maxFps=9999'
    );
    extraJvm.push(
      '-XX:+UseG1GC', '-XX:+AlwaysPreTouch', '-XX:+DisableExplicitGC',
      '-XX:+UseStringDeduplication', '-XX:+UseCompressedOops', '-XX:+UseNUMA',
      '-Xmn1024m', '-XX:MaxGCPauseMillis=2', '-XX:+AggressiveOpts'
    );
  }
  if (settings.distantHorizons) graphicsJvm.push('-Dinfinity.distantHorizons=true');
  const args = [`-Xms${Math.min(1024, memory)}M`, `-Xmx${memory}M`, ...graphicsJvm, ...extraJvm, ...jvmArgs, version.mainClass, ...gameArgs];

  const command = `${java} ${args.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ')}`;
  events.onLog?.('stdout', `Launching ${versionIdForInstance} with ${javaInfo.raw.split('\n')[0]}`);

  const child = spawn(java, args, { cwd: instanceDir, windowsHide: false });
  child.stdout.on('data', (d) =>
    String(d)
      .split(/\r?\n/)
      .filter(Boolean)
      .forEach((line) => events.onLog?.('stdout', line))
  );
  child.stderr.on('data', (d) =>
    String(d)
      .split(/\r?\n/)
      .filter(Boolean)
      .forEach((line) => events.onLog?.('stderr', line))
  );
  child.on('error', (err) => events.onLog?.('stderr', `Failed to start Java: ${err.message}`));
  child.on('close', (code) => events.onExit?.(code));

  const state = getState();
  const idx = state.instances.findIndex((i) => i.id === instance.id);
  if (idx >= 0) state.instances[idx].lastPlayed = Date.now();

  return { pid: child.pid, command };
}
