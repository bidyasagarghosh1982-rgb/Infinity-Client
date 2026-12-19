import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Instance, instanceDir } from '../store';
import { downloadTo } from './modrinth';
import { sha1File, downloadFile } from '../http';
import { fetchJson } from '../http';

export interface ShareMod {
  file: string;
  sha1: string;
  size: number;
}

export interface ShareManifest {
  version: 1;
  name: string;
  mcVersion: string;
  loader: string;
  loaderVersion?: string;
  memoryMb: number;
  instanceType?: string;
  jvmArgs?: string;
  mods: ShareMod[];
  resourcepacks: string[];
  shaderpacks: string[];
  createdAt: number;
}

export interface ImportResult {
  instanceId: string;
  instanceName: string;
  installed: string[];
  missing: string[];
  resolved: number;
  failed: number;
}

function sha1(filePath: string): string {
  try { return sha1File(filePath) ?? ''; } catch { return ''; }
}

function listFiles(dir: string, ext: string): string[] {
  if (!fs.existsSync(dir)) return [];
  try { return fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(ext)); } catch { return []; }
}

export function exportInstance(instance: Instance): { manifest: ShareManifest; code: string } {
  const dir = instanceDir(instance);
  const modsDir = path.join(dir, 'mods');
  const mods: ShareMod[] = [];
  for (const f of listFiles(modsDir, '.jar')) {
    const full = path.join(modsDir, f);
    try {
      const st = fs.statSync(full);
      mods.push({ file: f, sha1: sha1(full), size: st.size });
    } catch { /* ignore */ }
  }
  const manifest: ShareManifest = {
    version: 1,
    name: instance.name,
    mcVersion: instance.mcVersion,
    loader: instance.loader,
    loaderVersion: instance.loaderVersion,
    memoryMb: instance.memoryMb,
    instanceType: instance.instanceType,
    jvmArgs: instance.jvmArgs,
    mods,
    resourcepacks: listFiles(path.join(dir, 'resourcepacks'), '.zip'),
    shaderpacks: listFiles(path.join(dir, 'shaderpacks'), '.zip'),
    createdAt: Date.now()
  };
  const code = Buffer.from(JSON.stringify(manifest)).toString('base64');
  return { manifest, code };
}

export function decodeCode(code: string): ShareManifest {
  const json = Buffer.from(code.trim(), 'base64').toString('utf8');
  const m = JSON.parse(json) as ShareManifest;
  if (m.version !== 1) throw new Error('Unsupported share code version');
  return m;
}

async function resolveModUrl(sha1: string): Promise<string | null> {
  if (!sha1) return null;
  try {
    const res: any = await fetchJson(`https://api.modrinth.com/v2/version_file/${sha1}?algorithm=sha1`);
    const files = Array.isArray(res?.files) ? res.files : [];
    const primary = files.find((f: any) => f.primary) || files[0];
    return primary?.url ?? null;
  } catch { return null; }
}

export async function importShare(manifest: ShareManifest, gameDir: string, onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
  // create instance record in caller (needs state); here we only resolve + download into a folder we return path for
  const slug = manifest.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'shared';
  const id = `shared-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const dir = path.join(gameDir, 'instances', id);
  fs.mkdirSync(path.join(dir, 'mods'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'resourcepacks'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'shaderpacks'), { recursive: true });
  const installed: string[] = [];
  const missing: string[] = [];
  let resolved = 0, failed = 0;
  const total = manifest.mods.length;
  let done = 0;
  // concurrency 3
  const queue = [...manifest.mods];
  const workers = Array.from({ length: 3 }, async () => {
    while (queue.length) {
      const mod = queue.shift()!;
      const url = await resolveModUrl(mod.sha1);
      if (url) {
        try {
          await downloadFile({ url, dest: path.join(dir, 'mods', mod.file), sha1: mod.sha1, size: mod.size });
          installed.push(mod.file);
          resolved += 1;
        } catch {
          missing.push(mod.file);
          failed += 1;
        }
      } else {
        missing.push(mod.file);
        failed += 1;
      }
      done += 1;
      onProgress?.(done, total);
    }
  });
  await Promise.all(workers);
  return { instanceId: id, instanceName: manifest.name, installed, missing, resolved, failed };
}

export function saveShareFile(code: string, dest: string): void {
  fs.writeFileSync(dest, code, 'utf8');
}
