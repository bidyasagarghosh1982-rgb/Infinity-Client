import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import { dataDir } from '../store';

/**
 * Real performance numbers, measured on this PC.
 *
 * CPU is the system-wide busy share between two samples (os.cpus deltas). Memory comes from the
 * OS. Launcher figures come from Chromium's own process metrics. Nothing here estimates FPS, and
 * nothing here promises a speed-up: a number is shown only after it was measured.
 */

interface CpuTick {
  idle: number;
  total: number;
}

let lastTicks: CpuTick[] = readTicks();
let lastAt = Date.now();

function readTicks(): CpuTick[] {
  return os.cpus().map((cpu) => ({
    idle: cpu.times.idle,
    total: Object.values(cpu.times).reduce((sum, value) => sum + value, 0)
  }));
}

export interface PerfSample {
  at: string;
  cpuPercent: number;
  cores: number;
  ramTotalMb: number;
  ramFreeMb: number;
  ramUsedMb: number;
  ramUsedPct: number;
  launcherCpuPercent: number;
  launcherMemMb: number;
  launcherProcesses: number;
  uptimeSec: number;
}

function round(value: number, places = 1): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

export function sample(): PerfSample {
  const now = Date.now();
  const ticks = readTicks();
  let idle = 0;
  let total = 0;
  for (let i = 0; i < ticks.length && i < lastTicks.length; i += 1) {
    idle += ticks[i].idle - lastTicks[i].idle;
    total += ticks[i].total - lastTicks[i].total;
  }
  lastTicks = ticks;
  lastAt = now;
  const cpuPercent = total > 0 ? round((1 - idle / total) * 100) : 0;

  let launcherCpu = 0;
  let launcherMemoryKb = 0;
  let launcherProcesses = 0;
  try {
    for (const metric of app.getAppMetrics()) {
      launcherCpu += metric.cpu?.percentCPUUsage || 0;
      launcherMemoryKb += metric.memory?.workingSetSize || 0;
      launcherProcesses += 1;
    }
  } catch {
    // Metrics can be empty for a moment during startup; a zero is honest for that moment.
  }

  const ramTotalMb = Math.round(os.totalmem() / 1048576);
  const ramFreeMb = Math.round(os.freemem() / 1048576);
  const ramUsedMb = Math.max(0, ramTotalMb - ramFreeMb);

  return {
    at: new Date(now).toISOString(),
    cpuPercent,
    cores: os.cpus().length,
    ramTotalMb,
    ramFreeMb,
    ramUsedMb,
    ramUsedPct: ramTotalMb ? round((ramUsedMb / ramTotalMb) * 100) : 0,
    launcherCpuPercent: round(launcherCpu),
    launcherMemMb: Math.round(launcherMemoryKb / 1024),
    launcherProcesses,
    uptimeSec: Math.round(process.uptime())
  };
}

// ---------------- launcher boot timings (from startup.log) ----------------

export interface BootRun {
  at: string;
  appReadyMs: number | null;
  windowShownMs: number | null;
  rendererReadyMs: number | null;
  uiReadyMs: number | null;
  lowMemory: boolean;
}

const LINE = /^\[(.+?)\]\s+(.*)$/;

/** Parses the timing lines main.ts already writes at every start. */
export function bootRuns(limit = 5): BootRun[] {
  let text = '';
  try {
    text = fs.readFileSync(path.join(app.getPath('userData'), 'startup.log'), 'utf8');
  } catch {
    return [];
  }
  const runs: BootRun[] = [];
  let current: BootRun | null = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const match = LINE.exec(rawLine.trim());
    if (!match) continue;
    const [, stamp, line] = match;
    if (line.startsWith('app ready')) {
      current = {
        at: stamp,
        appReadyMs: Number(/(\d+)ms/.exec(line)?.[1] ?? 0) || null,
        windowShownMs: null,
        rendererReadyMs: null,
        uiReadyMs: null,
        lowMemory: false
      };
      runs.push(current);
      continue;
    }
    if (!current) continue;
    if (line.startsWith('low-memory mode on')) current.lowMemory = true;
    const ms = Number(/(\d+)ms/.exec(line)?.[1] ?? 0) || null;
    if (line.startsWith('window shown')) current.windowShownMs = ms;
    else if (line.startsWith('renderer ready')) current.rendererReadyMs = ms;
    else if (line.startsWith('ui ready')) current.uiReadyMs = ms;
  }
  return runs.slice(-limit).reverse();
}

// ---------------- saved measurement snapshots ----------------

export interface PerfSnapshot {
  id: string;
  at: string;
  label: string;
  cpuAvg: number;
  cpuPeak: number;
  ramUsedPctAvg: number;
  ramUsedMbAvg: number;
  launcherCpuAvg: number;
  launcherMemMbAvg: number;
  cores: number;
  ramTotalMb: number;
  seconds: number;
}

const HISTORY_FILE = 'perf-history.json';
const MAX_SNAPSHOTS = 40;

function historyPath(): string {
  return path.join(dataDir(), HISTORY_FILE);
}

export function snapshots(): PerfSnapshot[] {
  try {
    const raw = JSON.parse(fs.readFileSync(historyPath(), 'utf8'));
    return Array.isArray(raw) ? (raw as PerfSnapshot[]) : [];
  } catch {
    return [];
  }
}

function write(list: PerfSnapshot[]): PerfSnapshot[] {
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.writeFileSync(historyPath(), JSON.stringify(list.slice(0, MAX_SNAPSHOTS), null, 2));
  } catch {
    // A failed write must not lose the in-memory result the user just saw.
  }
  return list.slice(0, MAX_SNAPSHOTS);
}

function number(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : fallback;
}

export function saveSnapshot(input: Partial<PerfSnapshot> & { label?: string }): PerfSnapshot[] {
  const entry: PerfSnapshot = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    at: new Date().toISOString(),
    label: String(input.label || 'Measurement').slice(0, 60),
    cpuAvg: number(input.cpuAvg),
    cpuPeak: number(input.cpuPeak),
    ramUsedPctAvg: number(input.ramUsedPctAvg),
    ramUsedMbAvg: number(input.ramUsedMbAvg),
    launcherCpuAvg: number(input.launcherCpuAvg),
    launcherMemMbAvg: number(input.launcherMemMbAvg),
    cores: Math.round(number(input.cores, os.cpus().length)),
    ramTotalMb: Math.round(number(input.ramTotalMb, Math.round(os.totalmem() / 1048576))),
    seconds: number(input.seconds)
  };
  return write([entry, ...snapshots()]);
}

export function deleteSnapshot(id: string): PerfSnapshot[] {
  return write(snapshots().filter((entry) => entry.id !== id));
}

export interface PerfSummary {
  seconds: number;
  cpuAvg: number;
  cpuPeak: number;
  ramUsedPctAvg: number;
  ramUsedMbAvg: number;
  launcherCpuAvg: number;
  launcherMemMbAvg: number;
  cores: number;
  ramTotalMb: number;
}

/** Averages a run of samples. Used by the renderer's Measure button. */
export function summarize(samples: PerfSample[], seconds: number): PerfSummary {
  const count = samples.length || 1;
  const sum = (pick: (s: PerfSample) => number) => samples.reduce((acc, s) => acc + pick(s), 0);
  return {
    seconds: Math.round(seconds),
    cpuAvg: round(sum((s) => s.cpuPercent) / count),
    cpuPeak: round(Math.max(0, ...samples.map((s) => s.cpuPercent))),
    ramUsedPctAvg: round(sum((s) => s.ramUsedPct) / count),
    ramUsedMbAvg: Math.round(sum((s) => s.ramUsedMb) / count),
    launcherCpuAvg: round(sum((s) => s.launcherCpuPercent) / count),
    launcherMemMbAvg: Math.round(sum((s) => s.launcherMemMb) / count),
    cores: os.cpus().length,
    ramTotalMb: Math.round(os.totalmem() / 1048576)
  };
}
