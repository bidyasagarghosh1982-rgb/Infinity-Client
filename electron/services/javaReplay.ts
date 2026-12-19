// Java Replay — reads and plays back Infinity Replay traces produced by the Fabric client mod.
//
// Format (client-mod/src/main/java/com/infinity/client/ReplayRecorder.java):
//   <gameDir>/infinity-replays/replay-<stamp>.jsonl
//
//   header : {"type":"header","version":1,"started":<unixMs>}
//   frame  : {"t":<tick>,"x":<r1>,"y":<r1>,"z":<r1>,"yaw":<r1>,"pitch":<r1>,"sprint":<bool>,"ground":<bool>,"dim":"<name>"}
//   end    : {"type":"end","ticks":<n>}
//
// Positions/rotations are rounded to one decimal by the recorder.
// This module parses those frames into normalized playback data and exposes metadata + frames
// to the renderer. It does not record anything itself; recording is done by the game mod.

import fs from 'node:fs';
import path from 'node:path';

export interface ReplayFrame {
  /** Tick index from the trace, ≥ 0. */
  tick: number;
  /** Seconds since the session started, derived from tick rate. */
  time: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
  ground: boolean;
  dim: string;
}

export interface ReplayMeta {
  /** File stem, e.g. replay-20260101-120000. */
  id: string;
  /** Absolute path to the .jsonl file. */
  path: string;
  /** Session start, unix ms, from the header. */
  started: number;
  /** Derived duration in seconds. 0 when no frames. */
  durationSeconds: number;
  /** Tick count from the end line, else number of parsed frames. */
  ticks: number;
  /** Parsed frame count. */
  frames: number;
  /** File size in bytes. */
  sizeBytes: number;
  /** Last-modified time, unix ms. */
  modified: number;
  /** Dimension name from the last frame, or '—'. */
  dim: string;
  /** Read error, if any. */
  error: string | null;
}

const REPLAYS_DIR = 'infinity-replays';
const TICK_RATE = 20;

function replaysDir(gameDir: string): string {
  return path.join(gameDir, REPLAYS_DIR);
}

function parseFrame(line: string): ReplayFrame | null {
  let obj: any;
  try {
    obj = JSON.parse(line);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== 'object') return null;
  if (typeof obj.t !== 'number' && typeof obj.t !== 'bigint') return null;
  const x = Number(obj.x);
  const y = Number(obj.y);
  const z = Number(obj.z);
  const yaw = Number(obj.yaw);
  const pitch = Number(obj.pitch);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) return null;
  return {
    tick: Math.max(0, Math.floor(Number(obj.t))),
    time: Math.max(0, Math.floor(Number(obj.t)) / TICK_RATE),
    x,
    y,
    z,
    yaw,
    pitch,
    sprint: !!obj.sprint,
    ground: !!obj.ground,
    dim: typeof obj.dim === 'string' && obj.dim.length ? obj.dim : '—'
  };
}

/** Parse a Java replay file into frames + metadata. Returns null on unrecoverable read errors. */
export function readJavaReplay(file: string): { meta: ReplayMeta; frames: ReplayFrame[] } | null {
  try {
    const stat = fs.statSync(file);
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    let started = 0;
    let ticks = 0;
    const frames: ReplayFrame[] = [];
    let dim = '—';

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      let obj: any;
      try {
        obj = JSON.parse(line);
      } catch {
        continue;
      }
      if (!obj || typeof obj !== 'object') continue;
      if (obj.type === 'header') {
        started = Number(obj.started) || 0;
      } else if (obj.type === 'end') {
        ticks = Number(obj.ticks) || 0;
      } else if (typeof obj.t === 'number' || typeof obj.t === 'bigint') {
        const frame = parseFrame(line);
        if (frame) {
          frames.push(frame);
          dim = frame.dim;
        }
      }
    }

    if (!started) started = 0;
    if (frames.length === 0) {
      ticks = 0;
    } else if (ticks === 0) {
      ticks = frames.length;
    }

    const durationSeconds = frames.length > 0 ? Math.max(0, (ticks / TICK_RATE)) : 0;

    return {
      meta: {
        id: path.basename(file, '.jsonl'),
        path: file,
        started,
        durationSeconds,
        ticks,
        frames: frames.length,
        sizeBytes: stat.size,
        modified: stat.mtimeMs,
        dim,
        error: null
      },
      frames
    };
  } catch (err) {
    return null;
  }
}

/** Enumerate Java replay files in <gameDir>/infinity-replays and return metadata, newest first. */
export function listJavaReplays(gameDir: string): ReplayMeta[] {
  const dir = replaysDir(gameDir);
  const out: ReplayMeta[] = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const files = entries
      .filter((e) => e.isFile() && e.name.endsWith('.jsonl'))
      .map((e) => path.join(dir, e.name))
      .sort()
      .reverse()
      .slice(0, 200);

    for (const file of files) {
      const parsed = readJavaReplay(file);
      if (parsed) out.push(parsed.meta);
      else {
        try {
          const stat = fs.statSync(file);
          out.push({
            id: path.basename(file, '.jsonl'),
            path: file,
            started: 0,
            durationSeconds: 0,
            ticks: 0,
            frames: 0,
            sizeBytes: stat.size,
            modified: stat.mtimeMs,
            dim: '—',
            error: 'Could not parse replay file'
          });
        } catch {
          // skip files that cannot even be statted
        }
      }
    }
  } catch {
    /* no replays folder yet */
  }
  return out;
}

/** Seconds to ticks (rounded). */
export function secondsToTick(seconds: number): number {
  if (!Number.isFinite(seconds)) seconds = 0;
  return Math.max(0, Math.round(seconds * TICK_RATE));
}

/** Tick to seconds. */
export function tickToSeconds(tick: number): number {
  return Math.max(0, Math.floor(tick) / TICK_RATE);
}

/** Return a playlist-safe view of a replay for the renderer (no frame payload). */
export function replaySummary(meta: ReplayMeta): ReplaySummary {
  return {
    id: meta.id,
    path: meta.path,
    started: meta.started,
    durationSeconds: meta.durationSeconds,
    ticks: meta.ticks,
    frames: meta.frames,
    sizeBytes: meta.sizeBytes,
    modified: meta.modified,
    dim: meta.dim,
    error: meta.error
  };
}

export interface ReplaySummary {
  id: string;
  path: string;
  started: number;
  durationSeconds: number;
  ticks: number;
  frames: number;
  sizeBytes: number;
  modified: number;
  dim: string;
  error: string | null;
}

/** Human-readable duration. */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${h}h ${pad(m)}m`;
  if (m > 0) return `${m}m ${pad(s)}s`;
  return `${s}s`;
}

/** Delete a replay file. Returns true on success. */
export function deleteJavaReplay(file: string): boolean {
  try {
    fs.unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}

/** Rename a replay file. Returns the new path, or null on failure. */
export function renameJavaReplay(file: string, name: string): string | null {
  const dir = path.dirname(file);
  const ext = '.jsonl';
  let target = name.trim();
  if (!target.toLowerCase().endsWith(ext)) target = target + ext;
  if (!target.toLowerCase().endsWith('.jsonl')) target = target + '.jsonl';
  const resolved = path.join(dir, target);
  if (resolved === file) return file;
  try {
    fs.renameSync(file, resolved);
    return resolved;
  } catch {
    return null;
  }
}

/** Absolute path to the Java replays folder (created lazily). */
export function javaReplaysFolder(gameDir: string): string {
  const target = replaysDir(gameDir);
  fs.mkdirSync(target, { recursive: true });
  return target;
}
