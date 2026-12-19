import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fetchJson, fetchText, downloadFile } from '../http';
import { paths } from './mojang';
import type { Loader } from '../store';

export interface LoaderOption {
  loader: Loader;
  label: string;
  versions: { id: string; stable?: boolean; gameVersion?: string }[];
}

const FABRIC_META = 'https://meta.fabricmc.net/v2';
const QUILT_META = 'https://meta.quiltmc.org/v3';
const FORGE_MAVEN = 'https://maven.minecraftforge.net/net/minecraftforge/forge';
const NEOFORGE_MAVEN = 'https://maven.neoforged.net/releases/net/neoforged/neoforge';

export async function fabricLoaderVersions(): Promise<{ id: string; stable: boolean }[]> {
  const list = await fetchJson<any[]>(`${FABRIC_META}/versions/loader`);
  return list.map((v) => ({ id: v.version, stable: !!v.stable }));
}

export async function quiltLoaderVersions(): Promise<{ id: string; stable: boolean }[]> {
  const list = await fetchJson<any[]>(`${QUILT_META}/versions/loader`);
  return list.map((v) => ({ id: v.version, stable: !!v.stable }));
}

/** Read a maven-metadata.xml and return the version ids that match a given game version. */
export async function forgeVersions(loader: 'forge' | 'neoforge', gameVersion: string): Promise<string[]> {
  const base = loader === 'forge' ? FORGE_MAVEN : NEOFORGE_MAVEN;
  const xml = await fetchText(`${base}/maven-metadata.xml`);
  const all = [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]);
  if (loader === 'forge') {
    return all.filter((v) => v.startsWith(`${gameVersion}-`)).map((v) => v.slice(gameVersion.length + 1));
  }
  // NeoForge versions are "<mcMinor>.<mcPatch>.<build>" e.g. 21.1.72 for 1.21.1
  const [, minor, patch] = gameVersion.split('.');
  if (gameVersion.startsWith('1.20.1')) return all;
  return all.filter((v) => v.startsWith(`${minor}.${patch}.`));
}

async function writeLoaderProfile(gameDir: string, versionId: string, json: any): Promise<string> {
  const dir = path.join(paths(gameDir).versions, versionId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${versionId}.json`), JSON.stringify(json, null, 2));
  return versionId;
}

export async function installFabric(gameDir: string, gameVersion: string, loaderVersion?: string): Promise<string> {
  const loaders = await fabricLoaderVersions();
  const loader = loaderVersion || loaders.find((l) => l.stable)?.id || loaders[0]?.id;
  if (!loader) throw new Error('No Fabric loader available');
  const profile = await fetchJson<any>(`${FABRIC_META}/versions/loader/${gameVersion}/${loader}/profile/json`);
  const id = `fabric-loader-${loader}-${gameVersion}`;
  return writeLoaderProfile(gameDir, id, profile);
}

export async function installQuilt(gameDir: string, gameVersion: string, loaderVersion?: string): Promise<string> {
  const loaders = await quiltLoaderVersions();
  const loader = loaderVersion || loaders.find((l) => l.stable)?.id || loaders[0]?.id;
  if (!loader) throw new Error('No Quilt loader available');
  const profile = await fetchJson<any>(`${QUILT_META}/versions/loader/${gameVersion}/${loader}/profile/json`);
  const id = `quilt-loader-${loader}-${gameVersion}`;
  return writeLoaderProfile(gameDir, id, profile);
}

function runJava(java: string, args: string[], cwd: string, onLine?: (line: string) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = execFile(java, args, { cwd, maxBuffer: 1024 * 1024 * 16 }, (err, stdout, stderr) => {
      if (onLine) {
        (stdout || '').split(/\r?\n/).filter(Boolean).forEach(onLine);
        (stderr || '').split(/\r?\n/).filter(Boolean).forEach(onLine);
      }
      if (err) reject(new Error(`Installer failed: ${err.message}\n${(stdout || '').slice(-1200)}`));
      else resolve();
    });
    child.stdout?.on('data', (d) => onLine?.(String(d).trim()));
    child.stderr?.on('data', (d) => onLine?.(String(d).trim()));
  });
}

/**
 * Forge / NeoForge ship an official installer jar; we download it and run it headlessly
 * against the game directory, then pick up the version folder it writes.
 */
export async function installForgeLike(
  gameDir: string,
  loader: 'forge' | 'neoforge',
  gameVersion: string,
  loaderVersion: string,
  java: string,
  onLine?: (line: string) => void
): Promise<string> {
  const before = new Set(
    fs.existsSync(paths(gameDir).versions) ? fs.readdirSync(paths(gameDir).versions) : []
  );
  fs.mkdirSync(gameDir, { recursive: true });
  let url: string;
  let name: string;
  if (loader === 'forge') {
    const full = `${gameVersion}-${loaderVersion}`;
    url = `${FORGE_MAVEN}/${full}/forge-${full}-installer.jar`;
    name = `forge-${full}-installer.jar`;
  } else {
    url = `${NEOFORGE_MAVEN}/${loaderVersion}/neoforge-${loaderVersion}-installer.jar`;
    name = `neoforge-${loaderVersion}-installer.jar`;
  }
  const installer = path.join(gameDir, 'installers', name);
  await downloadFile({ url, dest: installer });
  try {
    await runJava(java, ['-jar', installer, '--installClient', gameDir], gameDir, onLine);
  } catch (err) {
    throw new Error(
      `The ${loader} installer did not finish. Log tail:\n${String((err as Error).message).slice(0, 800)}`
    );
  }
  const after = fs.existsSync(paths(gameDir).versions) ? fs.readdirSync(paths(gameDir).versions) : [];
  const fresh = after.filter((v) => !before.has(v));
  const match = fresh.find((v) => v.toLowerCase().includes(loader)) || fresh[0];
  if (!match) {
    throw new Error(`Installer ran but no new version folder appeared in ${paths(gameDir).versions}.`);
  }
  return match;
}

export async function installLoader(
  gameDir: string,
  instanceDir: string,
  loader: Loader,
  gameVersion: string,
  loaderVersion: string | undefined,
  java: string,
  onLine?: (line: string) => void
): Promise<string | null> {
  fs.mkdirSync(instanceDir, { recursive: true });
  switch (loader) {
    case 'vanilla':
      return null;
    case 'fabric':
      return installFabric(gameDir, gameVersion, loaderVersion);
    case 'quilt':
      return installQuilt(gameDir, gameVersion, loaderVersion);
    case 'forge': {
      const versions = await forgeVersions('forge', gameVersion);
      const picked = loaderVersion || versions[versions.length - 1];
      if (!picked) throw new Error(`No Forge build found for ${gameVersion}`);
      return installForgeLike(gameDir, 'forge', gameVersion, picked, java, onLine);
    }
    case 'neoforge': {
      const versions = await forgeVersions('neoforge', gameVersion);
      const picked = loaderVersion || versions[versions.length - 1];
      if (!picked) throw new Error(`No NeoForge build found for ${gameVersion}`);
      return installForgeLike(gameDir, 'neoforge', gameVersion, picked, java, onLine);
    }
    default:
      throw new Error(`Unsupported loader ${loader}`);
  }
}
