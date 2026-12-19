// Launch history for the Home session summary.
//
// A launch writes its start time here, and the time the game exits, into
// <dataDir>/launches.json. The summary reports only what this PC recorded, so
// "play time today" is a measured value and not an estimate.

import fs from 'node:fs';
import path from 'node:path';

export interface LaunchRecord {
  instanceId: string;
  name: string;
  started: number;
  ended: number | null;
}

export interface SessionDay {
  /** Local date, YYYY-MM-DD. */
  date: string;
  /** Short weekday label, e.g. "Mon". */
  label: string;
  seconds: number;
  launches: number;
}

export interface SessionSummary {
  todaySeconds: number;
  todayLaunches: number;
  weekSeconds: number;
  weekLaunches: number;
  totalLaunches: number;
  running: { name: string; started: number; seconds: number } | null;
  lastLaunch: { name: string; started: number; seconds: number } | null;
  /** Last 7 local days, oldest first. */
  days: SessionDay[];
}

const KEEP = 400;
const DAY = 86_400_000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface LogFile {
  current: LaunchRecord | null;
  records: LaunchRecord[];
}

function logPath(dataDir: string): string {
  return path.join(dataDir, 'launches.json');
}

function isRecord(value: any): value is LaunchRecord {
  return !!value && typeof value.started === 'number' && typeof value.instanceId === 'string';
}

function readLog(dataDir: string): LogFile {
  try {
    const parsed = JSON.parse(fs.readFileSync(logPath(dataDir), 'utf8'));
    return {
      current: isRecord(parsed?.current) ? parsed.current : null,
      records: Array.isArray(parsed?.records) ? parsed.records.filter(isRecord).slice(0, KEEP) : []
    };
  } catch {
    // First run, or the file was removed. An empty log is a normal state.
    return { current: null, records: [] };
  }
}

function writeLog(dataDir: string, log: LogFile): void {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(logPath(dataDir), JSON.stringify({ current: log.current, records: log.records.slice(0, KEEP) }, null, 2));
  } catch {
    // A full or read-only disk must never break a launch.
  }
}

function secondsOf(record: LaunchRecord, now: number): number {
  const end = record.ended ?? now;
  return Math.max(0, Math.round((end - record.started) / 1000));
}

function localDate(ts: number): string {
  const date = new Date(ts);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Start a launch. A launch that never closed is closed at this moment. */
export function start(dataDir: string, instanceId: string, name: string, now = Date.now()): void {
  const log = readLog(dataDir);
  if (log.current) {
    log.records.unshift({ ...log.current, ended: now });
    log.current = null;
  }
  log.current = { instanceId, name: name || 'Instance', started: now, ended: null };
  writeLog(dataDir, log);
}

/** Close the open launch (the game exited, or the launch failed). */
export function end(dataDir: string, now = Date.now()): void {
  const log = readLog(dataDir);
  if (!log.current) return;
  log.records.unshift({ ...log.current, ended: now });
  log.current = null;
  writeLog(dataDir, log);
}

export function summary(dataDir: string, now = Date.now()): SessionSummary {
  const log = readLog(dataDir);
  const all = [...(log.current ? [log.current] : []), ...log.records];
  const days: SessionDay[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const start = new Date(now - i * DAY);
    start.setHours(0, 0, 0, 0);
    const key = localDate(start.getTime());
    const rows = all.filter((record) => localDate(record.started) === key);
    days.push({
      date: key,
      label: WEEKDAYS[start.getDay()],
      seconds: rows.reduce((sum, record) => sum + secondsOf(record, now), 0),
      launches: rows.length
    });
  }
  const today = days[days.length - 1];
  const weekSeconds = days.reduce((sum, day) => sum + day.seconds, 0);
  const weekLaunches = days.reduce((sum, day) => sum + day.launches, 0);
  const last = log.records[0] || null;
  const running = log.current
    ? { name: log.current.name, started: log.current.started, seconds: secondsOf(log.current, now) }
    : null;
  return {
    todaySeconds: today.seconds,
    todayLaunches: today.launches,
    weekSeconds,
    weekLaunches,
    totalLaunches: log.records.length + (log.current ? 1 : 0),
    running,
    lastLaunch: last ? { name: last.name, started: last.started, seconds: secondsOf(last, now) } : null,
    days
  };
}
