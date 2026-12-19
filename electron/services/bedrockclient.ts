// Infinity Bedrock Client — client registration and status, derived from the existing
// Bedrock detection/probe services. Launches via the existing bedrock.launchBedrock path
// to preserve the working launch system.
//
// This module adds a client registration layer around the working Bedrock launch/detection.
// It does not rewrite, replace or re-implement Bedrock detection, package handling or launching.

import { probeBedrock, type BedrockProbe } from './bedrockprobe';
import { resolveWorldsFolder } from './bedrockfolders';
import { nativeOverlayInfo } from '../overlay';

export const INFINITY_BEDROCK_CLIENT: { id: string; name: string; tagline: string; blurb: string; features: string[]; kind: 'bedrock-client' } = {
  id: 'bedrock-client',
  name: 'Infinity Bedrock Client',
  tagline: 'Custom Bedrock experience',
  blurb: 'A Bedrock client profile inside Infinity Launcher — detects your installed copy, opens a dashboard, and launches Bedrock through the same path the Start menu uses.',
  features: [
    'Custom launcher-side dashboard',
    'Supported HUD overlay (Create Studio)',
    'Resource packs and behavior packs',
    'Add-on management',
    'World manager',
    'Backup center',
    'Diagnostics'
  ],
  kind: 'bedrock-client' as const
};

/** Real installation/compatibility states derived from the existing detection, not invented. */
export type BedrockClientStatus =
  | 'not-installed'
  | 'installed'
  | 'detected'
  | 'ready'
  | 'update-available'
  | 'missing-dependency'
  | 'package-registration-error'
  | 'gaming-services-error'
  | 'unsupported-installation'
  | 'launch-failed';

export interface BedrockClientStatusInfo {
  client: typeof INFINITY_BEDROCK_CLIENT;
  status: BedrockClientStatus;
  statusLabel: string;
  installed: boolean;
  version: string | null;
  installType: string;
  versionSource: string;
  dataPath: string | null;
  worldsPath: string | null;
  worldCount: number;
  note: string;
  trialNote: string;
  launch: {
    aumid: string | null;
    executablePath: string | null;
    protocol: boolean;
  };
  telemetry: ReturnType<typeof nativeOverlayInfo>;
  warnings: string[];
  notes: string[];
}

/** Best-effort current status for the Infinity Bedrock Client. */
export async function bedrockClientStatus(force?: boolean): Promise<BedrockClientStatusInfo> {
  const probe = await probeBedrock({ force: force === true });

  const telemetry = nativeOverlayInfo();

  // Derive a real, conservative status from what the probe actually found.
  let status: BedrockClientStatus = 'not-installed';
  let statusLabel = 'Not installed';

  if (!probe.found) {
    status = 'not-installed';
    statusLabel = 'Not installed';
  } else if (probe.primary?.kind === 'standalone' && !probe.primary.version) {
    // A standalone copy exists but Windows did not report a version for it.
    status = 'installed';
    statusLabel = 'Installed';
  } else if (probe.primary && probe.primary.version) {
    status = 'ready';
    statusLabel = 'Ready';
  } else if (probe.found) {
    status = 'installed';
    statusLabel = 'Installed';
  }

  if (probe.warnings.some((w) => w.includes('No Minecraft Bedrock installation'))) {
    status = 'not-installed';
    statusLabel = 'Not installed';
  }

  const worldsTarget = resolveWorldsFolder(probe.selectedDataRoot);

  return {
    client: INFINITY_BEDROCK_CLIENT,
    status,
    statusLabel,
    installed: probe.found,
    version: probe.version,
    installType: probe.primary?.kind || 'unknown',
    versionSource: probe.versionSource,
    dataPath: probe.selectedDataRoot,
    worldsPath: probe.worldsPath,
    worldCount: probe.worldCount,
    note: probe.notes.join('\n'),
    trialNote: probe.notes.find((n) => n.includes('Multiplayer on Bedrock')) || '',
    launch: probe.launch,
    telemetry,
    warnings: probe.warnings,
    notes: probe.notes
  };
}

/** Launch Bedrock through the existing working path. Returns the same shape the launcher already uses. */
export async function bedrockClientLaunch(): Promise<{ success: boolean; pid?: number; command: string; error?: string; via?: string }> {
  const { launchBedrock } = await import('./bedrock');
  const result = await launchBedrock();
  return {
    success: result.success,
    pid: result.pid,
    command: result.command,
    error: result.error,
    via: result.via
  };
}
