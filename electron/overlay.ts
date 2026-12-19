import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { BrowserWindow, app, globalShortcut, screen } from 'electron';
import {
  beginSession,
  endSession,
  sessionRecordingStarted,
  sessionRecordingStopped,
  type ActiveSession
} from './services/recording';
import { bedrockProcessRunning } from './services/bedrock';

// ---------------------------------------------------------------------------
// Create Studio HUD — a small transparent always-on-top window that sits over
// the game while a Bedrock session runs.
//
// It is an ordinary Electron window: no injection, no hooking, no interaction
// with the game. It is click-through and never takes focus, so it cannot
// disturb play. Everything it shows is measured by the launcher (session time,
// recording time), not read out of the game.
// ---------------------------------------------------------------------------

export interface OverlayState {
  open: boolean;
  edition: string;
  instanceName: string;
  sessionStarted: number | null;
  recording: boolean;
  recordingStarted: number | null;
  hotkey: string;
}

export interface OverlaySnapshot extends OverlayState {
  playtimeMs: number;
  recordingMs: number;
}

const WIDTH = 272;
const HEIGHT = 142;

let overlayWindow: BrowserWindow | null = null;
let nativeProcess: ChildProcess | null = null;
// The fallback HUD's own session journal. The native host writes its own, so this stays null there.
let session: ActiveSession | null = null;
let registeredAccelerators: string[] = [];
let hotkeyLabel = 'Alt+Shift';
let hotkeyAccelerator: string | null = null;
let hotkeyError = '';

function hotkeyLabelFn(): string { return hotkeyLabel; }

let state: OverlayState = {
  open: false,
  edition: 'Bedrock',
  instanceName: '',
  sessionStarted: null,
  recording: false,
  recordingStarted: null,
  hotkey: hotkeyLabel
};

/** What the Studio tab shows: whether the native build exists and is running. */
export function nativeOverlayInfo(): {
  available: boolean;
  path: string | null;
  sizeBytes?: number;
  builtAt?: number;
  running: boolean;
} {
  const binary = nativeOverlayPath();
  if (!binary) return { available: false, path: null, running: false };
  try {
    const stat = fs.statSync(binary);
    return { available: true, path: binary, sizeBytes: stat.size, builtAt: stat.mtimeMs, running: !!nativeProcess };
  } catch {
    return { available: false, path: null, running: false };
  }
}

export function nativeOverlayPath(): string | null {
  const candidates: string[] = [
    path.join(app.getAppPath(), 'native', 'infinity-overlay', 'build', 'infinity-overlay.exe'),
    path.join(app.getAppPath(), 'native', 'infinity-overlay', 'infinity-overlay.exe'),
    // dist-electron/ sits in the project root in a dev build; a test harness may boot the app from
    // elsewhere, so resolve relative to this module as well.
    path.resolve(__dirname, '..', 'native', 'infinity-overlay', 'build', 'infinity-overlay.exe'),
    process.resourcesPath
      ? path.join(process.resourcesPath, 'native', 'infinity-overlay', 'infinity-overlay.exe')
      : ''
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
        return null;
}

export function overlaySnapshot(): OverlaySnapshot {
  const now = Date.now();
  return {
    ...state,
    playtimeMs: state.sessionStarted ? now - state.sessionStarted : 0,
    recordingMs: state.recording && state.recordingStarted ? now - state.recordingStarted : 0
  };
}

function push(): void {
  const snapshot = overlaySnapshot();

  if (nativeProcess?.stdin?.writable) {
    const name = (snapshot.instanceName || 'Bedrock session').replace(/[|\r\n]/g, ' ');
    nativeProcess.stdin.write(
      `state|open=${snapshot.open ? 1 : 0}` +
        `|rec=${snapshot.recording ? 1 : 0}` +
        `|recStart=${snapshot.recordingStarted ?? 0}` +
        `|sessionStart=${snapshot.sessionStarted ?? 0}` +
        `|name=${name}\n`
    );
    return;
  }

  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  overlayWindow.webContents.send('overlay:state', snapshot);
}

function unregisterHotkeys(): void {
  for (const accelerator of registeredAccelerators) {
    try {
      globalShortcut.unregister(accelerator);
    } catch {
      /* already gone */
    }
  }
  registeredAccelerators = [];
}

/**
 * The overlay shortcut is registered once, at startup, so Right Shift opens the HUD instead of only
 * working while the HUD is already open. Pressing it during a Bedrock session toggles the HUD;
 * outside a session it does nothing, so it never appears over unrelated applications.
 */
function registerHotkeys(): void {
  if (registeredAccelerators.length) return;

  const toggle = () => {
    void toggleFromHotkey();
  };
  const record = () => toggleRecording();

  // Right Shift is what the in-game client uses, but Windows only lets us take
  // whole keys globally. Try it, and fall back to a combination that does not
  // swallow a typing key if Electron rejects it.
  for (const candidate of ['RightShift', 'Alt+Shift', 'CommandOrControl+Shift+H']) {
    let ok = false;
    try {
      ok = globalShortcut.register(candidate, toggle);
    } catch {
      ok = false;
    }
    if (ok) {
      registeredAccelerators.push(candidate);
      hotkeyAccelerator = candidate;
      hotkeyLabel = candidate === 'RightShift' ? 'Right Shift' : candidate === 'Alt+Shift' ? 'Alt+Shift' : 'Ctrl+Shift+H';
      hotkeyError = '';
      break;
    }
  }
  if (!hotkeyAccelerator) hotkeyError = 'Windows refused the overlay shortcut — pick another one in Settings.';

  // Plain F3 belongs to the game's own debug screen, so Create Studio uses Alt+F3.
  try {
    if (globalShortcut.register('Alt+F3', record)) registeredAccelerators.push('Alt+F3');
  } catch {
    /* unavailable */
  }

  state.hotkey = hotkeyLabel;
}

function overlayHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0;padding:0;font-family:"Segoe UI",system-ui,sans-serif}
  html,body{width:100%;height:100%;background:transparent;overflow:hidden;user-select:none}
  .hud{height:100%;display:flex;flex-direction:column;gap:5px;padding:11px 13px;border-radius:14px;
       background:rgba(10,8,18,.82);border:1px solid rgba(168,85,247,.42);
       box-shadow:0 10px 30px rgba(0,0,0,.45);color:#e9e4ff}
  .top{display:flex;align-items:center;justify-content:space-between}
  .brand{font-size:10px;font-weight:700;letter-spacing:.22em;color:#a78bfa}
  .chip{font-size:9px;letter-spacing:.12em;padding:2px 6px;border-radius:99px;
        border:1px solid rgba(168,85,247,.4);color:#c4b5fd}
  .timer{font-size:29px;font-weight:700;line-height:1;letter-spacing:.05em;font-variant-numeric:tabular-nums}
  .timer.idle{color:#6f6a85}
  .row{display:flex;align-items:center;gap:7px;font-size:11px;color:#b9b2d4}
  .dot{width:8px;height:8px;border-radius:99px;background:#4b4460;flex:none}
  .dot.on{background:#4ade80;box-shadow:0 0 8px rgba(74,222,128,.85);animation:pulse 1.2s infinite}
  @keyframes pulse{50%{opacity:.35}}
  .game{font-size:10.5px;color:#cbbff5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .hint{font-size:9.5px;color:#7c7497;letter-spacing:.02em;margin-top:auto}
  </style></head><body>
  <div class="hud">
    <div class="top"><span class="brand">INFINITY</span><span class="chip">CREATE STUDIO</span></div>
    <div class="timer idle" id="timer">00:00</div>
    <div class="row"><span class="dot" id="dot"></span><span id="status">Not recording</span></div>
    <div class="game" id="game">&nbsp;</div>
    <div class="hint" id="hint">&nbsp;</div>
  </div>
  <script>
    var st = null;
    function pad(n){ return n < 10 ? '0' + n : '' + n; }
    function fmt(ms){
      if (!ms || ms < 0) ms = 0;
      var s = Math.floor(ms / 1000), m = Math.floor(s / 60), h = Math.floor(m / 60);
      return h > 0 ? pad(h) + ':' + pad(m % 60) + ':' + pad(s % 60) : pad(m) + ':' + pad(s % 60);
    }
    function paint(){
      if (!st) return;
      var rec = !!st.recording;
      var timer = document.getElementById('timer');
      timer.textContent = rec ? fmt(st.recordingMs) : '00:00';
      timer.className = 'timer' + (rec ? '' : ' idle');
      document.getElementById('dot').className = 'dot' + (rec ? ' on' : '');
      document.getElementById('status').textContent = rec ? 'Recording' : 'Not recording';
      var name = st.instanceName || (st.edition + ' session');
      document.getElementById('game').textContent = name + ' · ' + fmt(st.playtimeMs);
      document.getElementById('hint').textContent =
        (st.hotkey || 'Alt+Shift') + ' hide · Alt+F3 record';
    }
    if (window.overlay) window.overlay.onState(function (s) { st = s; paint(); });
    setInterval(function () {
      if (!st) return;
      var now = Date.now();
      if (st.recording && st.recordingStarted) st.recordingMs = now - st.recordingStarted;
      if (st.sessionStarted) st.playtimeMs = now - st.sessionStarted;
      paint();
    }, 500);
  </script></body></html>`;
}

/** Creates (or re-shows) the HUD for a session. */
export function startBedrockOverlay(instanceName = 'Bedrock session'): {
  ok: boolean;
  hotkey: string;
  snapshot: OverlaySnapshot;
} {
  const native = nativeOverlayPath();
  if (native) {
    if (!nativeProcess) {
      nativeProcess = spawn(native, [], { stdio: ['pipe', 'ignore', 'ignore'] });
      nativeProcess.on('exit', () => {
        nativeProcess = null;
      });
      nativeProcess.on('error', () => {
        nativeProcess = null;
      });
    }
    state.open = true;
    state.edition = 'Bedrock';
    state.instanceName = instanceName || state.instanceName || 'Bedrock session';
    if (!state.sessionStarted) state.sessionStarted = Date.now();
    registerHotkeys();
    push();
    return { ok: true, hotkey: hotkeyLabel, snapshot: overlaySnapshot() };
  }

  if (overlayWindow && !overlayWindow.isDestroyed()) {
    state.instanceName = instanceName || state.instanceName;
    state.open = true;
    if (!session) session = beginSession(state.instanceName);
    overlayWindow.showInactive();
    push();
    return { ok: true, hotkey: hotkeyLabel, snapshot: overlaySnapshot() };
  }

  const display = screen.getPrimaryDisplay();
  const originX = display.bounds.x + display.workAreaSize.width - WIDTH - 24;
  const originY = display.bounds.y + 24;

  overlayWindow = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    x: Math.max(display.bounds.x, originX),
    y: originY,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'overlay-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Click-through: the HUD can never steal a click from the game.
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });

  overlayWindow.on('closed', () => {
    if (session) {
      endSession(session);
      session = null;
    }
    overlayWindow = null;
    state.open = false;
    state.recording = false;
    state.recordingStarted = null;
  });

  overlayWindow.webContents.on('did-finish-load', () => {
    push();
    overlayWindow?.showInactive();
  });

  void overlayWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(overlayHtml()));

  state.open = true;
  state.edition = 'Bedrock';
  state.instanceName = instanceName || 'Bedrock session';
  if (!state.sessionStarted) state.sessionStarted = Date.now();
  if (!session) session = beginSession(state.instanceName);
  registerHotkeys();

  return { ok: true, hotkey: hotkeyLabel, snapshot: overlaySnapshot() };
}

export function stopBedrockOverlay(): OverlaySnapshot {
  // The shortcut stays registered: Right Shift must be able to open the HUD again for the next session.
  if (nativeProcess) {
    nativeProcess.kill();
    nativeProcess = null;
  } else if (session) {
    endSession(session);
    session = null;
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.destroy();
  }
  overlayWindow = null;
  state = {
    open: false,
    edition: 'Bedrock',
    instanceName: '',
    sessionStarted: null,
    recording: false,
    recordingStarted: null,
    hotkey: hotkeyLabel
  };
  return overlaySnapshot();
}

/** What the UI shows about the global shortcut: whether it exists and what it is bound to. */
export function hotkeyState(): {
  accelerator: string | null;
  label: string;
  registered: boolean;
  error: string;
} {
  return { accelerator: hotkeyAccelerator, label: hotkeyLabel, registered: !!hotkeyAccelerator, error: hotkeyError };
}

/** Called once at startup so the shortcut exists before any Bedrock session. */
export function installGlobalHotkeys(): void {
  registerHotkeys();
}

/**
 * The shortcut path: hide an open HUD, or open it only when Bedrock is actually running. A press
 * with no game running reports why instead of showing an overlay over unrelated windows.
 */
export async function toggleFromHotkey(): Promise<{ ok: boolean; reason?: string; snapshot: OverlaySnapshot }> {
  if (state.open) {
    toggleOverlay();
    return { ok: true, snapshot: overlaySnapshot() };
  }
  const running = await bedrockProcessRunning();
  if (!running) {
    hotkeyError = 'Bedrock is not running — the HUD only opens during a Bedrock session.';
    return { ok: false, reason: hotkeyError, snapshot: overlaySnapshot() };
  }
  hotkeyError = '';
  startBedrockOverlay('Bedrock session');
  return { ok: true, snapshot: overlaySnapshot() };
}

export function toggleOverlay(): OverlaySnapshot {
  if (nativeProcess) {
    state.open = !state.open;
    push();
    return overlaySnapshot();
  }
  if (!overlayWindow || overlayWindow.isDestroyed()) return overlaySnapshot();
  if (state.open) {
    overlayWindow.hide();
    state.open = false;
  } else {
    overlayWindow.showInactive();
    state.open = true;
  }
  push();
  return overlaySnapshot();
}

export function toggleRecording(): OverlaySnapshot {
  state.recording = !state.recording;
  state.recordingStarted = state.recording ? Date.now() : null;
  // The native host watches this state line and writes its own journal; the fallback HUD does not
  // exist as a separate process, so the launcher journals the recording segment itself.
  if (!nativeProcess && session) {
    if (state.recording) sessionRecordingStarted(session);
    else sessionRecordingStopped(session);
  }
  push();
  return overlaySnapshot();
}

export function disposeOverlay(): void {
  unregisterHotkeys();
  if (nativeProcess) {
    nativeProcess.kill();
    nativeProcess = null;
  }
}
