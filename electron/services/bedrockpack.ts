import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { probeBedrock } from './bedrockprobe';

/**
 * The Infinity Bedrock Client pack.
 *
 * Bedrock only loads global packs that exist as a folder under `resource_packs/` *and* are listed
 * in `minecraftpe/global_resource_packs.json`. This module writes both: a real resource pack with
 * a generated icon, main-menu splash lines and language strings, then the activation file that
 * makes Bedrock use it on the next launch.
 *
 * Splashes and language strings are used because they are visible without shipping any Mojang
 * texture: a pack cannot override art it does not contain, and the launcher has no licence to
 * redistribute vanilla assets.
 */

const PACK_FOLDER = 'InfinityBedrockClient';
const PACK_NAME = 'Infinity Bedrock Client';

export interface PackStatus {
  found: boolean;
  dataRoot: string | null;
  packDir: string | null;
  installed: boolean;
  active: boolean;
  packId: string | null;
  version: string;
  files: { path: string; size: number }[];
  activationFile: string | null;
  note: string;
}

// ---------------------------------------------------------------- PNG writer

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

/** Minimal RGBA PNG encoder — no image library is needed for a 128×128 icon. */
export function encodePng(width: number, height: number, rgba: Buffer): Buffer {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/** Purple-to-teal gradient with a white infinity mark drawn pixel by pixel. */
export function packIcon(size = 128): Buffer {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.23;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      const t = (x + y) / (size * 2);
      rgba[i] = Math.round(96 + t * 70);
      rgba[i + 1] = Math.round(58 + t * 150);
      rgba[i + 2] = Math.round(180 + t * 40);
      rgba[i + 3] = 255;

      // Two rings forming an infinity symbol.
      const left = Math.hypot(x - (cx - radius), y - cy);
      const right = Math.hypot(x - (cx + radius), y - cy);
      const ring = Math.min(Math.abs(left - radius), Math.abs(right - radius));
      if (ring < size * 0.028) {
        rgba[i] = 255;
        rgba[i + 1] = 255;
        rgba[i + 2] = 255;
      }
    }
  }
  return encodePng(size, size, rgba);
}

// ---------------------------------------------------------------- pack on disk

function bedrockRoot(dataRoot: string | null): string | null {
  return dataRoot || null;
}

async function resolveDataRoot(force = false): Promise<string | null> {
  const probe = await probeBedrock({ force });
  return bedrockRoot(probe.selectedDataRoot);
}

export function packPaths(dataRoot: string) {
  const packs = path.join(dataRoot, 'resource_packs');
  return {
    packs,
    packDir: path.join(packs, PACK_FOLDER),
    activation: path.join(dataRoot, 'minecraftpe', 'global_resource_packs.json')
  };
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

function listFiles(dir: string, base = dir, out: { path: string; size: number }[] = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, base, out);
    else out.push({ path: path.relative(base, full).split(path.sep).join('/'), size: fs.statSync(full).size });
  }
  return out;
}

export async function packStatus(force = false, dataRootOverride?: string | null): Promise<PackStatus> {
  const dataRoot = dataRootOverride ?? (await resolveDataRoot(force));
  if (!dataRoot) {
    return {
      found: false,
      dataRoot: null,
      packDir: null,
      installed: false,
      active: false,
      packId: null,
      version: '1.0.0',
      files: [],
      activationFile: null,
      note: 'No Bedrock data folder was found, so the client pack cannot be installed yet.'
    };
  }
  const paths = packPaths(dataRoot);
  const manifest = readJson<{ header?: { uuid?: string; version?: number[] } }>(path.join(paths.packDir, 'pack_manifest.json'));
  const active = readJson<{ pack_id?: string }[]>(paths.activation) || [];
  const packId = manifest?.header?.uuid || null;
  return {
    found: true,
    dataRoot,
    packDir: paths.packDir,
    installed: !!manifest,
    active: !!packId && active.some((entry) => entry?.pack_id === packId),
    packId,
    version: (manifest?.header?.version || [1, 0, 0]).join('.'),
    files: listFiles(paths.packDir),
    activationFile: paths.activation,
    note: ''
  };
}

const SPLASHES = [
  'Infinity Bedrock Client',
  'Play Beyond Limits',
  'Also try the Infinity Launcher!',
  'Powered by Infinity',
  'Capes, packs and worlds — one place'
];

export interface PackBuildResult {
  ok: boolean;
  packDir: string | null;
  packId: string | null;
  active: boolean;
  files: string[];
  note: string;
}

/** Writes the pack and adds it to Bedrock's global pack list. Idempotent. */
export async function installPack(options: { force?: boolean; dataRoot?: string } = {}): Promise<PackBuildResult> {
  const dataRoot = options.dataRoot ?? (await resolveDataRoot(options.force === true));
  if (!dataRoot) throw new Error('No Bedrock installation found — install Bedrock Edition first');
  const paths = packPaths(dataRoot);
  fs.mkdirSync(paths.packDir, { recursive: true });

  const existing = readJson<{ header?: { uuid?: string } }>(path.join(paths.packDir, 'pack_manifest.json'));
  const packId = existing?.header?.uuid || randomUUID();
  const moduleId = readJson<{ modules?: { uuid?: string }[] }>(path.join(paths.packDir, 'pack_manifest.json'))?.modules?.[0]?.uuid ||
    randomUUID();
  const version: [number, number, number] = [1, 0, 0];

  const manifest = {
    format_version: 2,
    header: {
      name: PACK_NAME,
      description: 'Infinity Launcher — client splashes and language tweaks.',
      uuid: packId,
      version,
      min_engine_version: [1, 20, 0]
    },
    modules: [
      {
        type: 'resources',
        uuid: moduleId,
        version
      }
    ]
  };

  const written: [string, Buffer | string][] = [
    ['pack_manifest.json', `${JSON.stringify(manifest, null, 2)}\n`],
    ['pack_icon.png', packIcon(128)],
    ['splashes.json', `${JSON.stringify({ splashes: SPLASHES }, null, 2)}\n`],
    [
      'texts/en_US.lang',
      [`pack.name=${PACK_NAME}`, `pack.description=Infinity Launcher client pack`, `splash.infinity=Play Beyond Limits`].join('\n') + '\n'
    ],
    [
      'texts/languages.json',
      JSON.stringify(['en_US']).replace(/","/g, '", "') + '\n'
    ]
  ];

  for (const [relative, content] of written) {
    const target = path.join(paths.packDir, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }

  // Activate globally: keep whatever the user already had on, then add this pack once.
  fs.mkdirSync(path.dirname(paths.activation), { recursive: true });
  const current = readJson<unknown>(paths.activation);
  const list = Array.isArray(current) ? current.filter((entry) => !!entry && typeof entry === 'object') : [];
  const without = list.filter((entry: any) => entry?.pack_id !== packId);
  const next = [...without, { pack_id: packId, version }];
  fs.writeFileSync(paths.activation, `${JSON.stringify(next, null, 2)}\n`);

  return {
    ok: true,
    packDir: paths.packDir,
    packId,
    active: true,
    files: listFiles(paths.packDir).map((file) => file.path),
    note: 'Bedrock reads global packs at startup — the splash lines appear on the next launch.'
  };
}

/** Removes the pack from the global list (the folder is kept so it can be switched on again). */
export async function setPackActive(active: boolean, dataRootOverride?: string | null): Promise<PackStatus> {
  const status = await packStatus(false, dataRootOverride ?? null);
  if (!status.dataRoot || !status.packId) throw new Error('Install the client pack first');
  const paths = packPaths(status.dataRoot);
  const current = readJson<any[]>(paths.activation);
  const list = (Array.isArray(current) ? current : []).filter((entry) => entry?.pack_id !== status.packId);
  const next = active ? [...list, { pack_id: status.packId, version: status.version.split('.').map(Number) }] : list;
  fs.writeFileSync(paths.activation, `${JSON.stringify(next, null, 2)}\n`);
  return packStatus(false, dataRootOverride ?? null);
}

/** Installs the pack (when needed) and then starts Bedrock through the normal launch path. */
export async function launchWithPack(): Promise<{
  launched: boolean;
  packActive: boolean;
  packs: string[];
  via?: string;
  error?: string;
}> {
  let packs: string[] = [];
  let packActive = false;
  try {
    const built = await installPack();
    packs = built.files;
    packActive = built.active;
  } catch (err) {
    // Launch anyway: a missing data folder must not stop the game from starting.
    packActive = false;
    packs = [(err as Error).message];
  }
  const { bedrockClientLaunch } = await import('./bedrockclient');
  const result = await bedrockClientLaunch();
  return { launched: result.success, packActive, packs, via: result.via, error: result.error };
}
