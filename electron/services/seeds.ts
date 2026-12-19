import fs from 'node:fs';
import path from 'node:path';

export interface SeedNote {
  id: string;
  seed: string;
  label: string;
  notes: string;
  tags: string[];
  instanceId?: string;
  worldName?: string;
  updatedAt: number;
}

function file(dataDir: string): string { return path.join(dataDir, 'seeds.json'); }

function readAll(dataDir: string): SeedNote[] {
  try {
    const raw = fs.readFileSync(file(dataDir), 'utf8');
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as SeedNote[]) : [];
  } catch { return []; }
}

function writeAll(dataDir: string, arr: SeedNote[]): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file(dataDir), JSON.stringify(arr, null, 2));
}

export function listSeeds(dataDir: string): SeedNote[] {
  return readAll(dataDir).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function saveSeed(dataDir: string, input: Omit<SeedNote, 'id' | 'updatedAt'> & { id?: string }): SeedNote {
  const all = readAll(dataDir);
  const now = Date.now();
  if (input.id) {
    const idx = all.findIndex((s) => s.id === input.id);
    if (idx >= 0) {
      all[idx] = { ...all[idx], ...input, id: input.id, updatedAt: now } as SeedNote;
      writeAll(dataDir, all);
      return all[idx];
    }
  }
  const note: SeedNote = {
    id: `seed-${now}-${Math.random().toString(36).slice(2, 8)}`,
    seed: input.seed,
    label: input.label || input.seed,
    notes: input.notes || '',
    tags: input.tags || [],
    instanceId: input.instanceId,
    worldName: input.worldName,
    updatedAt: now
  };
  all.push(note);
  writeAll(dataDir, all);
  return note;
}

export function updateSeed(dataDir: string, id: string, patch: Partial<SeedNote>): SeedNote | null {
  const all = readAll(dataDir);
  const idx = all.findIndex((s) => s.id === id);
  if (idx < 0) return null;
  all[idx] = { ...all[idx], ...patch, id, updatedAt: Date.now() };
  writeAll(dataDir, all);
  return all[idx];
}

export function deleteSeed(dataDir: string, id: string): boolean {
  const all = readAll(dataDir);
  const next = all.filter((s) => s.id !== id);
  if (next.length === all.length) return false;
  writeAll(dataDir, next);
  return true;
}
