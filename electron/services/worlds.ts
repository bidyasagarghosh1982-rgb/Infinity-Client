import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export interface WorldStats {
  players: number;
  playTicks: number;
  deaths: number;
  blocksMined: number;
  distanceCm: number;
}

export interface WorldSummary {
  name: string;
  dir: string;
  levelName: string;
  seed: string;
  gameType: string;
  difficulty: string;
  hardcore: boolean;
  cheats: boolean;
  lastPlayed: number;
  sizeBytes: number;
  iconDataUrl: string | null;
  version: string;
  day: number;
  spawn: { x: number; y: number; z: number } | null;
  stats: WorldStats;
}

const GAME_TYPES: Record<number, string> = { 0: 'Survival', 1: 'Creative', 2: 'Adventure', 3: 'Spectator' };
const DIFFS: Record<number, string> = { 0: 'Peaceful', 1: 'Easy', 2: 'Normal', 3: 'Hard' };

function dirBytes(target: string, depth = 0): number {
  let total = 0;
  try {
    const entries = fs.readdirSync(target, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(target, e.name);
      try {
        if (e.isDirectory()) {
          if (depth < 6) total += dirBytes(full, depth + 1);
        } else {
          total += fs.statSync(full).size;
        }
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  return total;
}

// Minimal NBT (gzip-wrapped) reader. Returns the root compound as a plain object.
function readNbtCompound(buf: Buffer, offset: number): { obj: Record<string, any>; next: number } {
  // buf[offset] should be TAG_Compound (10); skip name
  let i = offset;
  if (buf[i] !== 10) throw new Error('not compound');
  i += 1;
  // root name
  const nameLen = buf.readUInt16BE(i); i += 2;
  i += nameLen;
  const { obj, next } = readCompoundFields(buf, i);
  return { obj, next };
}

function readString(buf: Buffer, i: number): { value: string; next: number } {
  const len = buf.readUInt16BE(i); i += 2;
  const value = buf.toString('utf8', i, i + len); i += len;
  return { value, next: i };
}

function readCompoundFields(buf: Buffer, i: number): { obj: Record<string, any>; next: number } {
  const obj: Record<string, any> = {};
  while (i < buf.length) {
    const type = buf[i]; i += 1;
    if (type === 0) return { obj, next: i }; // TAG_End
    const { value: name, next: n1 } = readString(buf, i); i = n1;
    const r = readTag(buf, i, type);
    obj[name] = r.value;
    i = r.next;
  }
  return { obj, next: i };
}

function readTag(buf: Buffer, i: number, type: number): { value: any; next: number } {
  switch (type) {
    case 1: { const v = buf.readInt8(i); return { value: v, next: i + 1 }; }
    case 2: { const v = buf.readInt16BE(i); return { value: v, next: i + 2 }; }
    case 3: { const v = buf.readInt32BE(i); return { value: v, next: i + 4 }; }
    case 4: { const v = buf.readBigInt64BE(i); return { value: Number(v), next: i + 8 }; }
    case 5: { const v = buf.readFloatBE(i); return { value: v, next: i + 4 }; }
    case 6: { const v = buf.readDoubleBE(i); return { value: v, next: i + 8 }; }
    case 7: { const len = buf.readInt32BE(i); i += 4; return { value: null, next: i + len }; }
    case 8: { const r = readString(buf, i); return { value: r.value, next: r.next }; }
    case 9: {
      const elemType = buf[i]; i += 1;
      const len = buf.readInt32BE(i); i += 4;
      const arr: any[] = [];
      for (let k = 0; k < len; k++) {
        const r = readTag(buf, i, elemType);
        arr.push(r.value);
        i = r.next;
      }
      return { value: arr, next: i };
    }
    case 10: {
      const r = readCompoundFields(buf, i);
      return { value: r.obj, next: r.next };
    }
    case 11: {
      const len = buf.readInt32BE(i); i += 4; return { value: null, next: i + len * 4 };
    }
    case 12: {
      const len = buf.readInt32BE(i); i += 4; return { value: null, next: i + len * 8 };
    }
    default: throw new Error('unknown tag ' + type);
  }
}

function parseLevelDat(file: string): any {
  const raw = fs.readFileSync(file);
  let buf = raw;
  try { buf = zlib.gunzipSync(raw); } catch { /* maybe uncompressed */ }
  const { obj } = readNbtCompound(buf, 0);
  return obj?.Data ?? obj;
}

function readStats(worldDir: string): WorldStats {
  const stats: WorldStats = { players: 0, playTicks: 0, deaths: 0, blocksMined: 0, distanceCm: 0 };
  const dir = path.join(worldDir, 'stats');
  if (!fs.existsSync(dir)) return stats;
  let files: string[] = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return stats; }
  stats.players = files.length;
  for (const f of files) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const custom = j?.stats?.['minecraft:custom'] ?? {};
      stats.playTicks += Number(custom['minecraft:play_time'] ?? custom['minecraft:play_one_minute'] ?? 0);
      stats.deaths += Number(custom['minecraft:deaths'] ?? 0);
      const mined = j?.stats?.['minecraft:mined'] ?? {};
      for (const k of Object.keys(mined)) stats.blocksMined += Number(mined[k]);
      stats.distanceCm += Number(custom['minecraft:walk_one_cm'] ?? 0) + Number(custom['minecraft:sprint_one_cm'] ?? 0) + Number(custom['minecraft:fly_one_cm'] ?? 0) + Number(custom['minecraft:swim_one_cm'] ?? 0) + Number(custom['minecraft:boat_one_cm'] ?? 0);
    } catch { /* ignore */ }
  }
  return stats;
}

export function listWorlds(instanceDir: string): WorldSummary[] {
  const saves = path.join(instanceDir, 'saves');
  if (!fs.existsSync(saves)) return [];
  const out: WorldSummary[] = [];
  for (const entry of fs.readdirSync(saves, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(saves, entry.name);
    const levelFile = path.join(dir, 'level.dat');
    if (!fs.existsSync(levelFile)) continue;
    let data: any = {};
    try { data = parseLevelDat(levelFile); } catch { data = {}; }
    let iconDataUrl: string | null = null;
    const iconFile = path.join(dir, 'icon.png');
    try {
      if (fs.existsSync(iconFile) && fs.statSync(iconFile).size < 512 * 1024) {
        const b64 = fs.readFileSync(iconFile).toString('base64');
        iconDataUrl = `data:image/png;base64,${b64}`;
      }
    } catch { /* ignore */ }
    const spawn = (data.SpawnX != null) ? { x: Number(data.SpawnX), y: Number(data.SpawnY), z: Number(data.SpawnZ) } : null;
    const version = (data.Version && data.Version.Name) ? String(data.Version.Name) : (data.version ? String(data.version) : '');
    const seed = data.RandomSeed != null ? String(data.RandomSeed) : '';
    const lastPlayed = Number(data.LastPlayed ?? 0);
    const day = Math.floor(Number(data.Time ?? 0) / 24000);
    out.push({
      name: entry.name,
      dir,
      levelName: String(data.LevelName ?? entry.name),
      seed,
      gameType: GAME_TYPES[Number(data.GameType ?? 0)] ?? 'Survival',
      difficulty: DIFFS[Number(data.Difficulty ?? 2)] ?? 'Normal',
      hardcore: Boolean(data.hardcore),
      cheats: Boolean(data.allowCommands),
      lastPlayed,
      sizeBytes: dirBytes(dir),
      iconDataUrl,
      version,
      day,
      spawn,
      stats: readStats(dir)
    });
  }
  out.sort((a, b) => b.lastPlayed - a.lastPlayed);
  return out;
}

export function openWorldFolder(dir: string): void {
  // caller uses shell.openPath
}
