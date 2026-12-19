import fs from 'node:fs';
import path from 'node:path';

/**
 * Shared mod-folder helpers for Safe Launch, Mod Sandbox and the Configuration Comparator.
 *
 * A disabled mod is the file with a `.disabled` suffix — that is what the loader ignores and what
 * the health scan already reports, so all four features agree on one convention.
 */

export interface ModFile {
  name: string;
  /** File name without the .jar / .jar.disabled suffix and without a version tail. */
  stem: string;
  enabled: boolean;
  size: number;
  modified: number;
}

/** Libraries and APIs other mods crash without: Safe Launch never disables these. */
const ESSENTIAL_STEMS = new Set([
  'fabric-api',
  'fabric',
  'cloth-config',
  'cloth-config2',
  'architectury',
  'architectury-api',
  'geckolib',
  'geckolib4',
  'kotlin',
  'kotlinforforge',
  'quilted-fabric-api',
  'qsl',
  'quilt-standard-library',
  'forge-config-api-port',
  'balm',
  'bookshelf',
  'puzzles-lib',
  'midnightlib',
  'yet-another-config-lib',
  'yacl',
  'fzzy-config',
  'owo-lib',
  'trinkets',
  'cardinal-components',
  'catalogue',
  'configured',
  'modmenu',
  'forge',
  'neoforge',
  'coremods',
  'mixin'
]);

export function modsDir(instanceDir: string): string {
  return path.join(instanceDir, 'mods');
}

export function stemOf(name: string): string {
  return name
    .replace(/\.jar(\.disabled)?$/i, '')
    .toLowerCase()
    .replace(/[-_]\d[\w.+-]*$/, '')
    .replace(/[-_](fabric|forge|neoforge|quilt)$/i, '');
}

export function isEssential(name: string): boolean {
  const stem = stemOf(name);
  if (ESSENTIAL_STEMS.has(stem)) return true;
  // "fabric-api-0.92.2+1.20.1" keeps a build tail after the + sign.
  const head = stem.split('+')[0];
  return ESSENTIAL_STEMS.has(head);
}

export function listMods(instanceDir: string): ModFile[] {
  const dir = modsDir(instanceDir);
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((name) => /\.jar(\.disabled)?$/i.test(name));
  } catch {
    return [];
  }

  return names
    .map((name) => {
      const full = path.join(dir, name);
      let size = 0;
      let modified = 0;
      try {
        const stat = fs.statSync(full);
        size = stat.size;
        modified = stat.mtimeMs;
      } catch {
        // A file removed between listing and stat is simply not reported.
      }
      return {
        name,
        stem: stemOf(name),
        enabled: !name.toLowerCase().endsWith('.disabled'),
        size,
        modified
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Rename a mod to its enabled or disabled spelling. Returns the new file name. */
export function setEnabled(instanceDir: string, name: string, enabled: boolean): string {
  const dir = modsDir(instanceDir);
  const from = path.join(dir, name);
  const target = enabled ? name.replace(/\.disabled$/i, '') : name.toLowerCase().endsWith('.disabled') ? name : `${name}.disabled`;

  if (target === name) return name;
  fs.renameSync(from, path.join(dir, target));
  return target;
}
