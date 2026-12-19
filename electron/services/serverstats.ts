import { execFile } from 'node:child_process';
import os from 'node:os';

const CORES = Math.max(1, os.cpus().length);

/**
 * Live server numbers.
 *
 * RAM and CPU come from the operating system for the Java process; TPS/MSPT come from the
 * server itself because no OS API can see inside its tick loop. Everything here is measured —
 * when a metric is unavailable it stays null instead of being invented.
 */
export interface ProcessSample {
  ramMb: number;
  /** Percent of the whole machine (all cores = 100%), measured between two samples. */
  cpuPct: number | null;
}

interface CpuMark {
  seconds: number;
  at: number;
}

const marks = new Map<number, CpuMark>();

function exec(command: string, args: string[], timeout = 4000): Promise<string> {
  return new Promise((resolve) => {
    execFile(command, args, { windowsHide: true, timeout }, (err, stdout) => resolve(err ? '' : String(stdout)));
  });
}

/** Samples every pid in one OS call and turns CPU seconds into a percentage since last time. */
export async function sampleProcesses(pids: number[]): Promise<Map<number, ProcessSample>> {
  const result = new Map<number, ProcessSample>();
  const wanted = pids.filter((pid) => Number.isFinite(pid) && pid > 0);
  if (wanted.length === 0) return result;

  let rows: { pid: number; ramMb: number; cpuSeconds: number | null }[] = [];
  if (process.platform === 'win32') {
    const list = wanted.join(',');
    const script =
      `Get-Process -Id ${list} -ErrorAction SilentlyContinue | ` +
      `Select-Object Id,WorkingSet64,CPU | ConvertTo-Json -Compress`;
    const raw = (await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])).trim();
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        const items = Array.isArray(parsed) ? parsed : [parsed];
        rows = items
          .filter((item) => item && Number.isFinite(item.Id))
          .map((item) => ({
            pid: Number(item.Id),
            ramMb: Math.round(Number(item.WorkingSet64 || 0) / 1048576),
            cpuSeconds: Number.isFinite(item.CPU) ? Number(item.CPU) : null
          }));
      } catch {
        /* process vanished between calls */
      }
    }
  } else {
    const raw = await exec('ps', ['-o', 'pid=,rss=,time=', '-p', wanted.join(',')]);
    for (const line of raw.split('\n')) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 3) continue;
      const pid = Number(parts[0]);
      const rssKb = Number(parts[1]);
      if (!Number.isFinite(pid)) continue;
      rows.push({ pid, ramMb: Math.round(rssKb / 1024), cpuSeconds: parseClock(parts[2]) });
    }
  }

  const now = Date.now();
  for (const row of rows) {
    let cpuPct: number | null = null;
    const previous = marks.get(row.pid);
    if (previous && row.cpuSeconds !== null) {
      const elapsed = (now - previous.at) / 1000;
      // CPU seconds are summed over every core, so divide by the core count for "% of the machine".
      if (elapsed > 0.2) {
        cpuPct = Math.max(0, Math.min(100, ((row.cpuSeconds - previous.seconds) / elapsed / CORES) * 100));
      }
    }
    if (row.cpuSeconds !== null) marks.set(row.pid, { seconds: row.cpuSeconds, at: now });
    result.set(row.pid, { ramMb: row.ramMb, cpuPct: cpuPct === null ? null : Math.round(cpuPct) });
  }
  return result;
}

/** `ps` prints CPU time as [[dd-]hh:]mm:ss. */
function parseClock(value: string): number {
  const [daysPart, rest] = value.includes('-') ? value.split('-') : [null, value];
  const chunks = rest.split(':').map(Number);
  let seconds = daysPart ? Number(daysPart) * 86400 : 0;
  for (const chunk of chunks) seconds = seconds * 60 + (Number.isFinite(chunk) ? chunk : 0);
  return seconds;
}

export interface TickReading {
  tps: number;
  mspt: number;
}

/**
 * Reads the server's own tick report.
 *
 * 26.x answers `/tick query` with
 *   Target tick rate: 20 per second.
 *   Average time per tick: 3.4ms (Target: 50.0ms)
 * which carries no TPS field, so TPS is derived from the tick cost against the target tick
 * time. Older/newer builds that do print TPS are read directly, and Paper/Purpur's `/tps`
 * line ("TPS from last 1m, 5m, 15m: 20.0, 20.0, 20.0") is understood too.
 */
export function parseTickReport(line: string): TickReading | null {
  const average = line.match(/average time per tick:\s*([\d.]+)\s*ms/i);
  if (average) {
    const mspt = Number(average[1]);
    const explicit = line.match(/[\u200b\s(]+([\d.]+)\s*tps/i);
    const target = line.match(/\(target:\s*([\d.]+)\s*ms\)/i);
    const targetMspt = Number(target?.[1] || 50) || 50;
    const targetTps = 1000 / targetMspt;
    const tps = explicit ? Number(explicit[1]) : mspt > 0 ? Math.min(targetTps, 1000 / mspt) : targetTps;
    return { mspt, tps: Math.round(tps * 10) / 10 };
  }

  const paper = line.match(/tps from last 1m,?\s*5m,?\s*15m:?\s*([\d.]+)/i);
  if (paper) return { mspt: Math.round((1000 / Math.max(0.1, Number(paper[1]))) * 10) / 10, tps: Number(paper[1]) };
  return null;
}

/** "Player Steve joined the game" / "Steve left the game". */
export function parsePlayerEvent(line: string): { name: string; joined: boolean } | null {
  const joined = line.match(/([A-Za-z0-9_]{1,16}) joined the game/);
  if (joined) return { name: joined[1], joined: true };
  const left = line.match(/([A-Za-z0-9_]{1,16}) left the game/);
  if (left) return { name: left[1], joined: false };
  return null;
}
