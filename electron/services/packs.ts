import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';

export interface PackInfo {
  file: string;
  size: number;
  entries: number;
  namespaces: string[];
}

export interface PackConflict {
  a: string;
  b: string;
  shared: number;
  samples: string[];
}

export interface PackReport {
  packs: PackInfo[];
  conflicts: PackConflict[];
  sharedPaths: number;
  packsScanned: number;
  skipped: string[];
}

const SKIP = new Set(['pack.mcmeta', 'pack.png']);

function namespacesOf(entries: string[]): string[] {
  const set = new Set<string>();
  for (const e of entries) {
    const m = e.match(/^assets\/([^/]+)\//);
    if (m) set.add(m[1]);
  }
  return [...set];
}

export function analyzePacks(instanceDir: string): PackReport {
  const dir = path.join(instanceDir, 'resourcepacks');
  const report: PackReport = { packs: [], conflicts: [], sharedPaths: 0, packsScanned: 0, skipped: [] };
  if (!fs.existsSync(dir)) return report;
  const files = fs.readdirSync(dir, { withFileTypes: true });
  const zipEntries: { file: string; size: number; paths: Set<string> }[] = [];
  for (const f of files) {
    if (!f.isFile()) { report.skipped.push(f.name); continue; }
    if (!f.name.toLowerCase().endsWith('.zip')) { report.skipped.push(f.name); continue; }
    const full = path.join(dir, f.name);
    try {
      const zip = new AdmZip(full);
      const entries = zip.getEntries().map((e) => e.entryName.replace(/\\/g, '/')).filter((e) => !e.endsWith('/'));
      const paths = new Set(entries.filter((e) => !SKIP.has(e.split('/').pop() || '')));
      const info: PackInfo = { file: f.name, size: fs.statSync(full).size, entries: paths.size, namespaces: namespacesOf([...paths]) };
      report.packs.push(info);
      report.packsScanned += 1;
      zipEntries.push({ file: f.name, size: info.size, paths });
    } catch {
      report.skipped.push(f.name);
    }
  }
  // pairwise conflicts
  const pathToPacks = new Map<string, string[]>();
  for (const z of zipEntries) {
    for (const p of z.paths) {
      const list = pathToPacks.get(p) ?? [];
      list.push(z.file);
      pathToPacks.set(p, list);
    }
  }
  const shared = [...pathToPacks.entries()].filter(([, list]) => list.length > 1);
  report.sharedPaths = shared.length;
  const pairMap = new Map<string, { shared: number; samples: string[] }>();
  for (const [p, list] of shared) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const key = [list[i], list[j]].sort().join('||');
        const cur = pairMap.get(key) ?? { shared: 0, samples: [] };
        cur.shared += 1;
        if (cur.samples.length < 5) cur.samples.push(p);
        pairMap.set(key, cur);
      }
    }
  }
  for (const [key, v] of pairMap) {
    const [a, b] = key.split('||');
    report.conflicts.push({ a, b, shared: v.shared, samples: v.samples });
  }
  report.conflicts.sort((x, y) => y.shared - x.shared);
  return report;
}
