import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------
// Bedrock data-root resolution.
//
// Bedrock on Windows can keep its data in more than one place:
//
//   Store/MSIX:  %LOCALAPPDATA%\Packages\<family>\LocalState\games\com.mojang
//   Standalone:  %APPDATA%\Minecraft Bedrock\games\com.mojang
//   Profiles:    %APPDATA%\Minecraft Bedrock\Users\<XUID>\games\com.mojang
//   Shared:      %APPDATA%\Minecraft Bedrock\Users\Shared\games\com.mojang
//
// The old launcher returned LocalState itself, which is not the folder that
// contains minecraftWorlds. This module only reads the filesystem: it never
// writes, deletes or enables a pack.
// ---------------------------------------------------------------------------

export type BedrockDataRootSource = 'store' | 'standalone' | 'user' | 'shared' | 'override';

export interface BedrockInstallRef {
  kind: string;
  label: string;
  packageFamilyName?: string;
  dataPath?: string;
  installPath?: string;
  executablePath?: string;
}

export interface BedrockDataRootCandidate {
  path: string;
  source: BedrockDataRootSource;
  sourceLabel: string;
  exists: boolean;
  hasWorlds: boolean;
  worldCount: number;
  lastModified: number | null;
  selected: boolean;
  reason: string;
}

export interface BedrockDataRootSearch {
  path: string;
  source: BedrockDataRootSource;
  sourceLabel: string;
  exists: boolean;
}

export interface BedrockDataRootSelection {
  roots: BedrockDataRootCandidate[];
  searched: BedrockDataRootSearch[];
  selected: BedrockDataRootCandidate | null;
  selectedPath: string | null;
  selectedReason: string;
  worldsPath: string | null;
  worldsPathExists: boolean;
  worldCount: number;
  warnings: string[];
}

const SOURCE_LABEL: Record<BedrockDataRootSource, string> = {
  override: 'explicit override',
  user: 'per-user profile',
  standalone: 'Minecraft Bedrock data folder',
  shared: 'shared profile',
  store: 'Store package'
};

// Lower number wins when two roots are equally good.
const SOURCE_RANK: Record<BedrockDataRootSource, number> = {
  override: 0,
  user: 1,
  standalone: 2,
  shared: 3,
  store: 4
};

const KNOWN_PACKAGE_FAMILIES = [
  'Microsoft.MinecraftUWP_8wekyb3d8bbwe',
  'Microsoft.MinecraftWindowsBeta_8wekyb3d8bbwe',
  'Microsoft.MinecraftEducationEdition_8wekyb3d8bbwe'
];

function statDirectory(target: string): fs.Stats | null {
  try {
    const stat = fs.statSync(target);
    return stat.isDirectory() ? stat : null;
  } catch {
    return null;
  }
}

function readDirectory(target: string): fs.Dirent[] {
  try {
    return fs.readdirSync(target, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** Accepts either a com.mojang root or a parent such as LocalState. */
function toComMojangRoot(candidate: string): string {
  const resolved = path.resolve(candidate);
  return path.basename(resolved).toLowerCase() === 'com.mojang'
    ? resolved
    : path.join(resolved, 'games', 'com.mojang');
}

function addCandidate(
  map: Map<string, { path: string; source: BedrockDataRootSource }>,
  candidate: string | null | undefined,
  source: BedrockDataRootSource
): void {
  if (!candidate) return;
  const root = toComMojangRoot(candidate);
  const key = root.toLowerCase();
  const existing = map.get(key);
  if (!existing || SOURCE_RANK[source] < SOURCE_RANK[existing.source]) {
    map.set(key, { path: root, source });
  }
}

function inspectRoot(root: string, source: BedrockDataRootSource): BedrockDataRootCandidate {
  const stat = statDirectory(root);
  const sourceLabel = SOURCE_LABEL[source];

  if (!stat) {
    return {
      path: root,
      source,
      sourceLabel,
      exists: false,
      hasWorlds: false,
      worldCount: 0,
      lastModified: null,
      selected: false,
      reason: 'Path does not exist.'
    };
  }

  const worldsPath = path.join(root, 'minecraftWorlds');
  const worldsStat = statDirectory(worldsPath);
  let worldCount = 0;
  let lastModified = stat.mtimeMs;

  if (worldsStat) {
    lastModified = Math.max(lastModified, worldsStat.mtimeMs);
    for (const entry of readDirectory(worldsPath)) {
      if (!entry.isDirectory()) continue;
      worldCount++;
      try {
        lastModified = Math.max(lastModified, fs.statSync(path.join(worldsPath, entry.name)).mtimeMs);
      } catch {
        // A world folder that disappeared between readdir and stat is ignored.
      }
    }
  }

  return {
    path: root,
    source,
    sourceLabel,
    exists: true,
    hasWorlds: Boolean(worldsStat),
    worldCount,
    lastModified,
    selected: false,
    reason:
      worldCount > 0
        ? `Contains ${worldCount} world${worldCount === 1 ? '' : 's'}.`
        : worldsStat
          ? 'minecraftWorlds exists but is empty.'
          : 'No minecraftWorlds folder.'
  };
}

function sourceLabelFor(source: BedrockDataRootSource): string {
  return SOURCE_LABEL[source];
}

/**
 * Finds every plausible com.mojang root, keeps the existing ones, and picks the
 * most useful one: an explicit override first, otherwise the profile with the
 * most worlds (then the most recent world activity).
 */
export function selectBedrockDataRoot(
  installs: BedrockInstallRef[],
  override?: string | null
): BedrockDataRootSelection {
  const candidates = new Map<string, { path: string; source: BedrockDataRootSource }>();
  const appData =
    process.env.APPDATA ||
    (process.env.USERPROFILE ? path.join(process.env.USERPROFILE, 'AppData', 'Roaming') : '');
  const localAppData = process.env.LOCALAPPDATA || '';

  if (override) addCandidate(candidates, override, 'override');

  for (const install of installs) {
    if (install.dataPath) {
      addCandidate(candidates, install.dataPath, install.kind === 'standalone' ? 'standalone' : 'store');
    }
    if (localAppData && install.packageFamilyName) {
      addCandidate(
        candidates,
        path.join(localAppData, 'Packages', install.packageFamilyName, 'LocalState'),
        'store'
      );
    }
  }

  if (appData) {
    // The standalone / unified Minecraft Bedrock data folder.
    addCandidate(candidates, path.join(appData, 'Minecraft Bedrock', 'games', 'com.mojang'), 'standalone');

    const usersDir = path.join(appData, 'Minecraft Bedrock', 'Users');
    for (const entry of readDirectory(usersDir)) {
      if (!entry.isDirectory()) continue;
      addCandidate(
        candidates,
        path.join(usersDir, entry.name, 'games', 'com.mojang'),
        entry.name.toLowerCase() === 'shared' ? 'shared' : 'user'
      );
    }
  }

  if (localAppData) {
    for (const family of KNOWN_PACKAGE_FAMILIES) {
      addCandidate(candidates, path.join(localAppData, 'Packages', family, 'LocalState'), 'store');
    }
  }

  const inspected = Array.from(candidates.values()).map((entry) => inspectRoot(entry.path, entry.source));
  const existing = inspected.filter((entry) => entry.exists);
  const withWorlds = existing.filter((entry) => entry.worldCount > 0);
  const overrideRoot = existing.find((entry) => entry.source === 'override') || null;

  let selected: BedrockDataRootCandidate | null = overrideRoot;
  if (!selected) {
    const pool = withWorlds.length > 0 ? withWorlds : existing;
    pool.sort(
      (a, b) =>
        b.worldCount - a.worldCount ||
        (b.lastModified || 0) - (a.lastModified || 0) ||
        SOURCE_RANK[a.source] - SOURCE_RANK[b.source] ||
        a.path.localeCompare(b.path)
    );
    selected = pool[0] || null;
  }

  let selectedReason: string;
  if (!selected) {
    selectedReason = `No existing com.mojang data root was found in ${inspected.length} checked location${
      inspected.length === 1 ? '' : 's'
    }.`;
  } else if (selected.source === 'override') {
    selectedReason = 'Selected by the explicit data-root override.';
  } else if (selected.worldCount > 0) {
    selectedReason =
      withWorlds.length === 1
        ? `Selected because it is the only existing ${sourceLabelFor(selected.source)} with worlds (${selected.worldCount} world folder${selected.worldCount === 1 ? '' : 's'}).`
        : `Selected because it is the ${sourceLabelFor(selected.source)} with the most worlds (${selected.worldCount}) and the most recent world activity among ${withWorlds.length} roots with worlds.`;
  } else {
    selectedReason = `Selected because it is the existing ${sourceLabelFor(selected.source)} root, but it has no worlds yet.`;
  }

  const worldsPath = selected ? path.join(selected.path, 'minecraftWorlds') : null;
  const worldsPathExists = worldsPath ? Boolean(statDirectory(worldsPath)) : false;
  const worldCount = selected?.worldCount || 0;

  const warnings: string[] = [];
  if (!selected) {
    warnings.push(selectedReason);
  } else if (!worldsPathExists) {
    warnings.push(`The selected data root has no minecraftWorlds folder: ${worldsPath}`);
  } else if (worldCount === 0) {
    warnings.push(`The selected data root has an empty minecraftWorlds folder: ${worldsPath}`);
  }

  const roots = existing
    .map((entry) => ({
      ...entry,
      selected: entry.path === selected?.path,
      reason: entry.path === selected?.path ? selectedReason : entry.reason
    }))
    .sort(
      (a, b) =>
        Number(b.selected) - Number(a.selected) ||
        b.worldCount - a.worldCount ||
        SOURCE_RANK[a.source] - SOURCE_RANK[b.source] ||
        a.path.localeCompare(b.path)
    );

  const searched = inspected
    .map((entry) => ({
      path: entry.path,
      source: entry.source,
      sourceLabel: entry.sourceLabel,
      exists: entry.exists
    }))
    .sort(
      (a, b) =>
        SOURCE_RANK[a.source] - SOURCE_RANK[b.source] || a.path.localeCompare(b.path)
    );

  return {
    roots,
    searched,
    selected,
    selectedPath: selected?.path || null,
    selectedReason,
    worldsPath,
    worldsPathExists,
    worldCount,
    warnings
  };
}
