import fs from 'node:fs';
import path from 'node:path';
import { listInstalledAddOns } from './bedrockAddOns';

export interface BedrockDep {
  uuid: string;
  moduleName?: string;
  version?: string;
  missing: boolean;
}

export interface BedrockPackReport {
  name: string;
  uuid: string;
  version: string;
  kind: string;
  file: string;
  targetPath: string;
  modules: string[];
  minEngine: string;
  dependencies: BedrockDep[];
  missingCount: number;
}

export interface BedrockInspectionResult {
  packs: BedrockPackReport[];
  installedUuids: string[];
  missingCount: number;
}

function readManifest(file: string): any {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

export function inspectInstalled(profile?: string | null): BedrockInspectionResult {
  const installed = listInstalledAddOns(profile ?? null, true);
  const installedUuids = new Set<string>();
  const manifests: { addon: typeof installed[number]; manifest: any }[] = [];
  for (const a of installed) {
    const mp = a.manifestPath || (a.source ? path.join(a.source, 'manifest.json') : null);
    const m = mp && fs.existsSync(mp) ? readManifest(mp) : null;
    manifests.push({ addon: a, manifest: m });
    const mods = Array.isArray(m?.modules) ? m.modules : [];
    for (const mod of mods) if (mod?.uuid) installedUuids.add(String(mod.uuid));
    if (m?.header?.uuid) installedUuids.add(String(m.header.uuid));
  }
  const packs: BedrockPackReport[] = [];
  let missingCount = 0;
  for (const { addon, manifest } of manifests) {
    const header = manifest?.header ?? {};
    const deps = Array.isArray(manifest?.dependencies) ? manifest.dependencies : [];
    const dependencies: BedrockDep[] = deps.map((d: any) => {
      const uuid = String(d?.uuid ?? d?.module_name ?? '');
      const dep: BedrockDep = { uuid, moduleName: d?.module_name, version: Array.isArray(d?.version) ? d.version.join('.') : (d?.version ? String(d.version) : undefined), missing: false };
      if (uuid && !installedUuids.has(uuid)) { dep.missing = true; missingCount += 1; }
      return dep;
    });
    packs.push({
      name: addon.name || String(header?.name ?? addon.source ?? ''),
      uuid: addon.uuid || String(header?.uuid ?? ''),
      version: addon.version || (Array.isArray(header?.version) ? header.version.join('.') : String(header?.version ?? '')),
      kind: addon.kind,
      file: addon.source,
      targetPath: addon.targetPath,
      modules: (Array.isArray(manifest?.modules) ? manifest.modules : []).map((m: any) => String(m?.type ?? 'unknown')),
      minEngine: Array.isArray(header?.min_engine_version) ? header.min_engine_version.join('.') : String(header?.min_engine_version ?? ''),
      dependencies,
      missingCount: dependencies.filter((d) => d.missing).length
    });
  }
  return { packs, installedUuids: [...installedUuids], missingCount };
}
