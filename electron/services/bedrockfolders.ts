import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------
// Worlds folder resolution (Phase 1).
//
// The Worlds folder action must open the com.mojang root — the folder that
// actually contains minecraftWorlds — and never the MSIX LocalState folder that
// does not. This module only inspects the filesystem: it never creates, edits or
// deletes anything, and it does not open a window itself, so the decision of
// "which folder, and why not" is testable without Electron.
// ---------------------------------------------------------------------------

export interface WorldsFolderTarget {
  /** True only when the folder exists and contains minecraftWorlds. */
  ok: boolean;
  /** The com.mojang root that holds minecraftWorlds. */
  path: string | null;
  worldsPath: string | null;
  worldCount: number;
  /** A readable explanation when ok is false, otherwise null. */
  error: string | null;
}

const NO_ROOT =
  'No Minecraft Bedrock data folder was found. Install Bedrock, start it once so it creates its data folder, then press Rescan.';

function statOf(target: string): { stat: fs.Stats | null; error: NodeJS.ErrnoException | null } {
  try {
    return { stat: fs.statSync(target), error: null };
  } catch (error) {
    return { stat: null, error: error as NodeJS.ErrnoException };
  }
}

function describe(error: NodeJS.ErrnoException | null): string {
  return error?.code === 'EACCES' || error?.code === 'EPERM'
    ? 'Windows denied access'
    : 'The folder does not exist';
}

/**
 * Resolves the folder the Worlds folder button should open for a given Bedrock
 * data root. Every failure carries a message a user can act on instead of a
 * bare "not found".
 */
export function resolveWorldsFolder(dataRoot: string | null | undefined): WorldsFolderTarget {
  if (!dataRoot) {
    return { ok: false, path: null, worldsPath: null, worldCount: 0, error: NO_ROOT };
  }

  const root = path.resolve(dataRoot);
  const rootStat = statOf(root);

  if (!rootStat.stat) {
    return {
      ok: false,
      path: root,
      worldsPath: null,
      worldCount: 0,
      error: `${describe(rootStat.error)}: ${root}. Start Minecraft once so it creates its data folder, then press Rescan.`
    };
  }

  if (!rootStat.stat.isDirectory()) {
    return {
      ok: false,
      path: root,
      worldsPath: null,
      worldCount: 0,
      error: `The Bedrock data folder is not a folder: ${root}`
    };
  }

  const worldsPath = path.join(root, 'minecraftWorlds');
  const worldsStat = statOf(worldsPath);

  if (!worldsStat.stat) {
    return {
      ok: false,
      path: root,
      worldsPath,
      worldCount: 0,
      error: `The Bedrock data folder has no minecraftWorlds folder yet: ${root}. Create or download a world once, then press Rescan.`
    };
  }

  if (!worldsStat.stat.isDirectory()) {
    return {
      ok: false,
      path: root,
      worldsPath,
      worldCount: 0,
      error: `minecraftWorlds is not a folder: ${worldsPath}`
    };
  }

  try {
    const worldCount = fs
      .readdirSync(worldsPath, { withFileTypes: true })
      .filter((entry) => entry.isDirectory()).length;
    return { ok: true, path: root, worldsPath, worldCount, error: null };
  } catch {
    return {
      ok: false,
      path: root,
      worldsPath,
      worldCount: 0,
      error: `Windows could not read the worlds folder: ${worldsPath}. Check the folder permissions, then press Rescan.`
    };
  }
}
