import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { instanceDir, type Account, type Instance } from '../store';
import * as modrinth from './modrinth';
import * as studios from './studios';

/**
 * The Infinity Client is a real Fabric mod. The launcher only has to put three things in front of
 * the game: the mod jar (which draws the Right Shift overlay and the HUD), Fabric API (which it
 * builds on), and the player's own skin/cape plus a small config the mod reads at startup.
 */
export interface ClientModStatus {
  /** Absolute path of the copied mod jar, or null when the jar was never built. */
  modJar: string | null;
  /** Fabric API file name inside mods/, or null when it could not be installed. */
  fabricApi: string | null;
  skin: boolean;
  cape: boolean;
  config: string | null;
  /** Everything the mod needs is in place. */
  ready: boolean;
  message: string;
}

const JAR_NAME = 'infinity-client.jar';

/** The Gradle build output, wherever the launcher happens to be running from. */
export function builtJarPath(): string | null {
  const roots = [app.getAppPath(), process.cwd(), path.join(app.getAppPath(), '..')];
  for (const root of roots) {
    const libs = path.join(root, 'client-mod', 'build', 'libs');
    let files: string[] = [];
    try {
      files = fs.readdirSync(libs);
    } catch {
      continue;
    }
    const jar = files
      .filter((f) => f.toLowerCase().endsWith('.jar'))
      .filter((f) => !f.toLowerCase().includes('sources'))
      .filter((f) => f.toLowerCase().startsWith('infinity-client'))
      .sort()[0];
    if (jar) return path.join(libs, jar);
  }
  return null;
}

function writeDataUrl(file: string, dataUrl?: string): boolean {
  const match = /^data:image\/png;base64,(.+)$/i.exec(dataUrl || '');
  if (!match) {
    fs.rmSync(file, { force: true });
    return false;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(match[1], 'base64'));
  return true;
}

const DEFAULT_MODULES = {
  hud: true,
  fps: true,
  coordinates: true,
  keystrokes: true,
  session: true,
  armor: true,
  potions: true,
  server: true,
  watermark: true,
  clock: true
};

/** Keeps the module switches the player set in game (HUD Editor). */
function readModules(file: string): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  let raw = '';
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return out;
  }
  for (const line of raw.split(/\r?\n/)) {
    const match = /^modules\.(\w+)\s*=\s*(true|false)$/i.exec(line.trim());
    if (match) out[match[1]] = match[2].toLowerCase() === 'true';
  }
  return out;
}

export async function prepareClientMod(
  instance: Instance,
  account: Account,
  onLog?: (line: string) => void
): Promise<ClientModStatus> {
  const dir = instanceDir(instance);
  const mods = path.join(dir, 'mods');
  const status: ClientModStatus = {
    modJar: null,
    fabricApi: null,
    skin: false,
    cape: false,
    config: null,
    ready: false,
    message: ''
  };

  if (instance.loader !== 'fabric' && instance.loader !== 'quilt') {
    status.message = 'The Infinity Client needs a Fabric or Quilt instance.';
    return status;
  }

  fs.mkdirSync(mods, { recursive: true });

  // 1. the client jar itself
  const built = builtJarPath();
  if (built) {
    const dest = path.join(mods, JAR_NAME);
    const stale = !fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(built).size;
    if (stale) {
      fs.copyFileSync(built, dest);
      onLog?.(`Infinity Client mod installed (${path.basename(built)})`);
    }
    status.modJar = dest;
  } else {
    onLog?.('Infinity Client mod jar was not found — run `gradle build` in client-mod/.');
  }

  // 2. Fabric API, the library the overlay is built on. An existing jar is used as it is: doing a
  // Modrinth lookup on every launch made an offline launch report a missing dependency it had.
  let existingApi: string | null = null;
  try {
    existingApi = fs.readdirSync(mods).find((name) => /^fabric-api.*\.jar$/i.test(name)) || null;
  } catch {
    existingApi = null;
  }
  if (existingApi) {
    status.fabricApi = existingApi;
  } else {
    try {
      const api = await modrinth.installProject(instance, 'fabric-api', 'mod');
      status.fabricApi = path.basename(api.file);
      if (!api.alreadyInstalled) onLog?.(`Fabric API ${api.versionName} installed`);
    } catch (err) {
      onLog?.(`Fabric API could not be installed: ${(err as Error).message}`);
    }
  }

  // 3. the player's own textures — this is what makes an offline skin/cape show up in game
  const texturesDir = path.join(dir, 'infinity');
  status.skin = writeDataUrl(path.join(texturesDir, 'skin.png'), account.localSkin);
  status.cape = writeDataUrl(path.join(texturesDir, 'cape.png'), account.localCape);

  // 4. config the mod reads on startup
  const configFile = path.join(dir, 'config', 'infinity-client.properties');
  const modules = { ...DEFAULT_MODULES, ...readModules(configFile) };
  const lines = [
    '# Written by Infinity Launcher before every launch',
    `username=${account.name}`,
    `skin=${status.skin ? 'infinity/skin.png' : 'infinity/none-skin.png'}`,
    `cape=${status.cape ? 'infinity/cape.png' : 'infinity/none-cape.png'}`,
    `model.slim=${account.localSkinModel === 'slim'}`,
    ...Object.entries(modules).map(([key, on]) => `modules.${key}=${on}`),
    // Crosshair Studio and Controls Studio values, so the mod reads them from the same file.
    ...studios.configLines()
  ];
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, `${lines.join('\n')}\n`);
  status.config = configFile;

  status.ready = !!status.modJar && !!status.fabricApi;
  status.message = status.ready
    ? `Infinity Client ready${status.skin ? ' • custom skin' : ''}${status.cape ? ' • cape' : ''}`
    : 'Infinity Client is missing its mod jar or Fabric API';
  onLog?.(status.message);
  return status;
}
