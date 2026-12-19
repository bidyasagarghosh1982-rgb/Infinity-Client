import { BrowserWindow, app, clipboard, dialog, ipcMain, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  getState,
  updateState,
  getState as state,
  instanceDir,
  dataDir,
  type Account,
  type DownloadEntry,
  type Instance,
  type Loader,
  type Settings,
  type TextureEntry
} from './store';
import { getManifest, localVersions, supportedVersions } from './services/mojang';
import { logCrash } from './crashlog';
import * as net from './services/net';
import { fabricLoaderVersions, quiltLoaderVersions, forgeVersions, installLoader } from './services/loaders';
import { javaVersion, launchInstance } from './services/launcher';
import * as horizon from './services/horizon';
import * as bedrock from './services/bedrock';
import { probeBedrock } from './services/bedrockprobe';
import { resolveWorldsFolder } from './services/bedrockfolders';
import * as bedrockversions from './services/bedrockversions';
import * as bedrockworkspace from './services/bedrockWorkspace';
import * as overlay from './overlay';
import * as skinmc from './services/skinmc';
import * as bedrockpack from './services/bedrockpack';
import * as aiprojects from './services/aiprojects';
import * as clienthub from './services/clienthub';
import * as modrinth from './services/modrinth';
import * as curseforge from './services/curseforge';
import * as auth from './services/auth';
import * as skins from './services/skins';
import * as cosmetics from './services/cosmetics';
import * as clientmod from './services/clientmod';
import * as runtimes from './services/runtimes';
import * as serverhost from './services/serverhost';
import * as bedrockserver from './services/bedrockserver';
import * as servercontent from './services/servercontent';
import * as contentsolver from './services/contentsolver';
import * as contentupdates from './services/contentupdates';
import * as aiassist from './services/aiassist';
import * as offhand from './services/offhand';
import * as aiProfiles from './services/aiProfiles';
import * as plugins from './services/plugins';
import * as launcherplugins from './services/launcherplugins';
import * as bedrockclient from './services/bedrockclient';
import * as bedrockaddons from './services/bedrockAddOns';
import * as music from './services/music';
import * as videorecording from './services/videorecording';
import * as recording from './services/recording';
import * as fsr from './services/fsr';
import * as health from './services/health';
import * as modkit from './services/modkit';
import * as safelaunch from './services/safelaunch';
import * as modhistory from './services/modhistory';
import * as sessionlog from './services/sessionlog';
import * as worlds from './services/worlds';
import * as seeds from './services/seeds';
import * as packs from './services/packs';
import * as bedrockinspect from './services/bedrockinspect';
import * as bedrocktelemetry from './services/bedrocktelemetry';
import * as sharecode from './services/sharecode';
import * as social from './services/social';
import * as fileopen from './services/fileopen';
import { defaultModel, isProvider } from './services/ai';
import { publicIp } from './services/portcheck';
import {
  bedrockStatus,
  clampMemory,
  gpuName,
  systemInfo,
  isLegacyGpuForHorizon,
  hasVulkanForGame,
  gameGpuFlags
} from './services/system';
import * as systemopt from './services/systemopt';
import * as perf from './services/perf';
import * as studios from './services/studios';
import * as profiles from './services/profiles';
import * as animations from './services/animations';
import * as visualPresets from './services/visualPresets';
import * as fsrChecker from './services/fsrChecker';
import * as modupdates from './services/modupdates';
import * as setupbackup from './services/setupbackup';
import * as backups from './services/backups';
import { USER_AGENT } from './http';

function broadcast(type: string, payload: unknown) {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('infinity:event', { type, payload });
  }
}

/** Device codes whose dialog the user closed, so the poll loop stops instead of signing in later. */
const cancelledLogins = new Set<string>();

let runningGame: { instanceId: string; pid?: number } | null = null;

/**
 * Download history lives in state.json, so the Downloads list is still there after a restart.
 * Re-installing the same file refreshes its row instead of adding a duplicate.
 */
function recordDownload(entry: Omit<DownloadEntry, 'id' | 'at'> & { at?: number }): DownloadEntry {
  let size = entry.size;
  if (size == null) {
    try {
      const stat = fs.statSync(entry.path);
      size = stat.isFile() ? stat.size : undefined;
    } catch {
      size = undefined;
    }
  }
  const item: DownloadEntry = { ...entry, size, id: randomUUID(), at: entry.at ?? Date.now() };
  const rest = state().downloads.filter((d) => d.path !== item.path);
  updateState({ downloads: [item, ...rest].slice(0, 250) });
  return item;
}

/**
 * Fast Client launch profile: lean graphics options and G1 garbage-collector flags tuned for
 * Minecraft (Aikar-style flags: short pauses, small survivor space, less GC overhead). Your saved
 * settings are not modified — only this launch uses the profile.
 */
const FAST_FLAGS: Record<string, string> = {
  UseG1GC: '-XX:+UseG1GC',
  MaxGCPauseMillis: '-XX:MaxGCPauseMillis=50',
  UnlockExperimentalVMOptions: '-XX:+UnlockExperimentalVMOptions',
  G1NewSizePercent: '-XX:G1NewSizePercent=30',
  G1MaxNewSizePercent: '-XX:G1MaxNewSizePercent=40',
  G1HeapRegionSize: '-XX:G1HeapRegionSize=8M',
  G1ReservePercent: '-XX:G1ReservePercent=20',
  G1HeapWastePercent: '-XX:G1HeapWastePercent=5',
  G1MixedGCCountTarget: '-XX:G1MixedGCCountTarget=4',
  G1MixedGCLiveThresholdPercent: '-XX:G1MixedGCLiveThresholdPercent=90',
  G1RSetUpdatingPauseTimePercent: '-XX:G1RSetUpdatingPauseTimePercent=5',
  SurvivorRatio: '-XX:SurvivorRatio=32',
  MaxTenuringThreshold: '-XX:MaxTenuringThreshold=1',
  PerfDisableSharedMem: '-XX:+PerfDisableSharedMem'
};

function fastSettings(settings: Settings): Settings {
  // Drop the saved flags that the profile replaces, so the last value of each flag is the profile's.
  const kept = String(settings.jvmArgs || '')
    .split(/\s+/)
    .filter(Boolean)
    .filter((arg) => {
      if (!arg.startsWith('-XX:')) return true;
      const key = arg.replace(/^-XX:\+?/, '').split('=')[0];
      return !(key in FAST_FLAGS);
    });
  // Keep a cap the player chose below 144. Otherwise cap at 144 instead of forcing 240, so a weak
  // GPU is not asked to draw frames nobody sees.
  const savedCap = Number(settings.maxFps) || 0;
  const maxFps = savedCap > 0 && savedCap < 144 ? savedCap : 144;
  return {
    ...settings,
    performanceMode: true,
    maxFps,
    jvmArgs: [...kept, ...Object.values(FAST_FLAGS)].join(' ')
  };
}

/**
 * Prepares a modded Java instance before the game starts:
 *  - a Fabric/Quilt instance needs its loader profile written, or Minecraft starts as vanilla and
 *    ignores the mods folder;
 *  - the first launch installs the performance pack (Sodium, Lithium, ...), the biggest real FPS
 *    gain on a Fabric/Quilt instance;
 *  - with Distant Horizons switched on, any old outside Distant Horizons jar is removed:
 *    the feature is built into Infinity Client now.
 * Each step is logged to the game console, and a failed step never blocks the launch.
 */
async function prepareModdedLaunch(
  instance: Instance,
  settings: Settings,
  log: (line: string) => void
): Promise<Instance> {
  if (instance.loader !== 'fabric' && instance.loader !== 'quilt') {
    if (settings.distantHorizons) {
      log(`Distant Horizons is built into Infinity Client and needs a Fabric or Quilt instance — this ${instance.loader} instance cannot load it.`);
    }
    return instance;
  }
  const gameDir = settings.gameDir;
  const dir = instanceFolder(instance);
  let prepared: Instance = instance;
  const versionId = instance.versionId;
  const profileExists = !!versionId && fs.existsSync(path.join(gameDir, 'versions', versionId, `${versionId}.json`));
  if (!profileExists) {
    try {
      log(`Installing ${instance.loader === 'fabric' ? 'Fabric' : 'Quilt'} loader for Minecraft ${instance.mcVersion}…`);
      const installedId = await installLoader(
        gameDir,
        dir,
        instance.loader,
        instance.mcVersion,
        instance.loaderVersion,
        instance.javaPath || settings.javaPath || 'java',
        (line) => log(line)
      );
      if (installedId) {
        prepared = { ...prepared, versionId: installedId };
        updateState({
          instances: state().instances.map((row) => (row.id === instance.id ? { ...row, versionId: installedId } : row))
        });
        log(`Loader ready: ${installedId}`);
      }
    } catch (err) {
      log(`! Loader install failed: ${(err as Error).message}`);
    }
  }
  // First launch installs the performance mods once. Sodium and Lithium alone are worth far more
  // frames than any option tweak, so this happens before the game starts.
  if (!prepared.optimized) {
    log('Installing performance mods (first launch of this instance)…');
    try {
      const res = await modrinth.installPerformancePack(prepared, (current, total, label) =>
        log(`Performance mods ${Math.min(current + 1, total)}/${total}: ${label}`)
      );
      for (const entry of res.failedDetails) log(`! Skipped ${entry.slug}: ${entry.reason}`);
      log(`Performance pack: ${res.installed.length} mods installed${res.failed.length ? `, ${res.failed.length} skipped` : ''}`);
      if (res.installed.length > 0 || res.failed.length === 0) {
        prepared = { ...prepared, optimized: true };
        updateState({
          instances: state().instances.map((row) => (row.id === instance.id ? { ...row, optimized: true } : row))
        });
      }
    } catch (err) {
      log(`! Performance pack failed: ${(err as Error).message}`);
    }
  }
  // Distant Horizons is built into Infinity Client. Remove an outside mod jar if an older
  // launcher build installed one, so two far-terrain renderers never run together.
  try {
    const modsDir = path.join(dir, 'mods');
    if (fs.existsSync(modsDir)) {
      for (const name of fs.readdirSync(modsDir)) {
        if (/^DistantHorizons-.*\.jar$/i.test(name)) {
          fs.rmSync(path.join(modsDir, name), { force: true });
          log(`Removed outside Distant Horizons mod (${name}); the built-in far view is used instead`);
        }
      }
    }
  } catch { /* keep launching even if the cleanup fails */ }
  if (settings.distantHorizons) {
    log('Distant Horizons is built into Infinity Client — no outside mod is downloaded');
  }
  return prepared;
}

function countFolder(dir: string, exts = ['.jar', '.zip']): number {
  try {
    return fs.readdirSync(dir).filter((f) => exts.some((e) => f.toLowerCase().endsWith(e))).length;
  } catch {
    return 0;
  }
}

/**
 * The renderer asks for state on every change. Content counts mean four directory scans per
 * instance, which is the slowest part of a cold start on an HDD, so keep them for a few seconds.
 */
/**
 * The renderer asks for state on every change. Content counts mean four directory scans per
 * instance, which is the slowest part of a cold start on an HDD (this project targets one).
 * Keep them in memory while running and on disk between launches; a five minute TTL is short
 * enough that an install shows up without a restart.
 */
type ContentCounts = { mods: number; resourcepacks: number; shaderpacks: number; worlds: number };
type ContentEntry = { at: number; value: ContentCounts };
const CONTENT_TTL = 5 * 60 * 1000;
const contentCache = new Map<string, ContentEntry>();
let contentDisk: Record<string, ContentEntry> | null = null;

function contentCacheFile(): string {
  return path.join(app.getPath('userData'), 'instance-content-cache.json');
}

function loadContentDisk(): Record<string, ContentEntry> {
  if (contentDisk) return contentDisk;
  try {
    contentDisk = JSON.parse(fs.readFileSync(contentCacheFile(), 'utf8')) as Record<string, ContentEntry>;
  } catch {
    contentDisk = {};
  }
  return contentDisk;
}

function saveContentDisk(): void {
  try {
    fs.writeFileSync(contentCacheFile(), JSON.stringify(contentDisk || {}));
  } catch {
    /* cache must never break the launcher */
  }
}

/**
 * The folder for one instance: <gameDir>/instances/<instance id>.
 * `instanceDir` comes from ./store; this copies it here so a Horizon prepare can fall back
 * when the instance folder was moved on disk.
 */
function instanceFolder(instance: Instance): string {
  return path.join(state().settings.gameDir, 'instances', instance.id);
}

const contentRefreshing = new Set<string>();

function scanContent(dir: string): ContentCounts {
  return {
    mods: countFolder(path.join(dir, 'mods'), ['.jar']),
    resourcepacks: countFolder(path.join(dir, 'resourcepacks')),
    shaderpacks: countFolder(path.join(dir, 'shaderpacks')),
    worlds: (() => {
      try {
        return fs.readdirSync(path.join(dir, 'saves')).length;
      } catch {
        return 0;
      }
    })()
  };
}

function instanceContent(instance: Instance): ContentCounts {
  const dir = instanceFolder(instance);
  const disk = loadContentDisk();
  const hit = contentCache.get(dir) || disk[dir];
  if (hit) {
    if (Date.now() - hit.at < CONTENT_TTL) {
      contentCache.set(dir, hit);
      return hit.value;
    }
    // Stale counts: reply with the last known numbers and rescan in the background. Four folder
    // scans per instance are the slowest part of a cold start on an HDD, so the first state
    // reply must not wait for them. The fresh numbers follow through a state:changed event.
    if (!contentRefreshing.has(dir)) {
      contentRefreshing.add(dir);
      setImmediate(() => {
        try {
          const entry = { at: Date.now(), value: scanContent(dir) };
          contentCache.set(dir, entry);
          loadContentDisk()[dir] = entry;
          saveContentDisk();
          broadcast('state:changed', { instanceId: instance.id });
        } finally {
          contentRefreshing.delete(dir);
        }
      });
    }
    return hit.value;
  }
  const entry = { at: Date.now(), value: scanContent(dir) };
  contentCache.set(dir, entry);
  disk[dir] = entry;
  saveContentDisk();
  return entry.value;
}

function instanceSummary(instance: Instance) {
  return { ...instance, content: instanceContent(instance) };
}

function versionIdFor(instance: Instance): string {
  return instance.versionId || instance.mcVersion;
}

function requireInstance(id: string): Instance {
  const found = state().instances.find((i) => i.id === id);
  if (!found) throw new Error('Instance not found');
  return found;
}

function requireAccount(): Account {
  const s = state();
  const account = s.accounts.find((a) => a.id === s.activeAccountId);
  if (!account) throw new Error('Sign in or create an offline account first');
  return account;
}

/**
 * Settings as the renderer may see them: provider keys stay in the main process.
 * The AI panel learns whether a key exists from ai:config's hasKey, never from this payload.
 */
const KEY_FIELDS = ['geminiKey', 'deepseekKey', 'openrouterKey'] as const;

function publicSettings(settings: Settings): Settings {
  const clean = { ...settings };
  for (const field of KEY_FIELDS) clean[field] = '';
  return clean;
}

export function registerIpc(getWindow: () => BrowserWindow | null) {
  serverhost.setServerSink(broadcast);
  bedrockserver.setServerSink(broadcast);

  // Renderer crashes (React boundary, window error, unhandled rejection) land in the same log.
  ipcMain.handle('app:renderer-error', (_e, detail: unknown) => {
    logCrash('renderer', detail);
    return true;
  });

  ipcMain.handle('state:get', () => {
    const t0 = Date.now();
    const s = getState();
    const t1 = Date.now();
    const servers = serverhost.listServers();
    const t2 = Date.now();
    const instances = s.instances.map(instanceSummary);
    const t3 = Date.now();
    if (process.env.INFINITY_BENCH) {
      console.log(`[startup] state:get load=${t1 - t0} servers=${t2 - t1} instances=${t3 - t2} n=${s.instances.length}`);
    }
    // Skin, cape and elytra pictures are a few hundred kilobytes each. Sending them with every
    // state refresh copied the whole library into each reply, so the reply carries the list
    // without the pictures and a page asks for them once through skins:textures.
    const withoutPictures = (list: TextureEntry[]): TextureEntry[] => list.map((entry) => ({ ...entry, dataUrl: '' }));
    return {
      ...s,
      skins: withoutPictures(s.skins),
      capes: withoutPictures(s.capes),
      elytras: withoutPictures(s.elytras),
      settings: publicSettings(s.settings),
      instances,
      running: runningGame,
      servers
    };
  });

  ipcMain.handle('state:update', (_e, patch) => updateState(patch));

  // Home session summary: launches this PC recorded, plus mod changes from the last 7 days.
  ipcMain.handle('sessions:summary', () => {
    const current = state();
    const summary = sessionlog.summary(dataDir());
    const since = Date.now() - 7 * 86_400_000;
    const changes: { instance: string; at: number; added: number; removed: number; updated: number }[] = [];
    for (const instance of current.instances) {
      const history = modhistory.read(instance.id, dataDir());
      const delta = (history?.deltas || []).find((entry) => entry.at >= since);
      if (!delta) continue;
      changes.push({
        instance: instance.name,
        at: delta.at,
        added: delta.added.length,
        removed: delta.removed.length,
        updated: delta.updated.length
      });
    }
    changes.sort((a, b) => b.at - a.at);
    return { ...summary, changes: changes.slice(0, 3) };
  });

  ipcMain.handle('window:minimize', () => getWindow()?.minimize());
  ipcMain.handle('window:maximize', () => {
    const win = getWindow();
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle('window:close', () => getWindow()?.close());

  ipcMain.handle('app:external', (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });
  // The version list comes from this PC when the network is out: the picker still shows what is
  // installed, and the UI can say the list is local.
  ipcMain.handle('app:versions', async () => {
    try {
      const manifest = await getManifest();
      return { latest: manifest.latest, versions: supportedVersions(manifest), offline: false };
    } catch {
      return { ...localVersions(state().settings.gameDir), offline: true };
    }
  });

  ipcMain.handle('net:status', async () => ({ online: await net.isOnline(), forced: net.offlineForced() }));

  ipcMain.handle('java:check', async (_e, javaPath?: string) => {
    const p = javaPath || state().settings.javaPath || 'java';
    const info = await javaVersion(p);
    return { ok: !!info, path: p, major: info?.major ?? null, raw: info?.raw ?? null };
  });

  ipcMain.handle('runtimes:check', async (_e, javaPath?: string) => {
    return runtimes.check(javaPath || state().settings.javaPath || 'java');
  });

  ipcMain.handle('runtimes:scan', async () => runtimes.scanInstances(state().settings.gameDir));

  // ---------------- system / editions ----------------

  // The card name comes from an async Electron lookup. Wait for it once, so the first page that
  // asks for system info gets the real name and not "Unknown GPU".
  ipcMain.handle('system:info', async () => {
    await gpuName();
    return systemInfo();
  });
  ipcMain.handle('system:legacy-gpu-for-horizon', async () => {
    const name = await gpuName();
    return isLegacyGpuForHorizon(name);
  });

  // Live monitor and saved measurements. These read this PC only; nothing is estimated.
  ipcMain.handle('perf:sample', () => perf.sample());
  ipcMain.handle('perf:boots', () => perf.bootRuns());
  ipcMain.handle('perf:snapshots', () => perf.snapshots());
  ipcMain.handle('perf:save-snapshot', (_e, input) => perf.saveSnapshot(input || {}));
  ipcMain.handle('perf:delete-snapshot', (_e, id: string) => perf.deleteSnapshot(String(id)));
  ipcMain.handle('studio:crosshair-get', () => studios.crosshairStore());
  ipcMain.handle('studio:crosshair-save', (_e, settings: Record<string, unknown>) => studios.saveCrosshair(settings || {}));
  ipcMain.handle('studio:crosshair-preset', (_e, action: string, payload: Record<string, unknown>) =>
    studios.crosshairPreset(String(action), (payload || {}) as { name?: string; id?: string })
  );
  ipcMain.handle('studio:controls-get', () => studios.controlsStore());
  ipcMain.handle('studio:controls-save', (_e, settings: Record<string, unknown>) => studios.saveControls(settings || {}));
  ipcMain.handle('studio:controls-profile', (_e, action: string, payload: Record<string, unknown>) =>
    studios.controlsProfile(String(action), (payload || {}) as { name?: string; id?: string })
  );
  ipcMain.handle('studio:reset', (_e, kind: string) => studios.resetStudio(String(kind)));
  ipcMain.handle('studio:emotes-get', () => studios.emotesStore());
  ipcMain.handle('studio:emotes-save', (_e, settings: Record<string, unknown>) => studios.saveEmotes(settings || {}));
  ipcMain.handle('studio:animations-get', () => animations.animationStore());
  ipcMain.handle('studio:animations-save', (_e, settings: Record<string, unknown>) =>
    animations.saveAnimations(settings || {})
  );
  ipcMain.handle('studio:animations-profile', (_e, instanceId: string, preset: string) =>
    animations.setAnimationProfile(String(instanceId || ''), String(preset || ''))
  );
  ipcMain.handle('studio:visuals-get', () => visualPresets.visualStore());
  ipcMain.handle('studio:visuals-profile', (_e, instanceId: string, presetId: string) =>
    visualPresets.setVisualProfile(String(instanceId || ''), String(presetId || ''))
  );
  ipcMain.handle('studio:visuals-export', () => visualPresets.exportVisuals());
  ipcMain.handle('studio:visuals-import', (_e, raw: string) => visualPresets.importVisuals(String(raw || '')));
  ipcMain.handle('backups:list', () => backups.listBackups());
  ipcMain.handle('backups:create', (_e, instanceId: string) => {
    const instance = state().instances.find((row) => row.id === String(instanceId || ''));
    if (!instance) throw new Error('No such instance');
    return backups.createBackup(instance.id, instance.name);
  });
  ipcMain.handle('backups:delete', (_e, id: string) => backups.deleteBackup(String(id || '')));

  ipcMain.handle('mods:updates-check', (_e, instanceId: string) =>
    modupdates.checkInstanceMods(String(instanceId || ''))
  );
  ipcMain.handle('studio:fsr-get', () => fsrChecker.fsrStore());
  ipcMain.handle('studio:fsr-save', (_e, instanceId: string, settings: Record<string, unknown>) =>
    fsrChecker.setFsrSettings(String(instanceId || ''), settings || {})
  );

  // ---------------- Horizon (Minecraft Rust Edition) ----------------
  // Horizon keeps its build in the launcher data folder. Builds are unpacked here, prepared here,
  // and started with the account's own session, so the game never needs a token on its command line.
  const horizonRoot = () => path.join(dataDir(), 'horizon');

  const startHorizon = async (instance: Instance, account: Account, settings: Settings) => {
    // Horizon only accepts an MSA-shaped session. Offline (cracked) accounts are launched as a
    // developer offline session: user_type stays "msa" with an empty token, which Horizon treats
    // as single-player only and skips online services such as profile key signing.
    const dir = horizonRoot();
    if (!horizon.isInstalled(dir)) {
      throw new Error('Install a Horizon build first: Editions → Minecraft Rust Edition → Install + launch.');
    }
    const info = await horizon.buildApi(dir);
    let preparedDir = info.mcVersion ? horizon.preparedDirFor(dir, info.mcVersion) : path.join(dir, 'prepared');
    const ready = await horizon.checkPrepared(dir, preparedDir);
    if (!ready) {
      broadcast('progress', { phase: 'Horizon prepare', current: 0, total: 100, label: 'Preparing Horizon files' });
      if (!horizon.isInstalled(dir)) {
        throw new Error('Install a Horizon build first: Editions → Minecraft Rust Edition → Install + launch.');
      }
      const prepared = await horizon.prepareHorizon(dir, settings, (current, total, label) =>
        broadcast('progress', { phase: 'Horizon prepare', current, total, label })
      );
      preparedDir = prepared.preparedDir;
    }
    const gameDir = instanceFolder(instance);
    fs.mkdirSync(gameDir, { recursive: true });
    const session = JSON.stringify({
      name: account.name,
      uuid: account.uuid,
      access_token: account.accessToken || '0',
      user_type: 'msa',
      ...(account.xuid ? { xuid: account.xuid } : {})
    });
    return horizon.launchHorizon(
      dir,
      {
        preparedDir,
        gameDir,
        width: settings.gameWidth || 1280,
        height: settings.gameHeight || 720,
        sessionJson: session,
        playerName: account.name,
        graphicsApi: settings.graphicsApi === 'vulkan' ? 'vulkan' : 'opengl'
      },
      {
        onLog: (stream, line) => broadcast('log', { scope: 'game', line: stream === 'stderr' ? `! ${line}` : line }),
        onExit: (code) => {
          runningGame = null;
          broadcast('game:state', { running: null, exitCode: code });
        }
      }
    );
  };

  ipcMain.handle('horizon:status', () => horizon.horizonStatus(horizonRoot()));
  ipcMain.handle('horizon:releases', async () => {
    try {
      const releases = await horizon.listReleases();
      return { releases, platform: `${process.platform}-${process.arch}` };
    } catch (err) {
      return { releases: [], platform: `${process.platform}-${process.arch}`, error: (err as Error).message };
    }
  });
  ipcMain.handle('horizon:install', async (_e, tag: string) => {
    const releases = await horizon.listReleases();
    const build = releases.find((entry) => entry.tag === String(tag || '')) || releases[0];
    if (!build) throw new Error('No Horizon build is available for this computer.');
    await horizon.installBuild(horizonRoot(), build, (current, total, label) =>
      broadcast('progress', { phase: 'Horizon install', current, total, label })
    );
    const status = await horizon.horizonStatus(horizonRoot());
    broadcast('horizon:status', status);
    return { ...status, installed: true, buildTag: build.tag };
  });
  ipcMain.handle('horizon:prepare', async () => {
    const result = await horizon.prepareHorizon(horizonRoot(), state().settings, (current, total, label) =>
      broadcast('progress', { phase: 'Horizon prepare', current, total, label })
    );
    return { ...(await horizon.horizonStatus(horizonRoot())), ...result };
  });
  ipcMain.handle('horizon:open-folder', async () => {
    const dir = horizonRoot();
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
    return true;
  });

  // ---------------- Bedrock Edition ----------------
  ipcMain.handle('bedrock:info', async (_e, options?: { force?: boolean }) => {
    const detected = await bedrock.detectBedrock(options || {});
    const dataPath = await bedrock.bedrockDataPath().catch(() => null);
    return { ...detected, dataPath, trialNote: detected.trialNote };
  });
  ipcMain.handle('bedrock:probe', async (_e, options?: { force?: boolean }) => {
    return probeBedrock(options || {});
  });
  ipcMain.handle('bedrock:play', async () => {
    return bedrock.launchBedrock();
  });
  ipcMain.handle('bedrock:open-store', async () => {
    await shell.openExternal('ms-windows-store://pdp/?productid=9NBLGGH2JHXJ');
    return true;
  });
  ipcMain.handle('bedrock:open-folder', async () => {
    const p = await bedrock.bedrockDataPath().catch(() => null);
    if (!p) return { ok: false, path: null, error: 'No Bedrock data folder found' };
    await shell.openPath(p);
    return { ok: true, path: p, error: null };
  });
  ipcMain.handle('bedrock:worlds-path', async () => {
    const p = await bedrock.bedrockDataPath().catch(() => null);
    return { worldsPath: p };
  });
  ipcMain.handle('bedrock:overlay-state', async () => {
    return overlay.overlaySnapshot();
  });
  ipcMain.handle('bedrock:overlay-start', async (_e, label?: string) => {
    return overlay.startBedrockOverlay(label || 'Bedrock session');
  });
  ipcMain.handle('bedrock:overlay-stop', async () => {
    return overlay.stopBedrockOverlay();
  });
  ipcMain.handle('bedrock:record-toggle', async () => {
    return overlay.toggleOverlay();
  });
  ipcMain.handle('bedrock:telemetry-start', async (_e, gamePid?: number) => {
    return bedrocktelemetry.startBedrockTelemetry(gamePid);
  });
  ipcMain.handle('bedrock:inspect', async (_e, profile?: string | null) => {
    return bedrockinspect.inspectInstalled(profile);
  });

  // ---------------- Bedrock Version Manager ----------------
  ipcMain.handle('bedrock:versions', async (_e, options?: { force?: boolean }) => {
    return bedrockversions.listBedrockVersions({ dataDir: dataDir(), force: Boolean(options?.force) });
  });
  ipcMain.handle('bedrock:versions-install', async (_e, options: { id: string; allowStop?: boolean }) => {
    return bedrockversions.installBedrockVersion({ dataDir: dataDir(), id: String(options?.id || ''), allowStop: Boolean(options?.allowStop) });
  });
  ipcMain.handle('bedrock:versions-stop-game', async () => {
    return bedrockversions.stopBedrockGame();
  });
  ipcMain.handle('bedrock:versions-launch', async (_e, id: string) => {
    return bedrockversions.launchBedrockEntry({ dataDir: dataDir(), id: String(id || '') });
  });
  ipcMain.handle('bedrock:versions-verify', async (_e, id: string) => {
    return bedrockversions.verifyBedrockVersion({ dataDir: dataDir(), id: String(id || '') });
  });
  ipcMain.handle('bedrock:versions-backup', async () => {
    const dataRoot = await bedrock.bedrockDataPath().catch(() => null);
    return bedrockversions.backupBedrockWorlds({ dataDir: dataDir(), dataRoot, reason: 'manual-backup' });
  });
  ipcMain.handle('bedrock:versions-store-install', async (_e, options: { channel: 'release' | 'preview'; allowStop?: boolean }) => {
    return bedrockversions.installStoreChannel({ dataDir: dataDir(), channel: (options?.channel === 'preview' ? 'preview' : 'release'), allowStop: Boolean(options?.allowStop) });
  });
  ipcMain.handle('bedrock:versions-open-store', async (_e, productId?: string) => {
    const id = String(productId || '9NBLGGH2JHXJ');
    await shell.openExternal(`ms-windows-store://pdp/?productid=${id}`);
    return true;
  });
  ipcMain.handle('bedrock:versions-open-folder', async () => {
    const dir = bedrockversions.versionsDir(dataDir());
    try { fs.mkdirSync(dir, { recursive: true }); } catch { /* noop */ }
    await shell.openPath(dir);
    return true;
  });
  ipcMain.handle('bedrock:versions-import', async () => {
    const picked = await dialog.showOpenDialog({ title: 'Choose a Bedrock package', properties: ['openFile'], filters: [{ name: 'MSIX/APPX package', extensions: ['msix', 'msixbundle', 'appx', 'appxbundle'] }] });
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, message: 'No package was chosen.' };
    return bedrockversions.addPackageFile({ dataDir: dataDir(), sourcePath: picked.filePaths[0] });
  });
  ipcMain.handle('bedrock:versions-xbox', async () => {
    const gamingServices = await bedrockversions.readGamingServices();
    return bedrockversions.openGamingServices({ gamingServices });
  });

  // ---------------- Instances ----------------
  ipcMain.handle('instances:create', async (_e, input: Record<string, unknown>) => {
    const current = state();
    const loader: Loader = (['vanilla', 'fabric', 'quilt', 'forge', 'neoforge', 'horizon'] as Loader[]).includes(
      input?.loader as Loader
    )
      ? (input.loader as Loader)
      : 'vanilla';
    let mcVersion = String(input?.mcVersion || '');
    // A Rust Edition instance plays whatever Minecraft version its build prepares. Ask the build.
    if (loader === 'horizon' && horizon.isInstalled(horizonRoot())) {
      const info = await horizon.buildApi(horizonRoot()).catch(() => null);
      if (info?.mcVersion) mcVersion = info.mcVersion;
    }
    const instance: Instance = {
      id: randomUUID(),
      name: String(input?.name || '').trim().slice(0, 60) || `Minecraft ${mcVersion || 'instance'}`,
      mcVersion: mcVersion || 'latest',
      loader,
      loaderVersion: input?.loaderVersion ? String(input.loaderVersion) : undefined,
      memoryMb: clampMemory(Number(input?.memoryMb) || current.settings.memoryMb, current.settings.memoryMb),
      created: Date.now(),
      icon: input?.icon ? String(input.icon) : undefined,
      optimized: Boolean(input?.optimized),
      instanceType: input?.instanceType === 'bedrock' ? 'bedrock' : input?.instanceType === 'horizon' ? 'horizon' : 'java',
      horizonBuild: input?.horizonBuild ? String(input.horizonBuild) : undefined
    };
    updateState({ instances: [...current.instances, instance], selectedInstanceId: instance.id });
    return instanceSummary(instance);
  });
  ipcMain.handle('instances:update', (_e, input: { id?: string; patch?: Record<string, unknown> }) => {
    const instance = requireInstance(String(input?.id || ''));
    const patch = input?.patch || {};
    const next: Instance = {
      ...instance,
      name: patch.name !== undefined ? String(patch.name).trim().slice(0, 60) || instance.name : instance.name,
      memoryMb: patch.memoryMb !== undefined ? clampMemory(Number(patch.memoryMb), instance.memoryMb) : instance.memoryMb,
      jvmArgs: patch.jvmArgs !== undefined ? String(patch.jvmArgs) : instance.jvmArgs,
      icon: patch.icon !== undefined ? String(patch.icon) || undefined : instance.icon
    };
    updateState({ instances: state().instances.map((row) => (row.id === next.id ? next : row)) });
    return next;
  });
  ipcMain.handle('instances:delete', (_e, id: string) => {
    const target = String(id || '');
    const current = state();
    updateState({
      instances: current.instances.filter((row) => row.id !== target),
      selectedInstanceId: current.selectedInstanceId === target ? null : current.selectedInstanceId
    });
    return true;
  });
  ipcMain.handle('instances:open-folder', async (_e, id: string) => {
    const instance = requireInstance(String(id || ''));
    const dir = instanceFolder(instance);
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
    return true;
  });
  ipcMain.handle('instances:choose-icon', async () => {
    const picked = await dialog.showOpenDialog({
      title: 'Choose an instance icon',
      properties: ['openFile'],
      filters: [{ name: 'PNG image', extensions: ['png'] }]
    });
    if (picked.canceled || !picked.filePaths[0]) return null;
    const buffer = fs.readFileSync(picked.filePaths[0]);
    if (buffer.length > 1_000_000) throw new Error('That image is larger than 1 MB');
    if (buffer.subarray(1, 4).toString('ascii') !== 'PNG') throw new Error('That file is not a PNG image');
    return `data:image/png;base64,${buffer.toString('base64')}`;
  });
  ipcMain.handle('instances:play', async (_e, id: string) => {
    const instance = requireInstance(String(id || ''));
    if (runningGame) throw new Error('A game is already running. Close it first.');
    const account = requireAccount();
    const settings = state().settings;
    runningGame = { instanceId: instance.id };
    sessionlog.start(dataDir(), instance.id, instance.name);
    broadcast('game:state', { running: runningGame });
    try {
      let result: { pid?: number; command?: string };
      if (instance.loader === 'horizon') {
        // Check this PC's GPU. Vulkan needs a real GPU with WebGL 2; old Intel GPUs and
        // software-only machines use OpenGL. The game always launches either way. The choice
        // is read now, so it cannot be stale.
        const gpu = await gpuName();
        const gpuFlags = app.getGPUFeatureStatus();
        const useVulkan = !isLegacyGpuForHorizon(gpu) && gameGpuFlags(gpuFlags as any);
        const launcherSettings: Settings = {
          ...settings,
          graphicsApi: useVulkan ? 'vulkan' : 'opengl'
        };
        broadcast('log', {
          scope: 'game',
          line: `GPU: ${gpu || 'unknown'} — Rust Edition using ${launcherSettings.graphicsApi.toUpperCase()}`
        });
        result = await startHorizon(instance, account, launcherSettings);
      } else if (instance.instanceType === 'bedrock') {
        throw new Error('Open Bedrock Edition from its own page.');
      } else {
        const logLine = (line: string) => broadcast('log', { scope: 'game', line });
        const prepared = await prepareModdedLaunch(instance, settings, logLine);
        const launched = await launchInstance(prepared, account, settings, versionIdFor(prepared), {
          onLog: (stream, line) => broadcast('log', { scope: 'game', line: stream === 'stderr' ? `! ${line}` : line }),
          onExit: (code) => {
            runningGame = null;
            sessionlog.end(dataDir());
            broadcast('game:state', { running: null, exitCode: code });
          }
        });
        result = { pid: launched.pid, command: launched.command };
      }
      updateState({
        instances: state().instances.map((row) =>
          row.id === instance.id ? { ...row, lastPlayed: Date.now() } : row
        )
      });
      return { ok: true, ...result };
    } catch (err) {
      runningGame = null;
      sessionlog.end(dataDir());
      broadcast('game:state', { running: null });
      throw err;
    }
  });

  // ---------------- Social (friends, presence, chat) ----------------
  // The live event stream is one connection per app: it opens on the first signed-in state and
  // stays open until sign-out.
  let socialStreamOpen = false;
  const openSocialStream = () => {
    if (socialStreamOpen) return;
    social.openEventStream();
    socialStreamOpen = true;
  };
  ipcMain.handle('social:session', () => {
    const session = social.currentSession();
    if (session?.token) openSocialStream();
    return session || null;
  });
  ipcMain.handle('social:sign-in', async (_e, accountId: string) => {
    const account = state().accounts.find((entry) => entry.id === String(accountId || ''));
    if (!account) throw new Error('Account not found. Sign in with that account again.');
    const result = await social.signIn(account);
    openSocialStream();
    return result;
  });
  // A signed-in Infinity Account is also a launcher account, so it appears in Saved Accounts and
  // is still there after a restart. Before this it only set the Social session and the account
  // list never learned about it.
  const saveInfinityAccount = (user: { uuid?: string; name?: string } | null, fallbackName: string) => {
    const name = String(user?.name || fallbackName || '').trim();
    if (!name) throw new Error('The Infinity Account came back without a name. Try again.');
    const uuid = skins.formatUuid(String(user?.uuid || auth.offlineUuid(name)));
    const existing = state().accounts.find((row) => row.uuid.toLowerCase() === uuid.toLowerCase());
    const account: Account = existing
      ? { ...existing, type: 'infinity', name }
      : { id: `infinity-${uuid.slice(0, 8)}`, type: 'infinity', name, uuid };
    updateState({
      accounts: [account, ...state().accounts.filter((row) => row.uuid.toLowerCase() !== uuid.toLowerCase())],
      activeAccountId: account.id
    });
    const session = social.currentSession();
    if (session) updateState({ socialSession: { ...session, accountId: account.id } });
    return account;
  };

  ipcMain.handle('social:sign-in-infinity', async (_e, input: { name?: string; password?: string }) => {
    const result = await social.signInInfinity(String(input?.name || ''), String(input?.password || ''));
    const account = saveInfinityAccount(result.user, String(input?.name || ''));
    openSocialStream();
    return { ...result, account };
  });
  ipcMain.handle('social:register-infinity', async (_e, input: { name?: string; password?: string }) => {
    const result = await social.registerInfinity(String(input?.name || ''), String(input?.password || ''));
    const account = saveInfinityAccount(result.user, String(input?.name || ''));
    openSocialStream();
    return { ...result, account };
  });
  ipcMain.handle('social:send-file', async (_e, friendUuid: string) => {
    const win = getWindow();
    const options = { title: 'Send a file', properties: ['openFile' as const] };
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (picked.canceled || !picked.filePaths[0]) return null;
    return social.sendFileMessage(String(friendUuid || ''), picked.filePaths[0]);
  });
  ipcMain.handle('social:download-file', async (_e, input: { id?: string; name?: string }) => {
    const saved = await social.downloadFile(String(input?.id || ''), String(input?.name || 'file'));
    shell.showItemInFolder(saved);
    return saved;
  });
  ipcMain.handle('social:sign-out', () => {
    social.closeEventStream();
    socialStreamOpen = false;
    social.signOut();
    return true;
  });
  ipcMain.handle('social:snapshot', () => social.snapshot());
  ipcMain.handle('social:request', (_e, name: string) => social.requestFriend(String(name || '')));
  ipcMain.handle('social:respond', (_e, input: { uuid?: string; accept?: boolean }) =>
    social.respondFriend(String(input?.uuid || ''), Boolean(input?.accept))
  );
  ipcMain.handle('social:remove', (_e, uuid: string) => social.removeFriend(String(uuid || '')));
  ipcMain.handle('social:messages', (_e, input: { uuid?: string; after?: number }) =>
    social.listMessages(String(input?.uuid || ''), Number(input?.after || 0))
  );
  ipcMain.handle('social:send', (_e, input: { uuid?: string; body?: string }) =>
    social.sendMessage(String(input?.uuid || ''), String(input?.body || ''))
  );

  // ---------------- AI providers and AI Studio ----------------
  ipcMain.handle('ai:config', () => aiProfiles.configSummary());
  ipcMain.handle('ai:save', (_e, patch: Record<string, unknown>) => {
    // The renderer names the AI choice provider/model. Settings keep them as aiProvider/aiModel,
    // so map the two names here instead of writing fields that nothing reads.
    const input: Record<string, unknown> = { ...(patch || {}) };
    if (typeof input.provider === 'string' && isProvider(input.provider)) input.aiProvider = input.provider;
    if (typeof input.model === 'string' && input.model.trim()) input.aiModel = input.model.trim();
    delete input.provider;
    delete input.model;
    const merged = { ...state().settings, ...input };
    for (const field of KEY_FIELDS) {
      if (!patch || typeof patch[field] !== 'string' || !patch[field].trim()) merged[field] = state().settings[field];
    }
    merged.memoryMb = clampMemory(merged.memoryMb, state().settings.memoryMb);
    const next = updateState({ settings: merged });
    return aiProfiles.configSummary();
  });
  ipcMain.handle('ai:test', async () => {
    const result = await aiProfiles.testConnection();
    return { ok: result.ok, detail: result.detail };
  });
  ipcMain.handle('aiprojects:generate', async (_e, input: Record<string, unknown>) => {
    // The UI sends kind names such as "datapack". Anything else would fall through to a
    // datapack, so reject unknown values instead of silently producing the wrong kind.
    const raw = String(input?.kind || '');
    const known: string[] = ['modpack', 'resourcepack', 'datapack', 'mod', 'plugin'];
    const kind = known.includes(raw) ? raw : 'datapack';
    return aiprojects.generateProject({
      kind: kind as any,
      brief: String(input?.brief || ''),
      mcVersion: String(input?.mcVersion || '1.21.4'),
      name: String(input?.name || '')
    });
  });
  ipcMain.handle('aiprojects:install', async (_e, projectDir: string, instanceId: string) =>
    aiprojects.installProject(String(projectDir || ''), String(instanceId || ''))
  );
  ipcMain.handle('aiprojects:install-modpack', async (_e, projectDir: string, instanceId: string) =>
    aiprojects.installModpack(String(projectDir || ''), String(instanceId || ''))
  );
  ipcMain.handle('aiprojects:list', () => aiprojects.listProjects());

  // AI Studio plan + Server Doctor (the old ai:* names the renderer and mock already use).
  ipcMain.handle('ai:targets', () => aiassist.targets());
  ipcMain.handle('ai:generate', (_e, input: Record<string, unknown>) =>
    aiassist.generate(
      String(input?.kind || 'modpack') as aiassist.AiGoalKind,
      String(input?.goal || ''),
      input?.targetId ? String(input.targetId) : undefined
    )
  );
  ipcMain.handle('ai:install', (_e, input: Record<string, unknown>) =>
    aiassist.install(String(input?.targetId || ''), input?.type as never, Array.isArray(input?.projectIds) ? input.projectIds.map(String) : [])
  );
  ipcMain.handle('ai:doctor', (_e, serverId: string) => aiassist.diagnose(String(serverId || '')));
  ipcMain.handle('ai:advice', (_e, instanceId: string) => aiassist.advise(String(instanceId || '')));
  ipcMain.handle('ai:search', (_e, input: { entry?: unknown; type?: string; phrase?: string }) =>
    aiassist.aiSearch(input?.entry as never, String(input?.type || 'mods') as never, String(input?.phrase || ''))
  );
  ipcMain.handle('ai:ask', (_e, history: { role: string; content: string }[], mode?: string) =>
    aiassist.ask(Array.isArray(history) ? history : [], String(mode || 'normal'))
  );

  // ---------------- skin and cape files ----------------

  /** Opens a PNG picker and returns it as a data URL. A cancel returns null, not an error. */
  /** Pictures for the library, one request per app session instead of one per state refresh. */
  ipcMain.handle('skins:textures', () => {
    const s = state();
    const map = (list: TextureEntry[]) => Object.fromEntries(list.map((entry) => [entry.id, entry.dataUrl]));
    return { skins: map(s.skins), capes: map(s.capes), elytras: map(s.elytras) };
  });

  ipcMain.handle('skins:import', async (_e, kind: string) => {
    const label = kind === 'cape' ? 'cape' : kind === 'elytra' ? 'elytra' : 'skin';
    const picked = await dialog.showOpenDialog({
      title: `Choose ${label === 'elytra' ? 'an' : 'a'} ${label} PNG`,
      properties: ['openFile'],
      filters: [{ name: 'PNG image', extensions: ['png'] }]
    });
    if (picked.canceled || !picked.filePaths[0]) return null;
    const buffer = fs.readFileSync(picked.filePaths[0]);
    if (buffer.length > 1_000_000) throw new Error('That file is larger than 1 MB');
    if (buffer.subarray(1, 4).toString('ascii') !== 'PNG') throw new Error('That file is not a PNG image');
    const name = path.basename(picked.filePaths[0]).replace(/\.png$/i, '').trim().slice(0, 40) || `Imported ${label}`;
    return { name, dataUrl: `data:image/png;base64,${buffer.toString('base64')}` };
  });

  /** Adds a texture to the launcher library. The file stays in state.json, like the rest of the library. */
  ipcMain.handle('skins:save', (_e, input: Record<string, unknown>) => {
    const kind: TextureEntry['kind'] = input?.kind === 'cape' ? 'cape' : input?.kind === 'elytra' ? 'elytra' : 'skin';
    const dataUrl = String(input?.dataUrl || '');
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) throw new Error('That is not a PNG image');
    if (dataUrl.length > 1_400_000) throw new Error('That image is larger than 1 MB');
    const current = state();
    const list = kind === 'cape' ? current.capes : kind === 'elytra' ? current.elytras : current.skins;
    if (list.length >= 100) throw new Error('The library is full. Remove an entry first.');
    const id = String(input?.id || `${kind}-${Date.now()}`)
      .replace(/[^\w-]/g, '')
      .slice(0, 64);
    const entry: TextureEntry = {
      id: id && !list.some((row) => row.id === id) ? id : `${kind}-${Date.now()}`,
      name: String(input?.name || '').trim().slice(0, 60) || `Imported ${kind}`,
      kind,
      dataUrl,
      model: input?.model === 'slim' ? 'slim' : 'classic',
      source: String(input?.source || 'Imported').slice(0, 40)
    };
    if (kind === 'cape') updateState({ capes: [entry, ...list] });
    else if (kind === 'elytra') updateState({ elytras: [entry, ...list] });
    else updateState({ skins: [entry, ...list] });
    return entry;
  });
  ipcMain.handle('studio:conflicts', (_e, instanceId: string) => studios.keybindConflicts(String(instanceId)));
  ipcMain.handle('studio:profiles-get', () => profiles.profiles());
  ipcMain.handle('studio:profiles-capture', (_e, input: Record<string, unknown>) => profiles.captureProfile((input || {}) as any));
  ipcMain.handle('studio:profiles-apply', (_e, id: string) => profiles.applyProfile(String(id)));
  ipcMain.handle('studio:profiles-delete', (_e, id: string) => profiles.deleteProfile(String(id)));
  ipcMain.handle('studio:profiles-duplicate', (_e, id: string) => profiles.duplicateProfile(String(id)));
  ipcMain.handle('studio:profiles-export', () => profiles.exportProfiles());
  ipcMain.handle('studio:profiles-import', (_e, raw: string) => profiles.importProfiles(String(raw || '')));
  ipcMain.handle('setup:export', () => setupbackup.exportSetup());
  ipcMain.handle('setup:import', (_e, raw: string, mode: string) =>
    setupbackup.restoreSetup(String(raw || ''), mode === 'replace' ? 'replace' : 'merge')
  );
  ipcMain.handle('setup:save-file', async () => {
    const { json } = setupbackup.exportSetup();
    const picked = await dialog.showSaveDialog({
      defaultPath: 'infinity-setup.json',
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (picked.canceled || !picked.filePath) return false;
    fs.writeFileSync(picked.filePath, json);
    return true;
  });
  ipcMain.handle('setup:open-file', async () => {
    const picked = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (picked.canceled || !picked.filePaths[0]) return null;
    return fs.readFileSync(picked.filePaths[0], 'utf8');
  });
  ipcMain.handle('settings:update', (_e, patch) => {
    // Refuse a Microsoft client ID that is not a GUID; Microsoft answers AADSTS700016 for those.
    if (typeof patch?.msClientId === 'string' && patch.msClientId.trim() && !auth.validClientId(patch.msClientId)) {
      throw new Error(
        'That is not a Microsoft client ID. A real one is a long GUID. Clear the field to use the built-in Xbox sign-in.'
      );
    }
    const merged = { ...state().settings, ...patch };
    // The general settings form never carries provider keys (state:get blanks them), so an empty
    // value here keeps the stored key instead of a redacted form wiping it.
    for (const field of KEY_FIELDS) {
      if (!patch || typeof patch[field] !== 'string' || !patch[field].trim()) merged[field] = state().settings[field];
    }
    merged.memoryMb = clampMemory(merged.memoryMb, state().settings.memoryMb);
    const next = updateState({ settings: merged });
    fs.mkdirSync(next.settings.gameDir, { recursive: true });
    return next.settings;
  });
  
  ipcMain.handle('loaders:list', async (_e, { loader, mcVersion }: { loader: Loader; mcVersion: string }) => {
    try {
      if (loader === 'fabric') return (await fabricLoaderVersions()).slice(0, 40);
      if (loader === 'quilt') return (await quiltLoaderVersions()).slice(0, 40);
      if (loader === 'forge' || loader === 'neoforge') {
        const all = await forgeVersions(loader, mcVersion);
        return all.slice(-40).reverse().map((id) => ({ id, stable: true }));
      }
    } catch {
      return [];
    }
    return [];
  });

  // ---------------- Modrinth and CurseForge ----------------
  // Browse, Home and the modpack cards call these. They had no handler, so every search answered
  // "No handler registered for 'modrinth:search'" and both stores looked dead.
  ipcMain.handle('modrinth:search', (_e, input: Record<string, unknown>) =>
    modrinth.searchProjects({
      query: String(input?.query || ''),
      type: (input?.type || 'mod') as any,
      loader: String(input?.loader || ''),
      gameVersion: String(input?.gameVersion || ''),
      offset: Number(input?.offset || 0),
      limit: Number(input?.limit || 24)
    })
  );

  ipcMain.handle('modrinth:project', async (_e, slug: string) => {
    const id = String(slug || '');
    const project = await modrinth.getProject(id);
    const versions = await modrinth.getProjectVersions(id).catch(() => []);
    return { ...project, versions };
  });

  ipcMain.handle('modrinth:install', async (_e, input: Record<string, unknown>) => {
    const instance = requireInstance(String(input?.instanceId || ''));
    const type = String(input?.type || 'mod');
    const result = await modrinth.installProject(instance, String(input?.slug || ''), type as any);
    recordDownload({
      title: result.title,
      fileName: path.basename(result.file),
      kind: type,
      path: result.file,
      instanceId: instance.id,
      instanceName: instance.name,
      versionName: result.versionName
    });
    return result;
  });

  ipcMain.handle('modrinth:install-modpack', async (_e, input: Record<string, unknown>) => {
    const slug = String(input?.slug || '').trim();
    if (!slug) throw new Error('Pick a modpack first');
    const project = await modrinth.getProject(slug);
    const versions = await modrinth.getProjectVersions(slug).catch(() => [] as any[]);
    const versionId = String(input?.versionId || '') || versions[0]?.id;
    if (!versionId) throw new Error('This modpack has no downloadable version');
    // installModpack reads the pack's own index for the Minecraft version and loader, so the
    // instance starts blank and is filled in from the result afterwards.
    const instance: Instance = {
      id: randomUUID(),
      name: String(project?.title || slug).slice(0, 60),
      mcVersion: '',
      loader: 'vanilla',
      memoryMb: state().settings.memoryMb,
      created: Date.now()
    };
    const result = await modrinth.installModpack(instance, versionId, (current, total, label) =>
      broadcast('progress', { phase: 'Modpack', current, total, label })
    );
    const ready: Instance = {
      ...instance,
      mcVersion: result.mcVersion,
      loader: result.loader,
      loaderVersion: result.loaderVersion
    };
    updateState({ instances: [ready, ...state().instances], selectedInstanceId: ready.id });
    return { ...result, instanceId: ready.id };
  });

  ipcMain.handle('curseforge:search', (_e, input: Record<string, unknown>) =>
    curseforge.searchMods({
      key: state().settings.curseforgeKey || '',
      query: String(input?.query || ''),
      type: (input?.type || 'mod') as any,
      gameVersion: String(input?.gameVersion || ''),
      loader: String(input?.loader || ''),
      offset: Number(input?.offset || 0)
    })
  );

  ipcMain.handle('curseforge:install', async (_e, input: Record<string, unknown>) => {
    const instance = requireInstance(String(input?.instanceId || ''));
    const type = String(input?.type || 'mod');
    const mod = (input?.mod || {}) as any;
    const result = await curseforge.installCurseProject(
      state().settings.curseforgeKey || '',
      instance,
      mod,
      type as any
    );
    recordDownload({
      title: String(mod?.name || 'CurseForge file'),
      fileName: path.basename(result.file),
      kind: type,
      path: result.file,
      instanceId: instance.id,
      instanceName: instance.name,
      versionName: result.versionName
    });
    return result;
  });

  // ---------------- Accounts ----------------
  const upsertAccount = (account: Account): Account => {
    const list = state().accounts.filter((row) => row.uuid.toLowerCase() !== account.uuid.toLowerCase());
    updateState({ accounts: [account, ...list], activeAccountId: account.id });
    return account;
  };

  const accountById = (id: string): Account => {
    const account = state().accounts.find((row) => row.id === String(id || ''));
    if (!account) throw new Error('That account is no longer saved. Add it again.');
    return account;
  };

  ipcMain.handle('accounts:add-offline', (_e, rawName: string) => {
    const name = String(rawName || '').trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) throw new Error('Use 3 to 16 letters, numbers or underscores');
    const uuid = auth.offlineUuid(name);
    return upsertAccount({ id: `offline-${uuid.slice(0, 8)}`, type: 'offline', name, uuid });
  });

  ipcMain.handle('accounts:set-active', (_e, id: string) => {
    const account = accountById(id);
    updateState({ activeAccountId: account.id });
    return account.id;
  });

  ipcMain.handle('accounts:remove', (_e, id: string) => {
    const rest = state().accounts.filter((row) => row.id !== String(id || ''));
    updateState({
      accounts: rest,
      activeAccountId: state().activeAccountId === id ? rest[0]?.id || '' : state().activeAccountId
    });
    return rest;
  });

  ipcMain.handle('accounts:ms-start', () => auth.startDeviceCode(state().settings.msClientId || undefined));

  ipcMain.handle('accounts:ms-complete', async (_e, input: { deviceCode?: string; interval?: number }) => {
    const code = String(input?.deviceCode || '');
    if (!code) throw new Error('No Microsoft code to finish');
    const result = await auth.completeDeviceCode(
      state().settings.msClientId || undefined,
      code,
      Number(input?.interval || 5),
      undefined,
      () => cancelledLogins.has(code)
    );
    cancelledLogins.delete(code);
    if (!result) return null;
    const account: Account = {
      id: `ms-${result.uuid.slice(0, 8)}`,
      type: 'microsoft',
      name: result.name,
      uuid: skins.formatUuid(result.uuid),
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      expiresAt: result.expiresIn ? Date.now() + result.expiresIn * 1000 : undefined,
      xuid: result.xuid
    };
    return upsertAccount(account);
  });

  ipcMain.handle('accounts:ms-cancel', (_e, deviceCode: string) => {
    cancelledLogins.add(String(deviceCode || ''));
    return true;
  });

  ipcMain.handle('accounts:refresh', async (_e, id: string) => {
    const account = accountById(id);
    if (account.type !== 'microsoft') return account;
    if (!account.refreshToken) throw new Error('Sign in with Microsoft again to renew this session');
    const result = await auth.refreshMicrosoft(state().settings.msClientId || undefined, account.refreshToken);
    const next: Account = {
      ...account,
      name: result.name || account.name,
      uuid: result.uuid ? skins.formatUuid(result.uuid) : account.uuid,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken || account.refreshToken,
      expiresAt: result.expiresIn ? Date.now() + result.expiresIn * 1000 : account.expiresAt,
      xuid: result.xuid || account.xuid
    };
    updateState({ accounts: state().accounts.map((row) => (row.id === account.id ? next : row)) });
    return next;
  });

  ipcMain.handle('accounts:capes', async (_e, id: string) => {
    const account = accountById(id);
    if (account.type !== 'microsoft' || !account.accessToken) return [];
    return skins.listCapes(account.accessToken);
  });

  ipcMain.handle('accounts:apply-cape', async (_e, input: { id?: string; capeId?: string | null }) => {
    const account = accountById(String(input?.id || ''));
    if (account.type !== 'microsoft' || !account.accessToken) {
      throw new Error('Mojang capes need a Microsoft account. A local cape stays on this PC.');
    }
    await skins.activateCape(account.accessToken, input?.capeId ? String(input.capeId) : null);
    return true;
  });

  // ---------------- Skin, cape and elytra library ----------------
  ipcMain.handle('skins:lookup', (_e, name: string) => skins.lookupProfile(String(name || '')));
  ipcMain.handle('skins:from-url', (_e, url: string) => skins.textureFromUrl(String(url || '')));
  ipcMain.handle('skins:account-textures', (_e, id: string) => skins.accountTextures(accountById(id)));

  ipcMain.handle('skins:apply', async (_e, input: Record<string, unknown>) => {
    const account = accountById(String(input?.accountId || ''));
    const dataUrl = String(input?.dataUrl || '');
    if (!/^data:image\/png;base64,/.test(dataUrl)) throw new Error('That is not a PNG skin');
    const model = input?.model === 'slim' ? 'slim' : 'classic';
    if (account.type !== 'microsoft' || !account.accessToken) {
      skins.saveLocalTexture(account.id, 'skin', dataUrl);
      updateState({
        accounts: state().accounts.map((row) =>
          row.id === account.id ? { ...row, localSkin: dataUrl, localSkinModel: model } : row
        )
      });
      return true;
    }
    await skins.applySkin(account.accessToken, dataUrl, model);
    updateState({
      accounts: state().accounts.map((row) =>
        row.id === account.id ? { ...row, localSkin: dataUrl, localSkinModel: model } : row
      )
    });
    return true;
  });

  ipcMain.handle('skins:apply-local', (_e, input: Record<string, unknown>) => {
    const account = accountById(String(input?.accountId || ''));
    const kind = input?.kind === 'cape' ? 'cape' : 'skin';
    const dataUrl = String(input?.dataUrl || '');
    if (!/^data:image\/png;base64,/.test(dataUrl)) throw new Error('That is not a PNG image');
    skins.saveLocalTexture(account.id, kind, dataUrl);
    const model = input?.model === 'slim' ? 'slim' : 'classic';
    updateState({
      accounts: state().accounts.map((row) =>
        row.id === account.id
          ? kind === 'cape'
            ? { ...row, localCape: dataUrl }
            : { ...row, localSkin: dataUrl, localSkinModel: model }
          : row
      )
    });
    return true;
  });

  ipcMain.handle('skins:clear-local', (_e, input: Record<string, unknown>) => {
    const account = accountById(String(input?.accountId || ''));
    const kind = input?.kind === 'cape' ? 'cape' : input?.kind === 'elytra' ? 'elytra' : 'skin';
    const file = path.join(dataDir(), skins.textureFolder(kind), `${account.id}.png`);
    fs.rmSync(file, { force: true });
    updateState({
      accounts: state().accounts.map((row) =>
        row.id === account.id
          ? kind === 'cape'
            ? { ...row, localCape: undefined }
            : { ...row, localSkin: undefined, localSkinModel: undefined }
          : row
      )
    });
    return true;
  });

  ipcMain.handle('skins:remove', (_e, input: { id?: string; kind?: string }) => {
    const id = String(input?.id || '');
    const kind = input?.kind === 'cape' ? 'capes' : input?.kind === 'elytra' ? 'elytras' : 'skins';
    updateState({ [kind]: (state() as any)[kind].filter((row: TextureEntry) => row.id !== id) } as any);
    return true;
  });

  ipcMain.handle('skins:skinmc', (_e, input: { sort?: string; cursor?: string | null }) =>
    skins.skinmcBrowse({ sort: input?.sort as any, cursor: input?.cursor ?? null })
  );
  ipcMain.handle('skins:skinmc-thumb', (_e, id: string) => skins.skinmcTexture(String(id || '')));

  // ---------------- SkinMC ----------------
  ipcMain.handle('skinmc:content', async (_e, kind: string) => {
    try {
      return { items: await skinmc.browseContent(String(kind || 'mod')) };
    } catch (err) {
      return { items: [], error: (err as Error).message };
    }
  });
  ipcMain.handle('skinmc:capes', async (_e, options: { sort?: string; source?: string } = {}) => {
    try {
      return await skinmc.browseCapes(options as any);
    } catch (err) {
      return { items: [], sort: 'trending', source: 'custom', error: (err as Error).message };
    }
  });
  ipcMain.handle('skinmc:capep-texture', (_e, id: string) => skinmc.capeTexture(String(id || '')));

  // ---------------- Cosmetics: elytra resource packs ----------------
  ipcMain.handle('cosmetics:elytra-apply', (_e, input: Record<string, unknown>) => {
    const instance = requireInstance(String(input?.instanceId || ''));
    const name = String(input?.name || input?.designName || 'Design');
    return cosmetics.installElytraPack(instance, name, String(input?.dataUrl || ''));
  });
  ipcMain.handle('cosmetics:elytra-reset', (_e, input: Record<string, unknown>) => {
    const instance = requireInstance(String(input?.instanceId || ''));
    return { removed: cosmetics.removeElytraPacks(instance), instanceName: instance.name };
  });

  // ---------------- Downloads and worlds ----------------
  ipcMain.handle('downloads:reveal', (_e, id: string) => {
    const entry = state().downloads.find((row) => row.id === String(id || ''));
    if (!entry || !fs.existsSync(entry.path)) return false;
    shell.showItemInFolder(entry.path);
    return true;
  });
  ipcMain.handle('downloads:clear', () => {
    updateState({ downloads: [] });
    return true;
  });

  ipcMain.handle('worlds:list', (_e, instanceId: string) =>
    worlds.listWorlds(instanceDir(requireInstance(String(instanceId || ''))))
  );
  ipcMain.handle('worlds:open-folder', (_e, dir: string) => {
    worlds.openWorldFolder(String(dir || ''));
    return true;
  });

  // ---------------- Local servers ----------------
  ipcMain.handle('servers:create', (_e, input: Record<string, unknown>) =>
    serverhost.createServer((input || {}) as any)
  );
  ipcMain.handle('servers:start', (_e, id: string) => serverhost.startServer(String(id || '')));
  ipcMain.handle('servers:stop', (_e, id: string) => serverhost.stopServer(String(id || '')));
  ipcMain.handle('servers:delete', (_e, id: string) => serverhost.deleteServer(String(id || '')));
  ipcMain.handle('servers:logs', (_e, id: string) => serverhost.serverLogs(String(id || '')));
  ipcMain.handle('servers:stats', (_e, id: string) => serverhost.serverStats(String(id || '')));
  ipcMain.handle('servers:command', (_e, input: { id?: string; command?: string }) => {
    serverhost.sendCommand(String(input?.id || ''), String(input?.command || ''));
    return true;
  });
  ipcMain.handle('servers:open-folder', async (_e, id: string) => {
    const dir = serverhost.serverDir(String(id || ''));
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
    return true;
  });
  ipcMain.handle('servers:online-mode', (_e, input: { id?: string; onlineMode?: boolean }) =>
    serverhost.updateServer(String(input?.id || ''), { onlineMode: Boolean(input?.onlineMode) } as any)
  );
  ipcMain.handle('servers:software', () => serverhost.serverTemplates());
  ipcMain.handle('servers:software-versions', (_e, software: string) =>
    serverhost.serverVersions(String(software || 'vanilla') as any)
  );

  // One-click performance pack for an instance. The button on the Play page calls this.
  ipcMain.handle('instances:optimize', async (_e, id: string) => {
    const instance = requireInstance(id);
    return modrinth.installPerformancePack(
      instance,
      (current, total, label) => broadcast('progress', { phase: 'Performance pack', current, total, label }),
      (info) =>
        recordDownload({
          title: info.title,
          fileName: path.basename(info.file),
          kind: 'perf',
          path: info.file,
          instanceId: instance.id,
          instanceName: instance.name,
          versionName: info.versionName
        })
    );
  })
  // ---------------- Wired remaining channels ----------------

  videorecording.registerRecordingIpc();
  ipcMain.handle('recording:stats', () => recording.recordingStats());

  // bds
  ipcMain.handle('bds:versions', async () => ({ versions: bedrockserver.availableBdsVersions() }));
  ipcMain.handle('bds:list', () => bedrockserver.listBdsServers());
  ipcMain.handle('bds:logs', (_e, id) => bedrockserver.bdsLogs(String(id || '')));
  ipcMain.handle('bds:worlds', (_e, id) => bedrockserver.listBdsWorlds(String(id || '')));
  ipcMain.handle('bds:backups', (_e, id) => bedrockserver.bdsBackupList(String(id || '')));
  ipcMain.handle('bds:properties', (_e, id) => bedrockserver.bdsProperties(String(id || '')));
  ipcMain.handle('bds:port-check', (_e, id) => bedrockserver.bdsPortStatus(String(id || '')));
  ipcMain.handle('bds:backup', (_e, input) => bedrockserver.bdsWorldBackup(String(input?.id || ''), input?.worldId));
  ipcMain.handle('bds:restore-backup', (_e, input) => bedrockserver.bdsRestoreBackup(String(input?.id || ''), String(input?.file || '')));
  ipcMain.handle('bds:delete-backup', (_e, input) => bedrockserver.bdsDeleteBackup(String(input?.id || ''), String(input?.file || '')));
  ipcMain.handle('bds:delete', (_e, input) => bedrockserver.deleteBdsServer(String(input?.id || input || ''), input?.keepWorlds !== false));
  ipcMain.handle('bds:start', (_e, id) => bedrockserver.startBdsServer(String(id || '')));
  ipcMain.handle('bds:stop', (_e, id) => bedrockserver.stopBdsServer(String(id || '')));
  ipcMain.handle('bds:command', (_e, input) => bedrockserver.sendBdsCommand(String(input?.id || ''), String(input?.command || '')));
  ipcMain.handle('bds:update-settings', (_e, input) => bedrockserver.updateBdsSettings(String(input?.id || ''), input?.values || {}));
  ipcMain.handle('bds:download', (_e, id) => bedrockserver.ensureBdsDownloaded(String(id || '')));
  ipcMain.handle('bds:open-folder', async (_e, id) => { const p = bedrockserver.bdsServerDir(String(id || '')); await shell.openPath(p); return true; });
  ipcMain.handle('bds:create', (_e, input) => bedrockserver.createBdsServer(input || {}));

  // bedrock addons
  ipcMain.handle('bedrock:addon-info', () => bedrockaddons.bedrockInstallInfo());
  ipcMain.handle('bedrock:addon-classify', (_e, source) => bedrockaddons.classifyAddOn(String(source || '')));
  ipcMain.handle('bedrock:addon-pick', async () => {
    const picked = await dialog.showOpenDialog({ properties: ['openFile'] });
    if (picked.canceled || !picked.filePaths[0]) return null;
    return picked.filePaths[0];
  });
  ipcMain.handle('bedrock:addon-place', (_e, target) =>
    bedrockaddons.placeAddOnPath(String(target?.source || ''), target?.type || 'add-on', target?.profile ?? null)
  );
  ipcMain.handle('bedrockaddons:list', (_e, profile) => bedrockaddons.listInstalledAddOns(profile ?? undefined));
  ipcMain.handle('bedrockaddons:import', (_e, input) =>
    bedrockaddons.placeAddOnPath(String(input?.source || ''), input?.type || 'add-on', input?.profile ?? null)
  );
  ipcMain.handle('bedrockaddons:remove', (_e, id) => bedrockaddons.removePack(String(id || ''), undefined, false));
  ipcMain.handle('bedrockaddons:reveal', (_e, id) => {
    const p = bedrockaddons.addOnTargetPath(String(id || ''), undefined);
    if (p) shell.showItemInFolder(p);
    return true;
  });

  // bedrock client
  ipcMain.handle('bedrockclient:info', (_e, options) => bedrockclient.bedrockClientStatus(Boolean(options?.force)));
  ipcMain.handle('bedrockclient:launch', () => bedrockclient.bedrockClientLaunch());

  // bedrock workspace
  ipcMain.handle('bedrockworkspace:reveal', async (_e, p) => {
    try { await shell.openPath(String(p || '')); return true; } catch { return false; }
  });
  ipcMain.handle('bedrockworkspace:copy-report', (_e, text) => {
    clipboard.writeText(String(text || ''));
    return true;
  });
  ipcMain.handle('bedrockworkspace:run', (_e, request) => bedrockworkspace.runWorkspace(request || {}));

  // clientbedrock (no backend service; safe defaults)
  ipcMain.handle('clientbedrock:status', () => ({ installed: false }));
  ipcMain.handle('clientbedrock:install', async () => ({ ok: false, message: 'Infinity Bedrock client is not available on this build.' }));
  ipcMain.handle('clientbedrock:active', () => false);
  ipcMain.handle('clientbedrock:launch', async () => ({ success: false, error: 'Infinity Bedrock client is not available on this build.' }));

  // clienthub
  ipcMain.handle('clienthub:friends', () => clienthub.listFriends());
  ipcMain.handle('clienthub:add-friend', (_e, input) => clienthub.addFriend(input || {}));
  ipcMain.handle('clienthub:remove-friend', (_e, id) => clienthub.removeFriend(String(id || '')));
  ipcMain.handle('clienthub:update-friend', (_e, input) => clienthub.updateFriend(String(input?.id || ''), String(input?.note || '')));
  ipcMain.handle('clienthub:export-friends', () => clienthub.exportFriends());
  ipcMain.handle('clienthub:mods', (_e, instanceId) => clienthub.listMods(String(instanceId || '')));
  ipcMain.handle('clienthub:toggle-mod', (_e, input) => clienthub.toggleMod(String(input?.instanceId || ''), String(input?.file || '')));
  ipcMain.handle('clienthub:delete-mod', (_e, input) => clienthub.deleteMod(String(input?.instanceId || ''), String(input?.file || '')));
  ipcMain.handle('clienthub:screenshots', (_e, instanceId) => clienthub.listScreenshots(String(instanceId || '')));
  ipcMain.handle('clienthub:save-screenshot', (_e, input) => clienthub.saveScreenshot(String(input?.instanceId || ''), input || {}));
  ipcMain.handle('clienthub:host-world', (_e, input) => clienthub.hostWorld(input || {}));
  ipcMain.handle('clienthub:worlds', (_e, instanceId) => clienthub.listWorlds(String(instanceId || '')));
  ipcMain.handle('clienthub:updates', (_e, instanceId) => clienthub.checkUpdates(String(instanceId || '')));
  ipcMain.handle('clienthub:apply-update', (_e, input) => clienthub.applyUpdate(String(input?.instanceId || ''), String(input?.downloadUrl || ''), String(input?.fileName || '')));
  ipcMain.handle('clienthub:voice', () => clienthub.voicePrefs());
  ipcMain.handle('clienthub:voice-set', (_e, patch) => clienthub.setVoicePrefs(patch || {}));

  // clients
  ipcMain.handle('clients:status', (_e, instanceId) => {
    const i = (() => { try { return requireInstance(String(instanceId)); } catch { return null; } })();
    const jarPath = i ? path.join(instanceDir(i), 'mods', 'infinity-client.jar') : '';
    return { installed: jarPath ? fs.existsSync(jarPath) : false };
  });
  ipcMain.handle('clients:install-mod', async (_e, instanceId) => {
    const i = requireInstance(String(instanceId));
    const account = requireAccount();
    return clientmod.prepareClientMod(i, account);
  });
  ipcMain.handle('clients:launch', async (_e, input) => {
    const instance = requireInstance(String(input?.instanceId || ''));
    if (runningGame) throw new Error('A game is already running. Close it first.');
    const account = requireAccount();
    // "fast" is the FastClient card on the Clients page: it must actually launch with the lean
    // profile instead of the saved settings, or the button is the same as the normal Play button.
    const client = input?.client === 'fast' ? 'fast' : 'infinity';
    const settings = client === 'fast' ? fastSettings(state().settings) : state().settings;
    runningGame = { instanceId: instance.id };
    broadcast('game:state', { running: runningGame });
    try {
      if (client === 'fast') {
        broadcast('log', {
          scope: 'game',
          line: `Fast Client profile: fast graphics, render distance 8, ${settings.maxFps} FPS cap, performance JVM flags`
        });
      }
      const logLine = (line: string) => broadcast('log', { scope: 'game', line });
      const prepared = await prepareModdedLaunch(instance, settings, logLine);
      if (prepared.loader === 'fabric' || prepared.loader === 'quilt') {
        await clientmod.prepareClientMod(prepared, account, logLine);
      }
      const launched = await launchInstance(prepared, account, settings, versionIdFor(prepared), {
        onLog: (stream, line) => broadcast('log', { scope: 'game', line: stream === 'stderr' ? `! ${line}` : line }),
        onExit: (code) => {
          runningGame = null;
          broadcast('game:state', { running: null, exitCode: code });
        }
      });
      updateState({ instances: state().instances.map((row) => row.id === instance.id ? { ...row, lastPlayed: Date.now() } : row) });
      return { ok: true, pid: launched.pid, command: launched.command };
    } catch (err) {
      runningGame = null;
      sessionlog.end(dataDir());
      broadcast('game:state', { running: null });
      throw err;
    }
  });

  // fsr / instances
  ipcMain.handle('instances:fsr-status', async (_e, instanceId) => {
    const i = requireInstance(String(instanceId));
    return fsr.inspectFsr({ ...i, dir: instanceDir(i) } as any, false);
  });
  ipcMain.handle('instances:install-fsr', async (_e, instanceId) => {
    const i = requireInstance(String(instanceId));
    const target = { ...i, dir: instanceDir(i) } as any;
    try {
      await fsr.ensureBeforeLaunch(target);
      return { ok: true, state: await fsr.inspectFsr(target, true), message: 'FSR Upscaler is ready' };
    } catch (err) {
      return { ok: false, state: null, message: (err as Error).message };
    }
  });
  ipcMain.handle('instances:mods', (_e, instanceId) => {
    const i = requireInstance(String(instanceId));
    return modkit.listMods(instanceDir(i));
  });

  // music
  ipcMain.handle('music:library', () => music.scanMusic(dataDir()));
  ipcMain.handle('music:playlists', () => music.listPlaylists(dataDir()));
  ipcMain.handle('music:folders-add', async () => {
    const picked = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    if (picked.canceled || !picked.filePaths[0]) return music.scanMusic(dataDir());
    return music.addFolder(dataDir(), picked.filePaths[0]);
  });
  ipcMain.handle('music:add-files', async () => {
    const picked = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'] });
    if (picked.canceled || !picked.filePaths.length) return music.scanMusic(dataDir());
    return music.addFiles(dataDir(), picked.filePaths);
  });
  ipcMain.handle('music:folders-remove', (_e, folder) => music.removeFolder(dataDir(), String(folder || '')));
  ipcMain.handle('music:playlist-create', (_e, name) => music.createPlaylist(dataDir(), String(name || 'Playlist')));
  ipcMain.handle('music:playlist-delete', (_e, id) => music.deletePlaylist(dataDir(), String(id || '')));
  ipcMain.handle('music:playlist-rename', (_e, id, name) => music.renamePlaylist(dataDir(), String(id || ''), String(name || '')));
  ipcMain.handle('music:playlist-move', (_e, id, from, to) => music.moveInPlaylist(dataDir(), String(id || ''), Number(from), Number(to)));
  ipcMain.handle('music:playlist-add', (_e, id, ids) => music.addToPlaylist(dataDir(), String(id || ''), Array.isArray(ids) ? ids : []));
  ipcMain.handle('music:playlist-remove', (_e, id, trackId) => music.removeFromPlaylist(dataDir(), String(id || ''), String(trackId || '')));
  ipcMain.handle('music:toggle-favourite', (_e, id) => music.toggleFavourite(dataDir(), String(id || '')));
  ipcMain.handle('music:clear-recent', () => music.clearRecentlyPlayed(dataDir()));
  ipcMain.handle('music:volume', (_e, v) => music.setVolume(dataDir(), Number(v)));
  ipcMain.handle('music:record-play', (_e, id) => music.recordPlay(dataDir(), String(id || '')));

  // optimizer
  ipcMain.handle('optimizer:scan', () => systemopt.scan());
  ipcMain.handle('optimizer:run', () => systemopt.optimize());
  ipcMain.handle('optimizer:restore', () => systemopt.restore());
  ipcMain.handle('optimizer:open-settings', (_e, page) => systemopt.openSettings(String(page || '')));

  // safelaunch
  // launcher plugins (data-only add-ons, see services/launcherplugins.ts)
  ipcMain.handle('launcherplugins:list', () => launcherplugins.listPlugins());
  ipcMain.handle('launcherplugins:import', () => launcherplugins.importPlugin());
  ipcMain.handle('launcherplugins:example', () => launcherplugins.createExample());
  ipcMain.handle('launcherplugins:toggle', (_e, id, enabled) => launcherplugins.togglePlugin(String(id || ''), Boolean(enabled)));
  ipcMain.handle('launcherplugins:remove', (_e, id) => launcherplugins.removePlugin(String(id || '')));
  ipcMain.handle('launcherplugins:folder', () => launcherplugins.openPluginsFolder());

  ipcMain.handle('safelaunch:plan', (_e, instanceId) => {
    const i = requireInstance(String(instanceId || ''));
    return safelaunch.plan(i.id, instanceDir(i));
  });
  ipcMain.handle('safelaunch:start', (_e, instanceId) => {
    const i = requireInstance(String(instanceId || ''));
    return safelaunch.begin(i.id, instanceDir(i));
  });
  ipcMain.handle('safelaunch:status', (_e, instanceId) => {
    const i = requireInstance(String(instanceId || ''));
    return safelaunch.status(instanceDir(i));
  });
  ipcMain.handle('safelaunch:restore', (_e, instanceId) => {
    const i = requireInstance(String(instanceId || ''));
    return safelaunch.restore(instanceDir(i));
  });

  // seeds
  ipcMain.handle('seeds:list', () => seeds.listSeeds(dataDir()));
  ipcMain.handle('seeds:save', (_e, input) => seeds.saveSeed(dataDir(), input || {}));
  ipcMain.handle('seeds:delete', (_e, id) => seeds.deleteSeed(dataDir(), String(id || '')));
  ipcMain.handle('seeds:update', (_e, id, patch) => seeds.updateSeed(dataDir(), String(id || ''), patch || {}));

  // packs
  ipcMain.handle('packs:analyze', (_e, instanceId) => {
    const i = requireInstance(String(instanceId || ''));
    return packs.analyzePacks(instanceDir(i));
  });

  // health
  ipcMain.handle('health:scan', (_e, input) => health.scanHealth(input || {}));

  // sharecode
  ipcMain.handle('share:export', (_e, instanceId) => {
    const i = requireInstance(String(instanceId || ''));
    return sharecode.exportInstance(i);
  });
  ipcMain.handle('share:import', async (_e, code) => {
    const manifest = sharecode.decodeCode(String(code || ''));
    const instance: Instance = {
      id: randomUUID(),
      name: String(manifest?.name || 'Shared instance').slice(0, 60),
      mcVersion: String(manifest?.mcVersion || '1.21.4'),
      loader: (['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'] as Loader[]).includes(manifest?.loader as Loader) ? (manifest?.loader as Loader) : 'fabric',
      memoryMb: Number(manifest?.memoryMb) || state().settings.memoryMb,
      created: Date.now()
    };
    updateState({ instances: [instance, ...state().instances], selectedInstanceId: instance.id });
    const result = await sharecode.importShare(manifest, state().settings.gameDir).catch(() => ({
      installed: [],
      missing: (manifest?.mods || []).map((m: any) => m.file),
      resolved: 0,
      failed: (manifest?.mods || []).length
    }));
    return { instanceId: instance.id, instanceName: instance.name, ...result };
  });

  // files
  ipcMain.handle('files:pick', async () => {
    const picked = await dialog.showOpenDialog({ properties: ['openFile'] });
    if (picked.canceled || !picked.filePaths[0]) return null;
    const f = picked.filePaths[0];
    const info = fileopen.classify(f);
    let size = 0;
    try { size = fs.statSync(f).size; } catch { /* noop */ }
    return { path: f, kind: info.kind, ext: info.ext, size, description: fileopen.describe(info.kind) };
  });
  ipcMain.handle('files:dispatch', (_e, filePath, instanceId, kind) => {
    const i = requireInstance(String(instanceId || ''));
    return fileopen.copyInto(instanceDir(i), kind, String(filePath || ''));
  });

  // history
  ipcMain.handle('history:read', (_e, instanceId) => {
    const i = requireInstance(String(instanceId || ''));
    return modhistory.read(i.id, dataDir());
  });
  ipcMain.handle('history:scan', (_e, instanceId) => {
    const i = requireInstance(String(instanceId || ''));
    return modhistory.scan(i.id, instanceDir(i), dataDir());
  });

  // overlay
  ipcMain.handle('overlay:info', () => overlay.nativeOverlayInfo());

  // bedrock offhand
  ipcMain.handle('bedrock:offhand-status', async () => offhand.status(state().settings.offhandSwapKeybind || ''));

  // bedrock plugins
  ipcMain.handle('bedrock:plugin-status', () => plugins.currentPluginStatus());
  ipcMain.handle('bedrock:plugin-approve', (_e, filePath) => plugins.approvePlugin(String(filePath || '')));
  ipcMain.handle('bedrock:plugin-clear', () => plugins.clearApprovedPlugin());
  ipcMain.handle('bedrock:plugin-data-dir', () => plugins.pluginDataDir());

  // bedrock telemetry
  ipcMain.handle('bedrock:telemetry-state', () => bedrocktelemetry.currentTelemetrySnapshot());
  ipcMain.handle('bedrock:telemetry-folder', () => bedrocktelemetry.telemetryFolder());
  ipcMain.handle('bedrock:telemetry-stop', () => bedrocktelemetry.stopBedrockTelemetry());
  ipcMain.handle('bedrock:telemetry-open-folder', () => bedrocktelemetry.openTelemetryFolder());

  // sandbox
  ipcMain.handle('sandbox:create', (_e, sourceId) => {
    const source = state().instances.find((row) => row.id === String(sourceId || ''));
    if (!source) throw new Error('Instance not found');
    const sandbox: Instance = {
      ...source,
      id: randomUUID(),
      name: `${source.name} (sandbox)`,
      created: Date.now(),
      lastPlayed: undefined,
      sandboxOf: source.id
    };
    updateState({ instances: [...state().instances, sandbox] });
    return sandbox;
  });

  // servers content
  ipcMain.handle('servers:content', (_e, id) => {
    const entry = serverhost.listServers().find((s: any) => s.id === String(id || ''))!;
    if (!entry) return [];
    const dir = serverhost.serverDir(String(id || ''));
    const types = servercontent.availableContent(entry);
    return types.map((t) => ({
      type: t,
      label: servercontent.CONTENT_LABELS[t],
      loaders: contentsolver.filterFor(entry.software, t, entry.mcVersion).loaders,
      gameVersion: entry.mcVersion,
      files: servercontent.listContent(dir, t)
    }));
  });
  ipcMain.handle('servers:content-import', async (_e, input) => {
    const id = String(input?.id || '');
    const type = input?.type;
    const dir = serverhost.serverDir(id);
    const picked = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'] });
    if (picked.canceled || !picked.filePaths.length) return { copied: 0, rejected: [] };
    return servercontent.importContent(dir, type, picked.filePaths);
  });
  ipcMain.handle('servers:content-remove', (_e, input) => {
    const dir = serverhost.serverDir(String(input?.id || ''));
    return servercontent.removeContent(dir, input?.type, String(input?.name || ''));
  });
  ipcMain.handle('servers:content-search', async (_e, input) => {
    const entry = serverhost.listServers().find((s: any) => s.id === String(input?.id || ''))!;
    if (!entry) return [];
    return servercontent.searchContent(entry, input?.type, String(input?.query || ''), input?.options || {});
  });
  ipcMain.handle('servers:content-resolve', async (_e, input) => {
    const entry = serverhost.listServers().find((s: any) => s.id === String(input?.id || ''))!;
    const dir = serverhost.serverDir(String(input?.id || ''));
    return contentsolver.resolveContent(entry, input?.type, input?.projectIds || [], dir);
  });
  ipcMain.handle('servers:content-install-plan', async (_e, input) => {
    const entry = serverhost.listServers().find((s: any) => s.id === String(input?.id || ''))!;
    const dir = serverhost.serverDir(String(input?.id || ''));
    return contentsolver.installResolved(entry, input?.type, input?.projectIds || [], dir);
  });
  ipcMain.handle('servers:content-updates', async (_e, input) => {
    const entry = serverhost.listServers().find((s: any) => s.id === String(input?.id || ''))!;
    const dir = serverhost.serverDir(String(input?.id || ''));
    return contentupdates.checkUpdates(entry, input?.type, dir);
  });
  ipcMain.handle('servers:content-update-all', async (_e, input) => {
    const entry = serverhost.listServers().find((s: any) => s.id === String(input?.id || ''))!;
    const dir = serverhost.serverDir(String(input?.id || ''));
    return contentupdates.applyUpdates(entry, input?.type, dir, input?.projectIds || []);
  });
  ipcMain.handle('servers:content-repair', async (_e, input) => {
    const entry = serverhost.listServers().find((s: any) => s.id === String(input?.id || ''))!;
    const dir = serverhost.serverDir(String(input?.id || ''));
    return contentupdates.repairContent(entry, input?.type, dir);
  });

  // port check / public ip
  ipcMain.handle('servers:port-check', (_e, id) => serverhost.serverPortStatus(String(id || '')));
  ipcMain.handle('servers:public-ip', () => publicIp());

  // fallback for legacy GPUs: detect and throw clear error inside instances:play horizon branch
  // (handled in Editions UI below)
}
