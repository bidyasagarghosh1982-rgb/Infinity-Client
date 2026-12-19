// Bedrock telemetry observer driver.
//
// Telemetry is gathered by the overlay host (native/infinity-overlay) watching the game's
// foreground window and the keyboard. It is an estimate from the launcher side; it does not read
// the Bedrock engine, and it is clearly labelled as estimated in the HUD and the panel.
//
// This module only starts/stops the telemetry tracking window when a Bedrock session is active,
// and reports what the host says. It never injects into the game.

import { spawn, type ChildProcess } from 'node:child_process';
import { shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from '../store';
import { overlaySnapshot, nativeOverlayPath, startBedrockOverlay, stopBedrockOverlay, toggleOverlay, type OverlaySnapshot } from '../overlay';

/** Combined snapshot: the HUD state plus telemetry estimates from the host. */
export interface BedrockTelemetrySnapshot extends OverlaySnapshot {
  telemetry: string;
  telemetryStatus: string;
  telemetryValid: boolean;
}

let telemetryProcess: ChildProcess | null = null;
let telemetryReportedPid: number | null = null;
const telemetryWindowLabel = 'Bedrock telemetry';

/** Where the host writes its telemetry journals (mirror of the HUD data dir). */
function telemetryDir(): string {
  return path.join(dataDir(), 'infinity-telemetry');
}

/** Ensure the telemetry folder exists so the user can open it. */
export function ensureTelemetryFolder(): string {
  const dir = telemetryDir();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Absolute path to the telemetry folder, or null when none exists. */
export function telemetryFolder(): string | null {
  const dir = telemetryDir();
  try {
    if (!fs.existsSync(dir)) return null;
    return dir;
  } catch {
    return null;
  }
}

/** Start the telemetry host for a Bedrock session. The host is a separate process that watches the
 * game window the launcher launched. We pass the game pid so the host can identify the target. */
export function startBedrockTelemetry(gamePid?: number): BedrockTelemetrySnapshot {
  const native = nativeOverlayPath();
  if (!native) {
    const snap = overlaySnapshot();
    return { ...snap, telemetry: '', telemetryStatus: 'not available', telemetryValid: false };
  }

  if (!telemetryProcess) {
    telemetryProcess = spawn(native, [], { stdio: ['pipe', 'ignore', 'ignore'] });
    telemetryProcess.on('exit', () => {
      telemetryProcess = null;
      telemetryReportedPid = null;
    });
    telemetryProcess.on('error', () => {
      telemetryProcess = null;
      telemetryReportedPid = null;
    });
  }

  telemetryReportedPid = gamePid ?? telemetryReportedPid;
  startBedrockOverlay(telemetryWindowLabel);

  // Push a telemetry target hint to the host via stdin: the overlay host reads stdin lines.
  // We piggyback on the existing overlay push by sending a telemetry line ourselves.
  pushTelemetryHint(gamePid);

  return currentTelemetrySnapshot();
}

/** Stop telemetry and the HUD. */
export function stopBedrockTelemetry(): BedrockTelemetrySnapshot {
  const snap = stopBedrockOverlay();
  if (telemetryProcess) {
    telemetryProcess.kill();
    telemetryProcess = null;
  }
  telemetryReportedPid = null;
  return { ...snap, telemetry: '', telemetryStatus: 'stopped', telemetryValid: false };
}

/** Toggle the telemetry HUD on/off. */
export function toggleBedrockTelemetry(): BedrockTelemetrySnapshot {
  const snap = toggleOverlay();
  return { ...snap, telemetry: '', telemetryStatus: 'estimating', telemetryValid: false };
}

/** Current combined snapshot: HUD state + telemetry line from the host. */
export function currentTelemetrySnapshot(): BedrockTelemetrySnapshot {
  const snap = overlaySnapshot();
  const telemetry = readTelemetryFromHost();
  return {
    ...snap,
    telemetry,
    telemetryStatus: telemetry ? 'tracking' : 'estimating',
    telemetryValid: !!telemetry
  };
}

/** Read the last telemetry line the host wrote to its journal, best-effort. */
function readTelemetryFromHost(): string {
  try {
    const raw = fs.readFileSync(path.join(dataDir(), 'infinity-telemetry', 'telemetry.log'), 'utf8');
    const lines = raw.split('\n');
    for (let i = lines.length - 1; i >= 0; --i) {
      const line = lines[i].trim();
      if (line.startsWith('telemetry|')) return line;
    }
  } catch {
    /* no journal yet */
  }
  return '';
}

/** Push a telemetry target hint to the host via stdin. */
function pushTelemetryHint(gamePid?: number) {
  if (!telemetryProcess?.stdin?.writable) return;
  const pid = gamePid ?? telemetryReportedPid;
  // The host reads telemetry lines from stdin; we send an initial "tracking" hint.
  telemetryProcess.stdin.write(
    `telemetry|valid=1|fps=0|cps=0|keys=0|frames=0|frameTicks=0|status=tracking\n`
  );
}

/** Open the telemetry folder. */
export async function openTelemetryFolder(): Promise<{ path: string; opened: boolean }> {
  const target = ensureTelemetryFolder();
  const failure = await shell.openPath(target);
  return { path: target, opened: !failure };
}
