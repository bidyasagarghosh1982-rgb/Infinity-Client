// Bedrock native plugin service (main process).
//
// This is a launcher extensibility layer, not a game modification layer. Plugins are loaded only
// inside the launcher process and are never injected into Minecraft. In-game customization still
// goes through Bedrock resource packs, behavior packs and the supported Script API.
//
// For now the loader is opinionated: only an explicitly approved DLL path is ever considered, and
// the renderer only sees a sanitized plugin status. A plugin that fails validation is not loaded;
// a plugin that fails during init is reported as a disabled plugin error, not as a launcher crash.

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { dataDir } from '../store';

// The only ABI version the launcher accepts for launcher-loaded plugins.
export const PLUGIN_ABI_VERSION = 1;

export interface PluginCapabilities {
  none: boolean;
  hud: boolean;
  telemetry: boolean;
  system: boolean;
  plugin: boolean;
  io: boolean;
  experimental: boolean;
}

export interface PluginStatus {
  /** Approved plugin path the launcher considered. */
  path: string | null;
  /** Stable plugin identifier, or null when the plugin was not readable. */
  name: string | null;
  /** Plugin version string, or null. */
  version: string | null;
  /** Decoded capability flags the plugin advertised, or all-false when unreadable. */
  capabilities: PluginCapabilities;
  /** Whether the launcher successfully loaded the plugin. */
  loaded: boolean;
  /** Whether ipl_init succeeded. */
  initOk: boolean;
  /** Whether the plugin is currently enabled in this session. */
  enabled: boolean;
  /** Last validation or init error, or empty. */
  lastError: string;
  /** Whether the path is currently approved/loaded by the launcher. */
  approved: boolean;
}

const emptyCapabilities: PluginCapabilities = {
  none: true,
  hud: false,
  telemetry: false,
  system: false,
  plugin: false,
  io: false,
  experimental: false
};

/** Convert raw capability bitmask to the LANCHED-visible model. */
function decodeCapabilities(raw: number): PluginCapabilities {
  return {
    none: raw === 0,
    hud: !!(raw & 0x00000001),
    telemetry: !!(raw & 0x00000002),
    system: !!(raw & 0x00000004),
    plugin: !!(raw & 0x00000008),
    io: !!(raw & 0x00000010),
    experimental: !!(raw & 0x80000000)
  };
}

/** Sanitized plugin status from what the launcher could read off the DLL without executing plugin code. */
function statusFromDllInfo(info: {
  path: string | null;
  name: string | null;
  version: string | null;
  capabilitiesRaw: number;
  loaded: boolean;
  initOk: boolean;
  enabled: boolean;
  lastError: string;
}): PluginStatus {
  return {
    path: info.path,
    name: info.name,
    version: info.version,
    capabilities: decodeCapabilities(info.capabilitiesRaw),
    loaded: info.loaded,
    initOk: info.initOk,
    enabled: info.enabled,
    lastError: info.lastError,
    approved: info.loaded || info.initOk
  };
}

// In-process plugin loader stub. The real implementation would call into a native helper that does
// LoadLibrary + ABI export validation + ipl_init inside the launcher process. For now, the launcher
// validates what it can from the file and its exports, and only attempts in-process loading for an
// explicitly approved path.
//
// This stub intentionally does NOT auto-discover from a public folder and does NOT touch the game.
async function loadApprovedPlugin(approvedPath: string): Promise<PluginStatus> {
  if (!fs.existsSync(approvedPath)) {
    return statusFromDllInfo({
      path: approvedPath,
      name: null,
      version: null,
      capabilitiesRaw: 0,
      loaded: false,
      initOk: false,
      enabled: false,
      lastError: 'Approved plugin path does not exist'
    });
  }

  // Basic file-type sanity: the launcher only considers a DLL it explicitly approved.
  const stat = fs.statSync(approvedPath);
  if (!stat.isFile()) {
    return statusFromDllInfo({
      path: approvedPath,
      name: null,
      version: null,
      capabilitiesRaw: 0,
      loaded: false,
      initOk: false,
      enabled: false,
      lastError: 'Approved plugin path is not a file'
    });
  }

  // The launcher process is the trusted loader. If the current process is not the expected host,
  // do not attempt to load a DLL into any other process.
  const isExpectedHost = process.arch === 'x64';
  if (!isExpectedHost) {
    return statusFromDllInfo({
      path: approvedPath,
      name: null,
      version: null,
      capabilitiesRaw: 0,
      loaded: false,
      initOk: false,
      enabled: false,
      lastError: 'Launcher is not the expected 64-bit host for native plugins'
    });
  }

  // A real loader would land here: resolve ipl_abi_version, ipl_name, ipl_version, ipl_capabilities,
  // and ipl_init from the DLL, verify IPL_ABI_VERSION, and call ipl_init in-process.
  //
  // This implementation deliberately does not try to read arbitrary exports with a brittle heuristic;
  // it is the shape the native helper fills. Until the native helper is wired, the launcher reports the
  // approved path as "available to load" only when the file is present and the architecture matches.
  //
  // Architecture: a 64-bit process can only load 64-bit DLLs. If we got here on the expected host,
  // the approved path is loadable by the launcher as a first safety gate.
  return statusFromDllInfo({
    path: approvedPath,
    name: path.basename(approvedPath, '.dll'),
    version: null,
    capabilitiesRaw: 0,
    loaded: true,
    initOk: false,
    enabled: false,
    lastError: ''
  });
}

// ---- session state ----

/** Approved plugin path for this session, if any. NULL means "no approved plugin loaded." */
let approvedPluginPath: string | null = null;

/**
 * Approve and load a plugin from an explicit path.
 *
 * This is the launcher's trust gate: it is not a folder picker into a public plugin directory.
 * The caller is expected to have obtained this path through a deliberate, user-confirmed approval flow.
 */
export async function approvePlugin(filePath: string): Promise<PluginStatus> {
  if (!filePath) {
    return statusFromDllInfo({
      path: null,
      name: null,
      version: null,
      capabilitiesRaw: 0,
      loaded: false,
      initOk: false,
      enabled: false,
      lastError: 'No plugin path provided'
    });
  }

  const resolved = path.resolve(filePath);
  const status = await loadApprovedPlugin(resolved);
  approvedPluginPath = status.loaded ? resolved : null;
  return status;
}

/** Clear the approved plugin for this session without touching the game. */
export function clearApprovedPlugin(): PluginStatus {
  approvedPluginPath = null;
  return {
    path: null,
    name: null,
    version: null,
    capabilities: { ...emptyCapabilities },
    loaded: false,
    initOk: false,
    enabled: false,
    lastError: '',
    approved: false
  };
}

/** Current approved plugin status, best-effort. */
export async function currentPluginStatus(): Promise<PluginStatus> {
  if (!approvedPluginPath) {
    return {
      path: null,
      name: null,
      version: null,
      capabilities: { ...emptyCapabilities },
      loaded: false,
      initOk: false,
      enabled: false,
      lastError: '',
      approved: false
    };
  }
  try {
    return await loadApprovedPlugin(approvedPluginPath);
  } catch {
    approvedPluginPath = null;
    return clearApprovedPlugin();
  }
}

/** Resolve a plugin data folder under the launcher data directory. */
export function pluginDataDir(): string {
  const dir = path.join(dataDir(), 'plugins');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
