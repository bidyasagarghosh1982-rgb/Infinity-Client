import fs from 'node:fs';
import path from 'node:path';

export type FileKind = 'mod' | 'modpack' | 'resourcepack' | 'bedrock-pack' | 'world' | 'skin' | 'unknown';

export function classify(file: string): { kind: FileKind; ext: string } {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.jar') return { kind: 'mod', ext };
  if (ext === '.mrpack' || ext === '.zip' && file.toLowerCase().includes('modpack')) return { kind: 'modpack', ext };
  if (ext === '.zip') return { kind: 'resourcepack', ext }; // best guess
  if (ext === '.mcpack' || ext === '.mcaddon') return { kind: 'bedrock-pack', ext };
  if (ext === '.png') return { kind: 'skin', ext };
  if (ext === '.mcworld') return { kind: 'world', ext };
  return { kind: 'unknown', ext };
}

export function describe(kind: FileKind): string {
  switch (kind) {
    case 'mod': return 'Java mod (.jar) — copy into an instance mods folder.';
    case 'modpack': return 'Modrinth modpack (.mrpack) — use Modpacks to install.';
    case 'resourcepack': return 'Resource pack (.zip) — copy into resourcepacks.';
    case 'bedrock-pack': return 'Bedrock add-on (.mcpack/.mcaddon) — inspect or place via Bedrock.';
    case 'skin': return 'Skin (.png) — import from Skins.';
    case 'world': return 'World (.mcworld) — import from Worlds.';
    default: return 'Unknown file type.';
  }
}

export function fileSize(file: string): number {
  try { return fs.statSync(file).size; } catch { return 0; }
}

export function copyInto(instanceDir: string, kind: FileKind, file: string): { ok: boolean; dest?: string; error?: string } {
  try {
    const base = path.basename(file);
    let targetDir = '';
    if (kind === 'mod') targetDir = path.join(instanceDir, 'mods');
    else if (kind === 'resourcepack') targetDir = path.join(instanceDir, 'resourcepacks');
    else return { ok: false, error: 'This file type cannot be copied into an instance.' };
    fs.mkdirSync(targetDir, { recursive: true });
    const dest = path.join(targetDir, base);
    fs.copyFileSync(file, dest);
    return { ok: true, dest };
  } catch (e: any) {
    return { ok: false, error: String(e?.message ?? e) };
  }
}
