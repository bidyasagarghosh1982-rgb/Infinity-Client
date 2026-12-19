import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const USER_AGENT = 'InfinityLauncher/1.0 (Minecraft Launcher)';

export async function fetchJson<T = any>(url: string, init: RequestInit = {}, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...(init.headers || {}) }
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status} for ${url}${body ? ` :: ${body.slice(0, 200)}` : ''}`);
      }
      return (await res.json()) as T;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await sleep(400 * (attempt + 1));
    }
  }
  throw lastErr;
}

export async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

export function sha1File(file: string): string | null {
  try {
    return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return null;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export interface DownloadTask {
  url: string;
  dest: string;
  sha1?: string;
  size?: number;
}

/** Download files with a small concurrency pool, skipping files that already match their SHA1. */
export async function downloadAll(
  tasks: DownloadTask[],
  onProgress?: (current: number, total: number, label: string) => void
): Promise<void> {
  let done = 0;
  const total = tasks.length;
  const queue = [...tasks];
  const workers = Array.from({ length: Math.min(16, Math.max(1, total)) }, async () => {
    for (;;) {
      const task = queue.shift();
      if (!task) return;
      try {
        await downloadFile(task);
      } catch (err) {
        if (!/HTTP 404/.test(String(err))) throw err;
      }
      done++;
      onProgress?.(done, total, path.basename(task.dest));
    }
  });
  await Promise.all(workers);
}

export async function downloadFile(task: DownloadTask): Promise<void> {
  if (task.sha1 && fs.existsSync(task.dest) && sha1File(task.dest) === task.sha1) return;
  fs.mkdirSync(path.dirname(task.dest), { recursive: true });
  const tmp = `${task.dest}.part`;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(task.url, { headers: { 'User-Agent': USER_AGENT } });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${task.url}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (task.sha1) {
        const actual = crypto.createHash('sha1').update(buf).digest('hex');
        if (actual !== task.sha1) throw new Error(`SHA1 mismatch for ${task.url}`);
      }
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, task.dest);
      return;
    } catch (err) {
      lastErr = err;
      await sleep(300 * (attempt + 1));
    }
  }
  throw lastErr;
}
