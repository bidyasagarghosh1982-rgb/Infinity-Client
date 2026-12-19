// Recording history for the native Create Studio HUD.
//
// The HUD DLL (infinity-bedrock.dll) is the only thing that ever writes these files:
//   <dataDir>/infinity-stats.txt        — lifetime counters, mirror of the Java client's stats
//   <dataDir>/infinity-replays/         — one JSON-lines file per session, Replay-format
//
// This module only reads them. It does not inject into, hook, or touch the game process.
// Bedrock has no supported in-process extension point, so anything that touched the game
// process would be indistinguishable from a cheat client and is deliberately not done here.

import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from '../store';

export interface RecordingSession {
  /** Identity for this session (file stem). */
  id: string;
  /** When the session started, unix ms, from the journal header. */
  started: number;
  /** Seconds the session ran (from journal end event, else elapsed to now). */
  seconds: number;
  /** Seconds recorded in this session. */
  recordingSeconds: number;
  /** JSON-lines events recorded. */
  events: number;
  /** Label from the journal header. */
  label: string;
  /** Absolute path to the journal file. */
  journal: string;
  /** When the journal file was last written. */
  modified: number;
}

export interface RecordingStats {
  /** Lifetime playtime in seconds. */
  lifetimeSeconds: number;
  /** Lifetime recording time in seconds. */
  lifetimeRecordingSeconds: number;
  /** Lifetime sessions. */
  sessionCount: number;
  /** Per-session detail, newest first. */
  sessions: RecordingSession[];
}

const REPLAYS_DIR = 'infinity-replays';
const STATS_FILE = 'infinity-stats.txt';

function statsPath(dir: string): string {
  return path.join(dir, STATS_FILE);
}

function replaysDir(dir: string): string {
  return path.join(dir, REPLAYS_DIR);
}

function readStats(dir: string): { lifetimeSeconds: number; lifetimeRecordingSeconds: number; sessions: number } {
  const file = statsPath(dir);
  const defaults = { lifetimeSeconds: 0, lifetimeRecordingSeconds: 0, sessions: 0 };
  try {
    const text = fs.readFileSync(file, 'utf8');
    const values: Record<string, number> = {};
    for (const line of text.split(/\r?\n/)) {
      const eq = line.indexOf('=');
      if (eq < 0) continue;
      const key = line.slice(0, eq);
      const value = Number(line.slice(eq + 1).trim());
      if (Number.isFinite(value)) values[key] = value;
    }
    return {
      lifetimeSeconds: values.lifetimeSeconds ?? 0,
      lifetimeRecordingSeconds: values.lifetimeRecordingSeconds ?? 0,
      sessions: values.sessions ?? 0
    };
  } catch {
    return defaults;
  }
}

/** Parse one JSON-lines replay file into a RecordingSession. */
export function readReplayFile(file: string): RecordingSession | null {
  try {
    const text = fs.readFileSync(file, 'utf8');
    let started = 0;
    let label = 'Bedrock session';
    let events = 0;
    let recordingSeconds = 0;
    let ended = 0;
    let recordingStartedAt = 0;

    for (const line of text.split(/\r?\n/)) {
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
        label = String(obj.label || label);
      } else if (obj.type === 'event') {
        events += 1;
        const at = Number(obj.t) || 0;
        // Recording segments are marked on the journal timeline, so the recorded time is the
        // sum of every start→stop pair rather than a lifetime delta.
        if (obj.event === 'recording-start') recordingStartedAt = at;
        else if (obj.event === 'recording-stop' && recordingStartedAt > 0) {
          recordingSeconds += Math.max(0, Math.round((at - recordingStartedAt) / 1000));
          recordingStartedAt = 0;
        }
      } else if (obj.type === 'end') {
        ended = Number(obj.seconds) || 0;
        if (Number(obj.recordingSeconds) > 0) recordingSeconds = Number(obj.recordingSeconds);
      }
    }

    if (!started) return null;

    // A journal whose writer died before the end line still shows as a live session.
    const totalSeconds = ended || Math.max(0, Math.round((Date.now() - started) / 1000));

    return {
      id: path.basename(file, '.jsonl'),
      started,
      seconds: totalSeconds,
      recordingSeconds,
      events,
      label,
      journal: file,
      modified: fs.statSync(file).mtimeMs
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Journal writer for the Electron HUD fallback.
//
// The native host writes these journals itself. When the native build is missing the launcher
// still opens its own fallback HUD, so the launcher writes the same Replay-format journal and
// lifetime counters. Nothing here claims the native engine recorded anything: it is the
// launcher's own session record, read back by recordingStats().
// ---------------------------------------------------------------------------

export interface ActiveSession {
  id: string;
  label: string;
  journal: string;
  started: number;
  events: number;
  recordingStarted: number | null;
  recordedSeconds: number;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function journalStamp(): string {
  const now = new Date();
  return (
    `bedrock-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${String(now.getMilliseconds()).padStart(3, '0')}`
  );
}

function appendLine(file: string, value: unknown): void {
  fs.appendFileSync(file, `${JSON.stringify(value)}\n`, 'utf8');
}

function bumpStats(delta: { lifetimeSeconds?: number; lifetimeRecordingSeconds?: number; sessions?: number }): void {
  try {
    const dir = dataDir();
    fs.mkdirSync(dir, { recursive: true });
    const current = readStats(dir);
    const next = {
      lifetimeSeconds: current.lifetimeSeconds + (delta.lifetimeSeconds ?? 0),
      lifetimeRecordingSeconds: current.lifetimeRecordingSeconds + (delta.lifetimeRecordingSeconds ?? 0),
      sessions: current.sessions + (delta.sessions ?? 0)
    };
    fs.writeFileSync(
      statsPath(dir),
      `lifetimeSeconds=${next.lifetimeSeconds}\nlifetimeRecordingSeconds=${next.lifetimeRecordingSeconds}\nsessions=${next.sessions}\n`,
      'utf8'
    );
  } catch {
    /* a locked userData folder must never break the HUD */
  }
}

function appendEvent(session: ActiveSession, event: string, at = Date.now()): void {
  appendLine(session.journal, { type: 'event', t: Math.max(0, at - session.started), event });
  session.events += 1;
}

/** Opens a journal for a HUD session and counts it in the lifetime totals. */
export function beginSession(label: string, started = Date.now()): ActiveSession | null {
  try {
    const dir = dataDir();
    const folder = replaysDir(dir);
    fs.mkdirSync(folder, { recursive: true });
    const journal = path.join(folder, `${journalStamp()}.jsonl`);
    fs.writeFileSync(journal, '', 'utf8');
    const session: ActiveSession = {
      id: path.basename(journal, '.jsonl'),
      label: label || 'Bedrock session',
      journal,
      started,
      events: 0,
      recordingStarted: null,
      recordedSeconds: 0
    };
    appendLine(journal, {
      type: 'header',
      version: 1,
      client: 'infinity-launcher',
      started,
      label: session.label
    });
    appendEvent(session, 'session-start', started);
    bumpStats({ sessions: 1 });
    return session;
  } catch {
    return null;
  }
}

/** Marks the start of a recording segment on the journal timeline. */
export function sessionRecordingStarted(session: ActiveSession, at = Date.now()): void {
  if (session.recordingStarted) return;
  session.recordingStarted = at;
  appendEvent(session, 'recording-start', at);
}

/** Closes a recording segment, folds it into the lifetime total, and returns its seconds. */
export function sessionRecordingStopped(session: ActiveSession, at = Date.now()): number {
  if (!session.recordingStarted) return 0;
  const seconds = Math.max(0, Math.round((at - session.recordingStarted) / 1000));
  session.recordingStarted = null;
  appendEvent(session, 'recording-stop', at);
  session.recordedSeconds += seconds;
  if (seconds > 0) bumpStats({ lifetimeRecordingSeconds: seconds });
  return seconds;
}

/** Ends the journal, folds playtime into the lifetime total, and closes the file. */
export function endSession(session: ActiveSession, at = Date.now()): void {
  try {
    if (session.recordingStarted) sessionRecordingStopped(session, at);
    appendEvent(session, 'session-end', at);
    const seconds = Math.max(0, Math.round((at - session.started) / 1000));
    appendLine(session.journal, {
      type: 'end',
      seconds,
      events: session.events,
      recordingSeconds: session.recordedSeconds
    });
    bumpStats({ lifetimeSeconds: seconds });
  } catch {
    /* best-effort: the session still counts in memory */
  }
}

/** Enumerate the replay files and materialize a RecordingStats snapshot. */
export function recordingStats(): RecordingStats {
  const dir = dataDir();
  const stats = readStats(dir);
  const replays = replaysDir(dir);
  const sessions: RecordingSession[] = [];

  try {
    const entries = fs.readdirSync(replays, { withFileTypes: true });
    const files = entries
      .filter((e) => e.isFile() && e.name.endsWith('.jsonl'))
      .map((e) => path.join(replays, e.name))
      .sort()
      .reverse();

    for (const file of files.slice(0, 200)) {
      const session = readReplayFile(file);
      if (session) sessions.push(session);
    }
  } catch {
    /* no replays folder yet */
  }

  return {
    lifetimeSeconds: stats.lifetimeSeconds,
    lifetimeRecordingSeconds: stats.lifetimeRecordingSeconds,
    sessionCount: stats.sessions,
    sessions
  };
}

/** Ensure the replays folder exists so the user can open it. Returns the absolute path. */
export function ensureReplaysFolder(): string {
  const dir = dataDir();
  const target = replaysDir(dir);
  fs.mkdirSync(target, { recursive: true });
  return target;
}

/** Absolute path to the folder that holds recordings (replays). The folder is created lazily; the path is reported before it exists. */
export function replaysFolder(): string | null {
  try {
    return replaysDir(dataDir());
  } catch {
    return null;
  }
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
