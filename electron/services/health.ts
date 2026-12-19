import fs from 'node:fs';
import path from 'node:path';
import type { Instance } from '../store';

/**
 * Infinity Health Score.
 *
 * Everything here is measured on this PC: the instance folders, the mods inside them, the version
 * manifest the launcher produced, the memory ceiling for this machine and the active account.
 * Nothing is inferred from the network, and no file is modified — the scan only reads.
 */

export type HealthSeverity = 'error' | 'warn' | 'info';

export type HealthActionKind = 'folder' | 'instances' | 'optimizer' | 'settings' | 'accounts';

export interface HealthIssue {
  id: string;
  severity: HealthSeverity;
  title: string;
  detail: string;
  action?: { kind: HealthActionKind; label: string };
}

export interface InstanceCounts {
  mods: number;
  disabled: number;
  worlds: number;
  resourcepacks: number;
  shaderpacks: number;
  modsBytes: number;
}

export interface InstanceHealth {
  id: string;
  name: string;
  mcVersion: string;
  loader: string;
  instanceType?: string;
  score: number;
  issues: HealthIssue[];
  counts: InstanceCounts;
}

export interface HealthReport {
  score: number;
  grade: string;
  checkedAt: number;
  gameDir: string;
  gameDirExists: boolean;
  instances: InstanceHealth[];
  global: HealthIssue[];
  totals: { errors: number; warnings: number; info: number };
}

export interface HealthScanInput {
  gameDir: string;
  javaPath: string;
  memoryMb: number;
  totalRamMb: number;
  instances: Instance[];
  hasAccount: boolean;
  onlineAccount: boolean;
}

const DEDUCT: Record<HealthSeverity, number> = { error: 30, warn: 12, info: 3 };

/** A directory listing that never throws: a missing folder is simply empty. */
function readDir(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function dirBytes(dir: string): number {
  let total = 0;
  for (const name of readDir(dir)) {
    const full = path.join(dir, name);
    try {
      const stat = fs.statSync(full);
      if (stat.isDirectory()) total += dirBytes(full);
      else total += stat.size;
    } catch {
      // A file removed between listing and stat is not a health problem.
    }
  }
  return total;
}

function scoreFor(issues: HealthIssue[]): number {
  const lost = issues.reduce((sum, issue) => sum + DEDUCT[issue.severity], 0);
  return Math.max(0, Math.min(100, 100 - lost));
}

function gradeFor(score: number): string {
  if (score >= 90) return 'Excellent';
  if (score >= 75) return 'Good';
  if (score >= 55) return 'Needs attention';
  return 'At risk';
}

function gb(bytes: number): string {
  return `${(bytes / 1073741824).toFixed(1)} GB`;
}

/** "sodium-fabric-0.5.8+mc1.21.1" → "sodium". Good enough to spot two builds of one mod. */
function modStem(file: string): string {
  return file
    .replace(/\.jar(\.disabled)?$/i, '')
    .toLowerCase()
    .replace(/[-_]\d[\w.+-]*$/, '')
    .replace(/[-_](fabric|forge|neoforge|quilt)$/i, '');
}

function hasMod(jars: string[], ...needles: string[]): boolean {
  return jars.some((jar) => needles.some((needle) => jar.toLowerCase().includes(needle)));
}

/**
 * The score a fresh install should hit: nothing missing, nothing disabled, memory inside the
 * ceiling. Warnings cost more than notes because they are the things that stop a launch working.
 */
export function checkInstance(instance: Instance, input: HealthScanInput): InstanceHealth {
  const issues: HealthIssue[] = [];
  const dir = path.join(input.gameDir, 'instances', instance.id);
  const bedrockInstance = instance.instanceType === 'bedrock';
  const horizonInstance = instance.loader === 'horizon';
  const dirExists = isDir(dir);

  const counts: InstanceCounts = {
    mods: 0,
    disabled: 0,
    worlds: 0,
    resourcepacks: 0,
    shaderpacks: 0,
    modsBytes: 0
  };

  if (!bedrockInstance && !dirExists) {
    issues.push({
      id: 'missing-folder',
      severity: 'error',
      title: 'Instance folder is missing',
      detail: `Nothing exists at ${dir}. The launcher will rebuild the folder on the next launch, but any mods you added by hand are gone.`,
      action: { kind: 'instances', label: 'Open Instances' }
    });
  }

  if (dirExists) {
    const modsDir = path.join(dir, 'mods');
    const jarNames = readDir(modsDir).filter((name) => /\.jar(\.disabled)?$/i.test(name));
    counts.disabled = jarNames.filter((name) => name.toLowerCase().endsWith('.disabled')).length;
    counts.mods = jarNames.length - counts.disabled;
    counts.modsBytes = dirBytes(modsDir);
    counts.worlds = readDir(path.join(dir, 'saves')).filter((name) => isDir(path.join(dir, 'saves', name))).length;
    counts.resourcepacks = readDir(path.join(dir, 'resourcepacks')).length;
    counts.shaderpacks = readDir(path.join(dir, 'shaderpacks')).length;

    const enabledJars = jarNames.filter((name) => !name.toLowerCase().endsWith('.disabled'));

    const empty = jarNames.filter((name) => {
      try {
        return fs.statSync(path.join(modsDir, name)).size === 0;
      } catch {
        return false;
      }
    });
    if (empty.length) {
      issues.push({
        id: 'empty-mod',
        severity: 'error',
        title: `${empty.length} mod file${empty.length === 1 ? ' is' : 's are'} empty`,
        detail: `${empty.slice(0, 3).join(', ')}${empty.length > 3 ? '…' : ''} — a download was interrupted or a drive lost the block. Remove and reinstall them.`,
        action: { kind: 'folder', label: 'Open mods folder' }
      });
    }

    const byStem = new Map<string, string[]>();
    for (const name of jarNames) {
      if (name.toLowerCase().endsWith('.disabled')) continue;
      const stem = modStem(name);
      byStem.set(stem, [...(byStem.get(stem) || []), name]);
    }
    const duplicates = [...byStem.entries()].filter(([, names]) => names.length > 1);
    if (duplicates.length) {
      issues.push({
        id: 'duplicate-mod',
        severity: 'warn',
        title: `${duplicates.length} mod${duplicates.length === 1 ? '' : 's'} installed twice`,
        detail: `${duplicates[0][1].join(' and ')}${duplicates.length > 1 ? ` and ${duplicates.length - 1} more` : ''} — two builds of the same mod usually crash the game on start.`,
        action: { kind: 'folder', label: 'Open mods folder' }
      });
    }

    if (counts.mods === 0 && counts.disabled > 0) {
      issues.push({
        id: 'all-disabled',
        severity: 'warn',
        title: 'Every mod is disabled',
        detail: `${counts.disabled} mod${counts.disabled === 1 ? '' : 's'} sit in the folder with a .disabled suffix — probably left over from a safe launch that was never undone.`,
        action: { kind: 'folder', label: 'Open mods folder' }
      });
    }

    if (counts.shaderpacks > 0 && !hasMod(enabledJars, 'iris', 'oculus', 'optifine')) {
      issues.push({
        id: 'shaders-without-loader',
        severity: 'warn',
        title: 'Shaders cannot load without a shader mod',
        detail: `${counts.shaderpacks} shader pack${counts.shaderpacks === 1 ? '' : 's'} are installed, but no Iris, Oculus or OptiFine jar is present. Vanilla will ignore them.`,
        action: { kind: 'folder', label: 'Open shaders folder' }
      });
    }

    if (
      !horizonInstance &&
      instance.loader !== 'vanilla' &&
      counts.mods >= 8 &&
      !hasMod(enabledJars, 'sodium', 'embeddium', 'lithium', 'rubidium')
    ) {
      issues.push({
        id: 'no-performance-mod',
        severity: 'info',
        title: 'No performance mod detected',
        detail: `${counts.mods} mods are loaded without Sodium or Embeddium. Adding the performance pack usually buys 30–70% more frames here.`,
        action: { kind: 'optimizer', label: 'Open Optimizer' }
      });
    }

    if (counts.modsBytes > 2 * 1073741824) {
      issues.push({
        id: 'large-mods-folder',
        severity: 'info',
        title: `Mods folder is ${gb(counts.modsBytes)}`,
        detail: 'Large folders slow the launch scan on a hard drive. Old builds of the same mod are the usual cause.',
        action: { kind: 'folder', label: 'Open mods folder' }
      });
    }
  }

  if (!bedrockInstance) {
    const versionId = instance.versionId || instance.mcVersion;
    const manifest = path.join(input.gameDir, 'versions', versionId, `${versionId}.json`);
    if (dirExists && !fs.existsSync(manifest)) {
      issues.push({
        id: 'missing-version',
        severity: 'warn',
        title: `Game files for ${versionId} are not installed`,
        detail: 'The version manifest is missing, so the next launch has to download the whole game first. Launch once while online to fix it.',
        action: { kind: 'instances', label: 'Open Instances' }
      });
    }
  }

  if (instance.javaPath && path.isAbsolute(instance.javaPath) && !fs.existsSync(instance.javaPath)) {
    issues.push({
      id: 'missing-java',
      severity: 'error',
      title: 'Java executable is missing',
      detail: `${instance.javaPath} does not exist. Pick another runtime in Settings or clear the field to use the launcher default.`,
      action: { kind: 'settings', label: 'Open Settings' }
    });
  }

  if (instance.memoryMb < 2048 && !bedrockInstance) {
    issues.push({
      id: 'low-memory',
      severity: 'info',
      title: `${(instance.memoryMb / 1024).toFixed(1)} GB is tight for this instance`,
      detail: 'Modern versions and modpacks want 3–6 GB. Under 2 GB you will see stutter and out-of-memory crashes.',
      action: { kind: 'instances', label: 'Open Instances' }
    });
  }

  if (!bedrockInstance && input.totalRamMb > 0 && instance.memoryMb > input.totalRamMb * 0.65) {
    issues.push({
      id: 'memory-over-commit',
      severity: 'warn',
      title: 'Memory allocation is above 65% of this PC',
      detail: `Allocating ${(instance.memoryMb / 1024).toFixed(1)} GB of ${(input.totalRamMb / 1024).toFixed(1)} GB leaves Windows and the launcher too little. Lower it or close other apps.`,
      action: { kind: 'instances', label: 'Open Instances' }
    });
  }

  if (
    !bedrockInstance &&
    !horizonInstance &&
    instance.loader !== 'vanilla' &&
    !instance.loaderVersion
  ) {
    issues.push({
      id: 'loader-version-missing',
      severity: 'info',
      title: `${instance.loader} version not recorded`,
      detail: 'The instance does not remember which loader build it was made with, so a repair cannot pick the same one.',
      action: { kind: 'instances', label: 'Open Instances' }
    });
  }

  return {
    id: instance.id,
    name: instance.name,
    mcVersion: instance.mcVersion,
    loader: instance.loader,
    instanceType: instance.instanceType,
    score: scoreFor(issues),
    issues,
    counts
  };
}

export function scanHealth(input: HealthScanInput): HealthReport {
  const gameDirExists = isDir(input.gameDir);
  const global: HealthIssue[] = [];

  if (!gameDirExists) {
    global.push({
      id: 'game-dir-missing',
      severity: 'error',
      title: 'Game directory not found',
      detail: `${input.gameDir} does not exist or is not readable. Every instance lives inside it, so nothing can launch until it is set again.`,
      action: { kind: 'settings', label: 'Open Settings' }
    });
  }

  if (!input.hasAccount) {
    global.push({
      id: 'no-account',
      severity: 'warn',
      title: 'No account signed in',
      detail: 'Add an offline profile or sign in with Microsoft before launching anything.',
      action: { kind: 'accounts', label: 'Open Accounts' }
    });
  } else if (!input.onlineAccount) {
    global.push({
      id: 'offline-account',
      severity: 'info',
      title: 'Offline profile is active',
      detail: 'Offline profiles cannot join online-mode servers, and skins stay local. Switch to a Microsoft account for those servers.',
      action: { kind: 'accounts', label: 'Open Accounts' }
    });
  }

  if (!input.instances.length) {
    global.push({
      id: 'no-instances',
      severity: 'info',
      title: 'No instances yet',
      detail: 'Create an instance to install a version and mods — the health check starts scoring as soon as there is something to check.',
      action: { kind: 'instances', label: 'Open Instances' }
    });
  }

  if (input.javaPath && path.isAbsolute(input.javaPath) && !fs.existsSync(input.javaPath)) {
    global.push({
      id: 'default-java-missing',
      severity: 'error',
      title: 'Default Java executable is missing',
      detail: `${input.javaPath} was set as the launcher default but is no longer on disk.`,
      action: { kind: 'settings', label: 'Open Settings' }
    });
  }

  const instances = input.instances.map((instance) => checkInstance(instance, input));
  const base = instances.length
    ? Math.round(instances.reduce((sum, entry) => sum + entry.score, 0) / instances.length)
    : 100;
  const score = Math.max(0, Math.min(100, base - global.reduce((sum, issue) => sum + DEDUCT[issue.severity], 0)));

  const all = [...global, ...instances.flatMap((entry) => entry.issues)];

  return {
    score,
    grade: gradeFor(score),
    checkedAt: Date.now(),
    gameDir: input.gameDir,
    gameDirExists,
    instances,
    global,
    totals: {
      errors: all.filter((issue) => issue.severity === 'error').length,
      warnings: all.filter((issue) => issue.severity === 'warn').length,
      info: all.filter((issue) => issue.severity === 'info').length
    }
  };
}
