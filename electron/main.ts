import { BrowserWindow, app, crashReporter, ipcMain, protocol, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { registerIpc } from './ipc';
import { logCrash } from './crashlog';
import { dataDir, getState } from './store';
import { stopAllServers } from './services/serverhost';
import { disposeOverlay, installGlobalHotkeys } from './overlay';
import * as music from './services/music';
import { serveMediaFile } from './services/mediaFile';
import { installDisplayMediaHandler, migrateLegacyRecordings, registerRecordingProtocol, setMigrationResult, stopActiveRecording } from './services/videorecording';

/**
 * Low-memory mode has to be known before the app is ready: GPU and process flags cannot change
 * afterwards. The saved setting is read early, and INFINITY_LOW_MEMORY=1 forces it for measuring.
 */
/** The state file on disk. Found without app.whenReady(), where getPath() is not ready yet. */
function findStateFile(): string | null {
  const roaming = process.env.APPDATA;
  if (roaming) {
    const direct = path.join(roaming, 'Infinity Launcher', 'infinity', 'state.json');
    if (fs.existsSync(direct)) return direct;
    try {
      for (const entry of fs.readdirSync(roaming)) {
        const candidate = path.join(roaming, entry, 'infinity', 'state.json');
        if (fs.existsSync(candidate)) return candidate;
      }
    } catch {
      /* unreadable roaming folder */
    }
  }
  try {
    const fallback = path.join(app.getPath('userData'), 'infinity', 'state.json');
    if (fs.existsSync(fallback)) return fallback;
  } catch {
    /* no userData path before ready */
  }
  return null;
}

function lowMemoryRequested(): boolean {
  if (process.env.INFINITY_LOW_MEMORY === '1') return true;
  const file = findStateFile();
  if (!file) return false;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return !!raw?.settings?.lowMemoryMode;
  } catch {
    return false;
  }
}

const lowMemory = lowMemoryRequested();

if (lowMemory) {
  // Software compositing removes the separate GPU process, and folding the audio service and
  // media router into the browser process drops the helper process they normally own.
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-features', 'AudioServiceOutOfProcess,MediaRouter');
  // Software painting needs no separate GPU process, so keep that work in the browser process.
  // Measured on this build: it removes the ~120 MB GPU process and the launcher drops from
  // about 483 MB to about 370 MB in total.
  app.commandLine.appendSwitch('in-process-gpu');
  app.commandLine.appendSwitch('js-flags', '--max-old-space-size=256');
  app.commandLine.appendSwitch('limit-fps', '60');
} else {
  // The launcher UI is a Chromium app: keep hardware acceleration, but let Chromium use its own
  // GPU defaults. The extra zero-copy and native-buffer switches held more GPU memory without a
  // visible gain.
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  if (process.env.INFINITY_FPS_LIMIT) {
    app.commandLine.appendSwitch('limit-fps', process.env.INFINITY_FPS_LIMIT);
  }
}

// Record Studio streams the player's own music files through this scheme, so the renderer never
// needs a file:// path and seeking works through ordinary byte ranges. It must be registered
// before the app is ready.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'infinity-music',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true }
  },
  // Saved Studio recordings play inside the launcher through this scheme, so the file stays in
  // the recordings folder and never needs a file:// path.
  {
    scheme: 'infinity-recording',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true }
  }
]);

let mainWindow: BrowserWindow | null = null;
const startedAt = Date.now();

// Every main-process failure is written down before anything else happens. Without this a random
// crash leaves nothing behind, which is why it could only be guessed at before.
process.on('uncaughtException', (error) => {
  logCrash('main:uncaughtException', error);
});
process.on('unhandledRejection', (reason) => {
  logCrash('main:unhandledRejection', reason);
});

// Windows identity: the same id the installer writes into its shortcuts, so a pinned or
// installed Infinity Launcher keeps showing the cube instead of Electron's atom default.
const APP_USER_MODEL_ID = 'com.infinity.launcher';
app.setAppUserModelId(APP_USER_MODEL_ID);

/** build/icon.ico: the cube mark, 16-256px. Resolves inside app.asar once packaged. */
function windowIcon(): string | undefined {
  const file = path.join(__dirname, '..', 'build', 'icon.ico');
  return fs.existsSync(file) ? file : undefined;
}

/** Startup timings, so the 1.4 s budget can be checked instead of guessed. */
function startupLog(line: string): void {
  try {
    const file = path.join(app.getPath('userData'), 'startup.log');
    fs.appendFileSync(file, `[${new Date().toISOString()}] ${line}\n`);
  } catch {
    /* logging must never break startup */
  }
}

const isDev = !!process.env.VITE_DEV_SERVER_URL;

function createWindow() {
  getState();
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 1080,
    minHeight: 680,
    frame: false,
    show: true,
    icon: windowIcon(),
    backgroundColor: '#0a0812',
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // A launcher never spellchecks; the dictionary downloader costs memory in every mode.
      spellcheck: false,
      backgroundThrottling: lowMemory
    }
  });

  mainWindow.webContents.on('console-message', (_event, _level, message) => {
    if (process.env.INFINITY_BENCH) console.log(`[renderer] ${message}`);
  });
  // Map the window now rather than waiting for Chromium's first paint. The inline splash in
  // index.html fills it as soon as the document is parsed; on this class of hardware the first
  // paint can otherwise take well over a second.
  mainWindow.show();
  mainWindow.once('show', () => startupLog(`window shown ${Date.now() - startedAt}ms`));
  mainWindow.once('ready-to-show', () => {
    startupLog(`window ready-to-show ${Date.now() - startedAt}ms`);
    mainWindow?.show();
  });
  mainWindow.webContents.on('dom-ready', () => {
    startupLog(`window dom-ready ${Date.now() - startedAt}ms`);
    // Show before the last images finish decoding: the splash is already painted and waiting
    // for `ready-to-show` can add most of a second on slow disks.
    if (mainWindow && !mainWindow.isVisible()) mainWindow.show();
  });
  mainWindow.webContents.on('did-finish-load', () => {
    startupLog(`window did-finish-load ${Date.now() - startedAt}ms`);
    if (mainWindow && !mainWindow.isVisible()) mainWindow.show();
  });
  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') mainWindow?.webContents.toggleDevTools();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL!);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

ipcMain.handle('app:renderer-ready', (_e, ms: number) => {
  startupLog(`renderer ready ${Math.round(ms)}ms (main ${Date.now() - startedAt}ms)`);
  if (process.env.INFINITY_BENCH) setTimeout(() => app.quit(), 8000);
  return true;
});

ipcMain.handle('app:ui-ready', () => {
  startupLog(`ui ready ${Date.now() - startedAt}ms`);
  if (process.env.INFINITY_BENCH) setTimeout(() => app.quit(), 300);
  return true;
});

/**
 * Serves one indexed track by id. Only files inside the music library resolve, and byte ranges are
 * answered as 206 so the HTML audio element can seek through a long track without loading it.
 */
function registerMusicProtocol(): void {
  protocol.handle('infinity-music', (request) => {
    try {
      const url = new URL(request.url);
      const id = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      const track = music.resolveTrack(dataDir(), id);
      if (!track) return new Response('Not in the music library', { status: 404 });
      return serveMediaFile(request, track.path, music.mimeFor(track.ext));
    } catch (err) {
      return new Response(`Could not read that track: ${(err as Error).message}`, { status: 500 });
    }
  });
}

app.whenReady().then(() => {
  startupLog(`app ready ${Date.now() - startedAt}ms`);
  startupLog(`low-memory mode ${lowMemory ? 'on' : 'off'}`);
  if (lowMemory) session.defaultSession.setSpellCheckerEnabled(false);
  registerMusicProtocol();
  registerRecordingProtocol();
  // Screen/window capture for Record Studio: only a source picked in the Studio is granted.
  installDisplayMediaHandler();
  registerIpc(() => mainWindow);
  createWindow();
  // The window is already loading. Crash reporting, the recordings migration and the global
  // hotkey only have to be ready before the user does anything, so they run after the window
  // starts instead of holding up its first paint.
  try {
    crashReporter.start({
      productName: 'Infinity Launcher',
      companyName: 'Infinity',
      submitURL: '',
      uploadToServer: false,
      compress: false
    });
  } catch (error) {
    logCrash('main:crashReporter', error);
  }
  // Move any recordings from the old <Videos>/Infinity Studio folder into the workspace.
  const migration = migrateLegacyRecordings();
  setMigrationResult(migration);
  if (migration.moved.length || migration.legacyUsed) {
    startupLog(`recordings: migrated ${migration.moved.length} file(s)` + (migration.failed.length ? `, ${migration.failed.length} failed` : ''));
  }
  // Before any Bedrock session: Right Shift must be able to open the HUD, not only hide it.
  installGlobalHotkeys();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => {
  disposeOverlay();
  stopActiveRecording();
});

app.on('render-process-gone', (_event, _contents, details) => {
  logCrash('renderer:gone', details);
});

app.on('child-process-gone', (_event, details) => {
  logCrash('child:gone', details);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    void stopAllServers();
    app.quit();
  }
});
