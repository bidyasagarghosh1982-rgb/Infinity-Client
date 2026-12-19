import {
  detectBedrock,
  invalidateVersionCache,
  versionFromExecutable,
  type BedrockInstall
} from './bedrock';
import {
  selectBedrockDataRoot,
  type BedrockDataRootCandidate,
  type BedrockDataRootSearch
} from './bedrockpaths';

export type BedrockVersionSource = 'package' | 'file' | 'unknown';

export interface BedrockProbeInstall {
  kind: BedrockInstall['kind'];
  label: string;
  packageFamilyName?: string;
  installPath?: string;
  executablePath?: string;
  dataPath?: string;
  version: string | null;
  versionSource: BedrockVersionSource;
  aumids?: string[];
}

export interface BedrockProbe {
  platform: string;
  checkedAt: number;
  found: boolean;
  installs: BedrockProbeInstall[];
  primary: BedrockProbeInstall | null;
  version: string | null;
  versionSource: BedrockVersionSource;
  dataRoots: BedrockDataRootCandidate[];
  searched: BedrockDataRootSearch[];
  selectedDataRoot: string | null;
  selectedReason: string;
  worldsPath: string | null;
  worldsPathExists: boolean;
  worldCount: number;
  warnings: string[];
  notes: string[];
  launch: {
    aumid: string | null;
    executablePath: string | null;
    protocol: boolean;
  };
}

function normalizeSource(
  install: BedrockInstall,
  version: string | null
): BedrockVersionSource {
  if (install.versionSource) return install.versionSource;
  if (!version) return 'unknown';
  return install.kind === 'standalone' ? 'file' : 'package';
}

/**
 * Read-only Phase 0 probe: discovers installed Bedrock copies, resolves their
 * real version where Windows reports one, and finds the com.mojang root that
 * actually contains worlds. It does not install, edit or delete anything.
 */
export async function probeBedrock(options: { force?: boolean } = {}): Promise<BedrockProbe> {
  if (options.force) invalidateVersionCache();

  const detected = await detectBedrock({ force: options.force === true });

  const installs: BedrockProbeInstall[] = await Promise.all(
    detected.installs.map(async (install) => {
      let version = install.version || null;
      let versionSource = normalizeSource(install, version);

      if (!version && install.executablePath) {
        version = (await versionFromExecutable(install.executablePath)) || null;
        versionSource = version ? 'file' : 'unknown';
      }

      return {
        kind: install.kind,
        label: install.label,
        packageFamilyName: install.packageFamilyName,
        installPath: install.installPath,
        executablePath: install.executablePath,
        dataPath: install.dataPath,
        version,
        versionSource,
        aumids: install.aumids
      };
    })
  );

  const selection = selectBedrockDataRoot(installs);
  const primary = installs[0] || null;
  const version = primary?.version || detected.version || null;
  const versionSource: BedrockVersionSource = primary?.versionSource || 'unknown';

  const warnings = Array.from(new Set(selection.warnings));
  if (!detected.found) {
    warnings.unshift('No Minecraft Bedrock installation was found.');
  }
  if (primary && !primary.version) {
    warnings.push('A Bedrock installation was found, but Windows did not report a version for it.');
  }
  if (primary?.kind === 'standalone' && primary.versionSource === 'file') {
    warnings.push('The standalone version was read from the executable file metadata.');
  }

  return {
    platform: process.platform,
    checkedAt: Date.now(),
    found: detected.found,
    installs,
    primary,
    version,
    versionSource,
    dataRoots: selection.roots,
    searched: selection.searched,
    selectedDataRoot: selection.selectedPath,
    selectedReason: selection.selectedReason,
    worldsPath: selection.worldsPath,
    worldsPathExists: selection.worldsPathExists,
    worldCount: selection.worldCount,
    warnings,
    notes: [detected.note, detected.trialNote].filter(Boolean),
    launch: {
      aumid: primary?.aumids?.[0] || null,
      executablePath: primary?.executablePath || null,
      protocol: process.platform === 'win32'
    }
  };
}
