/**
 * Crash log.
 *
 * The launcher used to fail silently: an uncaught main-process error or a dead renderer left the
 * window gone with no trace. Every crash boundary now appends one line (plus stack) to
 * `<userData>/infinity/crash.log`, which is rotated at 256 KB so it can never grow without bound.
 *
 * Logging must never throw: if the disk is full or the folder is unreadable, the failure is
 * swallowed so the crash path itself cannot crash.
 */

import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './store';

const MAX_BYTES = 256 * 1024;

export function crashLogPath(): string {
  return path.join(dataDir(), 'crash.log');
}

function describe(detail: unknown): string {
  if (detail instanceof Error) return `${detail.message}\n${detail.stack || ''}`;
  if (typeof detail === 'string') return detail;
  try {
    return JSON.stringify(detail);
  } catch {
    return String(detail);
  }
}

export function logCrash(kind: string, detail: unknown): void {
  try {
    const dir = dataDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = crashLogPath();
    try {
      if (fs.statSync(file).size > MAX_BYTES) fs.renameSync(file, `${file}.1`);
    } catch {
      /* no log yet */
    }
    const stamp = new Date().toISOString();
    fs.appendFileSync(file, `[${stamp}] ${kind}: ${describe(detail)}\n`);
  } catch {
    /* logging must never break the app */
  }
}
