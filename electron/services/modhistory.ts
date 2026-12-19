import fs from 'node:fs';
import path from 'node:path';
import { listMods } from './modkit';

/**
 * Mod Change History.
 *
 * Every scan compares the mods folder with the last snapshot and stores only the difference, so the
 * file stays small no matter how often it is read. History lives in the launcher data directory, keyed
 * by instance, and never touches the instance folder itself.
 */

export interface ModDelta {
  at: number;
  added: string[];
  removed: string[];
  updated: string[];
}

export interface ModSnapshotEntry {
  name: string;
  size: number;
  modified: number;
}

export interface ModHistory {
  instanceId: string;
  updatedAt: number;
  entries: ModSnapshotEntry[];
  deltas: ModDelta[];
}

interface HistoryFile {
  version: 1;
  instances: Record<string, ModHistory>;
}

const MAX_DELTAS = 40;

function historyPath(dataDir: string): string {
  return path.join(dataDir, 'mod-history.json');
}

function readFile(dataDir: string): HistoryFile {
  try {
    const raw = fs.readFileSync(historyPath(dataDir), 'utf8');
    const parsed = JSON.parse(raw) as HistoryFile;
    if (parsed && parsed.instances) return parsed;
  } catch {
    // Missing or unreadable history starts empty; it is rebuilt on the next scan.
  }
  return { version: 1, instances: {} };
}

function writeFile(dataDir: string, file: HistoryFile): void {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(historyPath(dataDir), JSON.stringify(file), 'utf8');
  } catch {
    // A locked data directory must not break the page: the scan still returns its diff.
  }
}

/**
 * Compare the folder with the stored snapshot, append the difference and persist.
 * A first scan records the baseline and reports no changes.
 */
export function scan(instanceId: string, instanceDir: string, dataDir: string): ModHistory {
  const file = readFile(dataDir);
  const previous = file.instances[instanceId];
  const mods = listMods(instanceDir);
  const entries: ModSnapshotEntry[] = mods.map((mod) => ({
    name: mod.name,
    size: mod.size,
    modified: Math.round(mod.modified)
  }));

  const previousByName = new Map((previous?.entries || []).map((entry) => [entry.name, entry]));
  const added: string[] = [];
  const updated: string[] = [];

  for (const entry of entries) {
    const before = previousByName.get(entry.name);
    if (!before) added.push(entry.name);
    else if (before.size !== entry.size || before.modified !== entry.modified) updated.push(entry.name);
    previousByName.delete(entry.name);
  }

  const removed = [...previousByName.keys()];
  const changed = previous ? added.length + removed.length + updated.length : 0;

  const deltas = [...(previous?.deltas || [])];
  if (previous && changed > 0) {
    deltas.unshift({ at: Date.now(), added, removed, updated });
  }
  if (!previous) {
    deltas.unshift({
      at: Date.now(),
      added: [],
      removed: [],
      updated: []
    });
  }

  const history: ModHistory = {
    instanceId,
    updatedAt: Date.now(),
    entries,
    deltas: deltas.slice(0, MAX_DELTAS)
  };

  file.instances[instanceId] = history;
  writeFile(dataDir, file);
  return history;
}

/** Read without scanning: what the page shows before the user asks for a fresh check. */
export function read(instanceId: string, dataDir: string): ModHistory | null {
  return readFile(dataDir).instances[instanceId] || null;
}
