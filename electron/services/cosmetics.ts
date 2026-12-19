import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { instanceDir, type Instance } from '../store';

/**
 * Custom elytras are a texture-only cosmetic. On Java the worn elytra is drawn from
 * `textures/entity/elytra.png`, which a resource pack can replace — so "Apply" writes a real
 * pack into the selected instance instead of only changing a launcher preview.
 *
 * Bedrock has no equivalent file path the launcher can write safely (custom elytras there come
 * from marketplace packs or skin packs), which is why the UI disables Apply for Bedrock instances.
 */

export const ELYTRA_PACK_PREFIX = 'Infinity Elytra';

/** pack_format 15 loads from 1.20 onward with an "made for older version" note at worst. */
const PACK_META = {
  pack: {
    pack_format: 15,
    description: 'Custom elytra wings installed by Infinity Launcher'
  }
};

function pngBuffer(dataUrl: string): Buffer {
  const match = /^data:image\/png;base64,(.+)$/i.exec(String(dataUrl || ''));
  if (!match) throw new Error('Elytra designs must be PNG images');
  const buffer = Buffer.from(match[1], 'base64');
  if (buffer.length < 8 || buffer[1] !== 0x50 || buffer[2] !== 0x4e || buffer[3] !== 0x47) {
    throw new Error('That file is not a PNG');
  }
  if (buffer.length > 4_000_000) throw new Error('That elytra texture is larger than 4 MB');
  return buffer;
}

function packFileName(design: string): string {
  const safe = String(design || 'design')
    .replace(/[^A-Za-z0-9 _-]/g, '')
    .trim()
    .slice(0, 40);
  return `${ELYTRA_PACK_PREFIX} - ${safe || 'design'}.zip`;
}

export interface ElytraInstall {
  path: string;
  packName: string;
  instanceName: string;
}

/** Writes (or refreshes) the elytra resource pack inside one Java instance. */
export function installElytraPack(instance: Instance, designName: string, dataUrl: string): ElytraInstall {
  if (instance.instanceType === 'bedrock') {
    throw new Error('Bedrock instances cannot load a custom elytra texture from a resource pack');
  }
  const texture = pngBuffer(dataUrl);
  const dir = path.join(instanceDir(instance), 'resourcepacks');
  fs.mkdirSync(dir, { recursive: true });

  const zip = new AdmZip();
  zip.addFile('pack.mcmeta', Buffer.from(JSON.stringify(PACK_META, null, 2), 'utf8'));
  zip.addFile('pack.png', texture);
  // Pre-1.21.2 worn elytra, plus the modern equipment path for versions that read it.
  zip.addFile('assets/minecraft/textures/entity/elytra.png', texture);
  zip.addFile('assets/minecraft/textures/entity/elytra_broken.png', texture);

  const file = path.join(dir, packFileName(designName));
  zip.writeZip(file);
  return { path: file, packName: path.basename(file, '.zip'), instanceName: instance.name };
}

/** Removes every elytra pack this launcher installed in an instance. */
export function removeElytraPacks(instance: Instance): number {
  const dir = path.join(instanceDir(instance), 'resourcepacks');
  if (!fs.existsSync(dir)) return 0;
  let removed = 0;
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith(ELYTRA_PACK_PREFIX) && name.endsWith('.zip')) {
      try {
        fs.rmSync(path.join(dir, name), { force: true });
        removed += 1;
      } catch {
        /* a locked file is left in place; the pack can be removed from the game */
      }
    }
  }
  return removed;
}
