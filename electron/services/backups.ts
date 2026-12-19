import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';

export interface BackupInfo {
  id: string;
  name: string;
  instanceId: string;
  instanceName: string;
  path: string;
  sizeBytes: number;
  createdAt: number;
}

export interface BackupsOptions {
  gameDir?: string;
  backupDir?: string;
}

function gameDir(opts?: BackupsOptions): string {
  if (opts?.gameDir) return opts.gameDir;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const store = require('../store');
  return store.getState().settings.gameDir;
}

function backupDir(opts?: BackupsOptions): string {
  if (opts?.backupDir) return opts.backupDir;
  return path.join(gameDir(opts), 'backups');
}

function instanceDir(instanceId: string, opts?: BackupsOptions): string {
  return path.join(gameDir(opts), 'instances', instanceId);
}

export function listBackups(opts?: BackupsOptions): BackupInfo[] {
  const dir = backupDir(opts);
  if (!fs.existsSync(dir)) return [];
  const out: BackupInfo[] = [];
  for (const entry of fs.readdirSync(dir)) {
    if (!entry.endsWith('.zip')) continue;
    const full = path.join(dir, entry);
    const stat = fs.statSync(full);
    // name format: <instanceId>__<timestamp>.zip
    const base = entry.replace(/\.zip$/, '');
    const idx = base.lastIndexOf('__');
    const instanceId = idx > 0 ? base.slice(0, idx) : base;
    out.push({
      id: entry,
      name: entry,
      instanceId,
      instanceName: instanceId,
      path: full,
      sizeBytes: stat.size,
      createdAt: stat.mtimeMs
    });
  }
  out.sort((a, b) => b.createdAt - a.createdAt);
  return out;
}

export function createBackup(instanceId: string, instanceName: string, opts?: BackupsOptions): BackupInfo {
  const src = instanceDir(instanceId, opts);
  if (!fs.existsSync(src)) throw new Error(`Instance folder not found: ${src}`);
  const dir = backupDir(opts);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `${instanceId}__${stamp}.zip`;
  const dest = path.join(dir, fileName);
  const zip = new AdmZip();
  zip.addLocalFolder(src, instanceId);
  zip.writeZip(dest);
  const stat = fs.statSync(dest);
  return {
    id: fileName,
    name: fileName,
    instanceId,
    instanceName,
    path: dest,
    sizeBytes: stat.size,
    createdAt: stat.mtimeMs
  };
}

export function deleteBackup(id: string, opts?: BackupsOptions): boolean {
  const full = path.join(backupDir(opts), id);
  if (!fs.existsSync(full)) return false;
  fs.unlinkSync(full);
  return true;
}