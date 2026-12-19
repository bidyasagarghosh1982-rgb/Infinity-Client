import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { downloadFile, fetchJson, fetchText } from '../http';
import { getVersionJson } from './mojang';

/**
 * Server software templates.
 *
 * Every supported flavour is described once here: how its version numbers map to a Minecraft
 * version, where its download comes from, and how the launcher has to start it afterwards.
 * Vanilla/Paper/Purpur/Fabric/Velocity ship a runnable jar; Forge and NeoForge install
 * themselves through their vendor installer on the first start.
 */
export type ServerSoftware = 'vanilla' | 'paper' | 'purpur' | 'fabric' | 'forge' | 'neoforge' | 'velocity';

export interface SoftwareInfo {
  id: ServerSoftware;
  label: string;
  blurb: string;
  /** Paper forks take plugins, mod loaders take mods. */
  content: 'none' | 'plugins' | 'mods';
  /** Proxies have no world, no EULA and no server.properties. */
  proxy?: boolean;
  /** Installed by the vendor installer jar before the first launch. */
  installer?: boolean;
  /** Which list the version picker should show. */
  versions: 'mojang' | 'paper' | 'purpur' | 'fabric' | 'forge' | 'neoforge' | 'velocity';
}

export const SERVER_SOFTWARE: SoftwareInfo[] = [
  {
    id: 'vanilla',
    label: 'Vanilla',
    blurb: 'The official Mojang server. Exactly the game, no plugins, no mods.',
    content: 'none',
    versions: 'mojang'
  },
  {
    id: 'paper',
    label: 'Paper',
    blurb: 'Drop-in vanilla upgrade: much faster ticks, plugins and a real /tps command.',
    content: 'plugins',
    versions: 'paper'
  },
  {
    id: 'purpur',
    label: 'Purpur',
    blurb: 'Paper plus hundreds of extra gameplay and performance switches.',
    content: 'plugins',
    versions: 'purpur'
  },
  {
    id: 'fabric',
    label: 'Fabric',
    blurb: 'Light mod loader. Add Lithium, Carpet, Fabric API and friends.',
    content: 'mods',
    installer: true,
    versions: 'fabric'
  },
  {
    id: 'forge',
    label: 'Forge',
    blurb: 'The classic mod loader most big modpacks are built for. Installs on first start.',
    content: 'mods',
    installer: true,
    versions: 'forge'
  },
  {
    id: 'neoforge',
    label: 'NeoForge',
    blurb: 'Modern Forge fork, used by nearly every new modpack. Installs on first start.',
    content: 'mods',
    installer: true,
    versions: 'neoforge'
  },
  {
    id: 'velocity',
    label: 'Velocity',
    blurb: 'Proxy that puts several servers behind one address.',
    content: 'plugins',
    proxy: true,
    versions: 'velocity'
  }
];

export function softwareInfo(id: string | undefined): SoftwareInfo {
  return SERVER_SOFTWARE.find((s) => s.id === id) || SERVER_SOFTWARE[0];
}

const FILL = 'https://fill.papermc.io/v3/projects';

/** Newest first, so the picker opens on the version people actually want. */
function sortVersions(list: string[]): string[] {
  const numeric = (v: string) => v.split(/[.-]/).map((part) => Number(part) || 0);
  return [...new Set(list)].sort((a, b) => {
    const left = numeric(a);
    const right = numeric(b);
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      const diff = (right[i] || 0) - (left[i] || 0);
      if (diff !== 0) return diff;
    }
    return b.localeCompare(a);
  });
}

interface FillVersion {
  version: { id: string; support?: { status?: string } };
  builds?: number[];
}

async function paperLikeVersions(project: 'paper' | 'velocity'): Promise<string[]> {
  const data = await fetchJson<{ versions: FillVersion[] | Record<string, string[]> }>(`${FILL}/${project}/versions`);
  const raw = Array.isArray(data.versions)
    ? data.versions.map((entry) => entry.version.id)
    : Object.values(data.versions).flat();
  return sortVersions(raw.filter((id) => !/-pre|-rc/i.test(id)));
}

/** Minecraft versions each software can actually run, newest first. */
export async function supportedVersions(software: ServerSoftware): Promise<string[]> {
  switch (software) {
    case 'paper':
      return paperLikeVersions('paper');
    case 'velocity':
      return paperLikeVersions('velocity');
    case 'purpur': {
      const data = await fetchJson<{ versions: string[] }>('https://api.purpurmc.org/v2/purpur');
      return sortVersions((data.versions || []).filter((id) => !/snapshot|pre|rc/i.test(id)));
    }
    case 'fabric': {
      const data = await fetchJson<{ version: string; stable: boolean }[]>('https://meta.fabricmc.net/v2/versions/game');
      return sortVersions(data.filter((entry) => entry.stable).map((entry) => entry.version));
    }
    case 'forge': {
      const data = await fetchJson<{ promos: Record<string, string> }>(
        'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json'
      );
      const versions = Object.keys(data.promos || {})
        .map((key) => key.replace(/-(latest|recommended)$/, ''))
        .filter((id) => /^\d+\.\d+(\.\d+)?$/.test(id));
      return sortVersions(versions);
    }
    case 'neoforge': {
      const xml = await fetchText('https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml');
      const versions = [...xml.matchAll(/<version>([^<]+)<\/version>/g)]
        .map((match) => match[1])
        .filter((id) => !/alpha|beta|snapshot/i.test(id));
      return sortVersions(versions.map(neoforgeToMc).filter(Boolean) as string[]);
    }
    default:
      return [];
  }
}

/** 21.1.268 -> 1.21.1, 26.1.0.0 -> 26.1, 20.4.237 -> 1.20.4. */
export function neoforgeToMc(neoforgeVersion: string): string {
  const parts = neoforgeVersion.split(/[.+-]/);
  const major = Number(parts[0]);
  if (!Number.isFinite(major)) return '';
  if (major >= 26) return `${parts[0]}.${parts[1] || '0'}`;
  const minor = parts[1] || '0';
  return minor === '0' ? `1.${parts[0]}` : `1.${parts[0]}.${minor}`;
}

export interface ResolvedDownload {
  url: string;
  name: string;
  sha256?: string;
}

async function paperDownload(project: 'paper' | 'velocity', version: string): Promise<ResolvedDownload> {
  const build = await fetchJson<{
    id?: number;
    downloads?: Record<string, { name: string; url: string; checksums?: { sha256?: string } }>;
  }>(`${FILL}/${project}/versions/${encodeURIComponent(version)}/builds/latest`);
  const download = build.downloads?.['server:default'];
  if (!download) throw new Error(`${project} has no server download for ${version}`);
  return { url: download.url, name: download.name, sha256: download.checksums?.sha256 };
}

export async function fabricLoader(mcVersion: string): Promise<string> {
  // The per-game list only contains loaders that actually support that version.
  const forGame = await fetchJson<{ loader: { version: string; stable?: boolean } }[]>(
    `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`
  );
  const pick = forGame.find((entry) => entry.loader?.stable) || forGame[0];
  if (pick?.loader?.version) return pick.loader.version;
  const all = await fetchJson<{ version: string; stable: boolean }[]>('https://meta.fabricmc.net/v2/versions/loader');
  const fallback = all.find((entry) => entry.stable)?.version || all[0]?.version;
  if (!fallback) throw new Error(`Fabric does not support ${mcVersion} yet`);
  return fallback;
}

/** The Fabric installer jar; running it produces fabric-server-launch.jar. */
async function fabricInstaller(): Promise<ResolvedDownload> {
  const xml = await fetchText('https://maven.fabricmc.net/net/fabricmc/fabric-installer/maven-metadata.xml');
  const release = xml.match(/<release>([^<]+)<\/release>/)?.[1];
  if (!release) throw new Error('Could not read the Fabric installer version');
  return {
    url: `https://maven.fabricmc.net/net/fabricmc/fabric-installer/${release}/fabric-installer-${release}.jar`,
    name: `fabric-installer-${release}.jar`
  };
}

export async function forgeVersion(mcVersion: string): Promise<string> {
  const data = await fetchJson<{ promos: Record<string, string> }>(
    'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json'
  );
  const promos = data.promos || {};
  return promos[`${mcVersion}-recommended`] || promos[`${mcVersion}-latest`] || '';
}

export async function neoforgeVersion(mcVersion: string): Promise<string> {
  const xml = await fetchText('https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml');
  const all = [...xml.matchAll(/<version>([^<]+)<\/version>/g)]
    .map((match) => match[1])
    .filter((id) => !/alpha|beta|snapshot/i.test(id));
  const matches = all.filter((id) => neoforgeToMc(id) === mcVersion);
  return sortVersions(matches)[0] || '';
}

async function downloadFor(software: ServerSoftware, mcVersion: string): Promise<ResolvedDownload> {
  switch (software) {
    case 'paper':
      return paperDownload('paper', mcVersion);
    case 'purpur':
      return {
        url: `https://api.purpurmc.org/v2/purpur/${encodeURIComponent(mcVersion)}/latest/download`,
        name: `purpur-${mcVersion}.jar`
      };
    case 'fabric':
      return fabricInstaller();
    case 'velocity':
      return paperDownload('velocity', mcVersion);
    case 'forge': {
      const version = await forgeVersion(mcVersion);
      if (!version) throw new Error(`Forge has no build for ${mcVersion} yet`);
      return {
        url: `https://maven.minecraftforge.net/releases/net/minecraftforge/forge/${mcVersion}-${version}/forge-${mcVersion}-${version}-installer.jar`,
        name: `forge-${mcVersion}-${version}-installer.jar`
      };
    }
    case 'neoforge': {
      const version = await neoforgeVersion(mcVersion);
      if (!version) throw new Error(`NeoForge has no build for ${mcVersion} yet`);
      return {
        url: `https://maven.neoforged.net/releases/net/neoforged/neoforge/${version}/neoforge-${version}-installer.jar`,
        name: `neoforge-${version}-installer.jar`
      };
    }
    default: {
      const version = await getVersionJson(mcVersion);
      const server = version?.downloads?.server;
      if (!server?.url) throw new Error(`${mcVersion} has no official server download`);
      return { url: server.url, name: `minecraft-server-${mcVersion}.jar` };
    }
  }
}

function verifySha256(file: string, expected?: string) {
  if (!expected) return;
  const digest = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if (digest !== expected) {
    fs.rmSync(file, { force: true });
    throw new Error('Downloaded server jar did not match its published checksum');
  }
}

/** Downloads (once, into the shared cache) and returns the path of the jar for this software. */
export async function cachedServerJar(
  cacheDir: string,
  software: ServerSoftware,
  mcVersion: string,
  log: (line: string) => void
): Promise<string> {
  fs.mkdirSync(cacheDir, { recursive: true });
  const target = path.join(cacheDir, `${software}-${mcVersion.replace(/[^\w.-]/g, '_')}.jar`);
  if (fs.existsSync(target) && fs.statSync(target).size > 1024) return target;

  log(`Fetching ${softwareInfo(software).label} ${mcVersion}…`);
  const download = await downloadFor(software, mcVersion);
  await downloadFile({ url: download.url, dest: target });
  verifySha256(target, download.sha256);
  log(`Downloaded ${download.name}`);
  return target;
}

export interface PreparedServer {
  /** Jar or script to execute (unused for 'javaargs', which is all arguments). */
  file: string;
  /**
   * Arguments for the Java binary. Installer software launches through the @args files the
   * installer wrote, so the launcher owns a real Java process instead of a cmd.exe wrapper:
   * that keeps RAM/CPU sampling and "stop" pointed at the server itself.
   */
  args: string[];
  kind: 'jar' | 'script' | 'javaargs';
}

/** Forge/NeoForge write their module path into libraries/**\/win_args.txt (or unix_args.txt). */
function findArgsFile(dir: string): string | null {
  const name = process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt';
  const walk = (current: string, depth: number): string | null => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return null;
    }
    for (const entry of entries) {
      if (entry.isFile() && entry.name === name) return path.join(current, entry.name);
    }
    if (depth <= 0) return null;
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const found = walk(path.join(current, entry.name), depth - 1);
      if (found) return found;
    }
    return null;
  };
  return walk(path.join(dir, 'libraries'), 8);
}

function runInstaller(
  java: string,
  installer: string,
  dir: string,
  log: (line: string) => void,
  extraArgs: string[] = ['--installServer', dir]
) {
  return new Promise<void>((resolve, reject) => {
    log('Running the vendor installer (this can take a few minutes)…');
    const child = spawn(java, ['-jar', installer, ...extraArgs], { cwd: dir, windowsHide: true });
    child.stdout.on('data', (data: Buffer) => {
      const text = String(data).trim();
      if (text) log(text.split(/\r?\n/).slice(-1)[0]);
    });
    child.stderr.on('data', (data: Buffer) => {
      const text = String(data).trim();
      if (text) log(text.split(/\r?\n/).slice(-1)[0]);
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Installer exited with code ${code}`));
    });
  });
}

/**
 * Makes sure the server directory has something runnable for this entry.
 * For jar software that is `server.jar` in the server folder; for Forge/NeoForge it is the
 * generated run script, produced by the vendor installer on the first start.
 */
export async function prepareServer(opts: {
  software: ServerSoftware;
  mcVersion: string;
  dir: string;
  cacheDir: string;
  java: string;
  memoryMb: number;
  memoryDefaultMb: number;
  log: (line: string) => void;
}): Promise<PreparedServer> {
  const info = softwareInfo(opts.software);
  fs.mkdirSync(opts.dir, { recursive: true });

  if (opts.software === 'fabric') {
    // Fabric ships an installer that writes fabric-server-launch.jar and the vanilla server jar.
    const launch = path.join(opts.dir, 'fabric-server-launch.jar');
    if (!fs.existsSync(launch) || fs.statSync(launch).size < 1024) {
      const installer = await cachedServerJar(opts.cacheDir, 'fabric', opts.mcVersion, opts.log);
      const loader = await fabricLoader(opts.mcVersion);
      await runInstaller(
        opts.java,
        installer,
        opts.dir,
        opts.log,
        ['server', '-mcversion', opts.mcVersion, '-loader', loader, '-downloadMinecraft']
      );
      if (!fs.existsSync(launch)) {
        throw new Error('The Fabric installer finished but fabric-server-launch.jar is missing — check the log above');
      }
    }
    return { file: launch, args: ['-jar', launch, 'nogui'], kind: 'jar' };
  }

  if (!info.installer) {
    const target = path.join(opts.dir, 'server.jar');
    if (!fs.existsSync(target) || fs.statSync(target).size < 1024) {
      const cached = await cachedServerJar(opts.cacheDir, opts.software, opts.mcVersion, opts.log);
      fs.copyFileSync(cached, target);
    }
    return { file: target, args: ['-jar', target, 'nogui'], kind: 'jar' };
  }

  const scriptName = process.platform === 'win32' ? 'run.bat' : 'run.sh';
  const script = path.join(opts.dir, scriptName);
  if (!fs.existsSync(script)) {
    const installer = await cachedServerJar(opts.cacheDir, opts.software, opts.mcVersion, opts.log);
    await runInstaller(opts.java, installer, opts.dir, opts.log);
    if (!fs.existsSync(script)) {
      throw new Error(`The ${info.label} installer finished but ${scriptName} is missing — check the log above`);
    }
  }
  // Forge/NeoForge read their heap from user_jvm_args.txt, not from the command line.
  fs.writeFileSync(
    path.join(opts.dir, 'user_jvm_args.txt'),
    `# Written by Infinity Launcher\n-Xms${Math.min(1024, opts.memoryDefaultMb)}M\n-Xmx${opts.memoryMb}M\n`
  );

  const argsFile = findArgsFile(opts.dir);
  if (argsFile) {
    const relative = path.relative(opts.dir, argsFile).split(path.sep).join('/');
    return { file: argsFile, args: ['@user_jvm_args.txt', `@${relative}`, 'nogui'], kind: 'javaargs' };
  }
  return { file: script, args: ['nogui'], kind: 'script' };
}

/** Sets one top-level key in a TOML file, adding it above the first section when missing. */
function setTomlKey(text: string, key: string, value: string): string {
  const line = `${key} = ${value}`;
  const existing = new RegExp(`^${key}\\s*=.*$`, 'm');
  if (existing.test(text)) return text.replace(existing, line);
  const firstSection = text.search(/^\[/m);
  if (firstSection >= 0) return `${text.slice(0, firstSection)}${line}\n${text.slice(firstSection)}`;
  return `${text}${text.endsWith('\n') ? '' : '\n'}${line}\n`;
}

/**
 * Velocity keeps its settings in velocity.toml instead of server.properties, so the launcher's
 * access settings (online mode, player cap, MOTD, port) are written there instead.
 */
export function writeVelocityConfig(
  dir: string,
  port: number,
  motd: string,
  onlineMode: boolean,
  maxPlayers: number
) {
  const file = path.join(dir, 'velocity.toml');
  const online = onlineMode ? 'true' : 'false';
  let text = fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8')
    : [
        '# Written by Infinity Launcher',
        'prevent-client-proxy-connections = false',
        'player-info-forwarding-mode = "none"',
        '[servers]',
        '# Add the servers this proxy should link to, then set try = ["name"] below.',
        'try = []'
      ].join('\n');

  text = setTomlKey(text, 'bind', `"0.0.0.0:${port}"`);
  text = setTomlKey(text, 'motd', JSON.stringify(motd));
  text = setTomlKey(text, 'show-max-players', String(maxPlayers));
  text = setTomlKey(text, 'online-mode', online);
  text = setTomlKey(text, 'force-key-authentication', online);
  fs.writeFileSync(file, text);
}
