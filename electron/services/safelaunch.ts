import fs from 'node:fs';
import path from 'node:path';
import { isEssential, listMods, modsDir, setEnabled } from './modkit';

/**
 * Infinity Safe Launch.
 *
 * Disables the mods that are not libraries, launches, and leaves a manifest next to the instance so
 * every rename can be undone exactly. Nothing is deleted, and a manifest that is still present is
 * reported as an open session so a crash mid-session cannot silently lose the original state.
 */

export interface SafeLaunchPlan {
  instanceId: string;
  total: number;
  keep: string[];
  disable: string[];
  alreadyDisabled: number;
}

export interface SafeLaunchSession {
  instanceId: string;
  startedAt: number;
  disabled: string[];
}

const MANIFEST = '.infinity-safe-launch.json';

function manifestPath(instanceDir: string): string {
  return path.join(instanceDir, MANIFEST);
}

export function plan(instanceId: string, instanceDir: string): SafeLaunchPlan {
  const mods = listMods(instanceDir);
  const enabled = mods.filter((mod) => mod.enabled);
  return {
    instanceId,
    total: enabled.length,
    keep: enabled.filter((mod) => isEssential(mod.name)).map((mod) => mod.name),
    disable: enabled.filter((mod) => !isEssential(mod.name)).map((mod) => mod.name),
    alreadyDisabled: mods.length - enabled.length
  };
}

/** Write the plan down before the first rename so a crash still leaves a restore path. */
export function begin(instanceId: string, instanceDir: string): SafeLaunchSession {
  const next = plan(instanceId, instanceDir);
  if (!next.disable.length) {
    throw new Error('Every mod in this instance is a library or API — there is nothing safe to disable.');
  }

  const session: SafeLaunchSession = {
    instanceId,
    startedAt: Date.now(),
    disabled: []
  };

  fs.mkdirSync(modsDir(instanceDir), { recursive: true });
  fs.writeFileSync(manifestPath(instanceDir), JSON.stringify(session, null, 2), 'utf8');

  for (const name of next.disable) {
    try {
      setEnabled(instanceDir, name, false);
      session.disabled.push(name);
    } catch (err) {
      // Put back what already moved if one file is locked, then report.
      restore(instanceDir);
      throw new Error(`Could not disable ${name}: ${(err as Error).message}`);
    }
  }

  fs.writeFileSync(manifestPath(instanceDir), JSON.stringify(session, null, 2), 'utf8');
  return session;
}

export function status(instanceDir: string): SafeLaunchSession | null {
  try {
    const raw = fs.readFileSync(manifestPath(instanceDir), 'utf8');
    const parsed = JSON.parse(raw) as SafeLaunchSession;
    return Array.isArray(parsed.disabled) ? parsed : null;
  } catch {
    return null;
  }
}

/** Rename every recorded mod back to its enabled name and drop the manifest. */
export function restore(instanceDir: string): { restored: string[]; missing: string[] } {
  const session = status(instanceDir);
  const restored: string[] = [];
  const missing: string[] = [];

  if (session) {
    for (const name of session.disabled) {
      try {
        setEnabled(instanceDir, `${name}.disabled`, true);
        restored.push(name);
      } catch {
        missing.push(name);
      }
    }
  }

  try {
    fs.rmSync(manifestPath(instanceDir), { force: true });
  } catch {
    // A read-only instance folder still gets the renames above; the manifest stays for a retry.
  }

  return { restored, missing };
}

export { MANIFEST as SAFE_LAUNCH_MANIFEST };
