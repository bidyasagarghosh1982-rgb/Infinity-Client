// Real video recording storage for Record Studio.
//
// The renderer owns the capture stream (Chromium's display capture + MediaRecorder). This module is
// the only thing that touches the filesystem: it opens one destination file per recording, appends
// the encoded chunks as they arrive, then finalizes and verifies the file before reporting success.
//
// Nothing is ever reported as saved until the stream is closed and the file on disk is non-empty.

import { BrowserWindow, app, desktopCapturer, dialog, ipcMain, protocol, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { serveMediaFile } from './mediaFile';
import { getState, updateState, dataDir } from '../store';

export interface RecordingSettings {
  /** Empty means the Infinity workspace recordings folder (<userdata>/infinity/recordings). */
  directory: string;
  fps: number;
  quality: 'low' | 'balanced' | 'high';
  resolution: 'source' | '1080p' | '720p' | '480p';
  lowEnd: boolean;
  desktopAudio: boolean;
  mic: boolean;
  micDeviceId: string;
  micVolume: number;
  desktopVolume: number;
  muted: boolean;
}

export const DEFAULT_RECORDING_SETTINGS: RecordingSettings = {
  directory: '',
  fps: 30,
  quality: 'balanced',
  resolution: 'source',
  lowEnd: false,
  desktopAudio: true,
  mic: false,
  micDeviceId: '',
  micVolume: 1,
  desktopVolume: 1,
  muted: false
};

export interface CaptureSource {
  id: string;
  name: string;
  kind: 'screen' | 'window';
  displayId: string | null;
  thumbnail: string | null;
  appIcon: string | null;
}

export interface RecordingEntry {
  id: string;
  file: string;
  name: string;
  size: number;
  created: number;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  audio: boolean;
  scene: string | null;
  thumbnail: string | null;
}

export interface SavedRecording {
  ok: true;
  id: string;
  file: string;
  name: string;
  size: number;
  durationMs: number;
  width: number | null;
  height: number | null;
}

const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mkv', '.mov']);
// Containers Chromium decodes on its own. MKV is never decodable in-app, and MOV only plays when
// the file is really MP4 with a .mov name, so both go to the system player instead.
const INLINE_EXTENSIONS = new Set(['.mp4', '.webm']);
const MIN_FREE_BYTES = 200 * 1024 * 1024;

const VIDEO_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska'
};

export function videoMimeFor(file: string): string {
  return VIDEO_MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

function stateSettings(): RecordingSettings {
  const stored = (getState().settings as unknown as { recording?: Partial<RecordingSettings> }).recording;
  return { ...DEFAULT_RECORDING_SETTINGS, ...(stored || {}) };
}

export function legacyDirectory(): string {
  try {
    return path.join(app.getPath('videos'), 'Infinity Studio');
  } catch {
    return path.join(app.getPath('home'), 'Infinity Studio');
  }
}

function defaultDirectory(): string {
  return path.join(dataDir(), 'recordings');
}

/** Absolute output directory; created on demand. */
export function recordingDirectory(): string {
  const configured = stateSettings().directory.trim();
  return configured || defaultDirectory();
}

/** Migrate recordings from the old Videos folder to the workspace recordings folder.
 * Called once at startup; best-effort, never throws.
 */
export function migrateLegacyRecordings(): { moved: string[]; failed: string[]; legacyUsed: boolean } {
  const legacy = legacyDirectory();
  const target = defaultDirectory();
  const result = { moved: [] as string[], failed: [] as string[], legacyUsed: false };
  try {
    if (!fs.existsSync(legacy)) return result;
    const entries = fs.readdirSync(legacy, { withFileTypes: true });
    const videoFiles = entries
      .filter((e) => e.isFile() && /\.(mp4|webm|mkv|mov)$/i.test(e.name))
      .map((e) => path.join(legacy, e.name));
    if (videoFiles.length === 0 && !fs.readdirSync(legacy).some((n) => n.endsWith('.infinity.json') || n.endsWith('.thumb.jpg'))) {
      return result;
    }
    result.legacyUsed = true;
    fs.mkdirSync(target, { recursive: true });
    for (const src of videoFiles) {
      try {
        const dest = path.join(target, path.basename(src));
        if (fs.existsSync(dest)) {
          // rename collides: move to a subfolder instead of overwriting.
          const moved = path.join(target, 'migrated', path.basename(src));
          fs.mkdirSync(path.dirname(moved), { recursive: true });
          fs.renameSync(src, moved);
          result.moved.push(moved);
        } else {
          fs.renameSync(src, dest);
          result.moved.push(dest);
        }
      } catch (err) {
        result.failed.push(`${path.basename(src)}: ${(err as Error).message}`);
      }
    }
    // Clean up empty sidecar/thumbnail files leftover in legacy.
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (entry.name.endsWith('.infinity.json') || entry.name.endsWith('.thumb.jpg')) {
        try {
          const legacySidecar = path.join(legacy, entry.name);
          const videoBase = entry.name.replace(/\.(infinity|thumb)\.(json|jpe?g)$/i, '');
          if (!fs.existsSync(path.join(target, videoBase + '.mp4')) &&
              !fs.existsSync(path.join(target, videoBase + '.webm')) &&
              !fs.existsSync(path.join(target, videoBase + '.mkv')) &&
              !fs.existsSync(path.join(target, videoBase + '.mov'))) {
            fs.rmSync(legacySidecar, { force: true });
          }
        } catch {}
      }
    }
  } catch {
    /* migration must never break the launcher */
  }
  return result;
}

function ensureDirectory(): string {
  const dir = recordingDirectory();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function freeBytes(dir: string): number | null {
  try {
    const stats = fs.statfsSync(dir);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return null;
  }
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function stamp(date = new Date()): string {
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

function slug(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9 _-]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 40);
}

function extensionFor(mime: string): string {
  return mime.includes('mp4') ? '.mp4' : mime.includes('webm') ? '.webm' : '.mkv';
}

/** No overwriting: a taken name gets a numeric suffix. */
function uniqueFile(dir: string, stem: string, ext: string): string {
  let candidate = path.join(dir, `${stem}${ext}`);
  for (let n = 2; fs.existsSync(candidate); n += 1) {
    candidate = path.join(dir, `${stem}-${n}${ext}`);
  }
  return candidate;
}

function sidecarFor(file: string): string {
  const ext = path.extname(file);
  return path.join(path.dirname(file), `${path.basename(file, ext)}.infinity.json`);
}

function thumbFor(file: string): string {
  const ext = path.extname(file);
  return path.join(path.dirname(file), `${path.basename(file, ext)}.thumb.jpg`);
}

function dataUrl(file: string): string | null {
  try {
    const buf = fs.readFileSync(file);
    if (!buf.length || buf.length > 900_000) return null;
    return `data:image/jpeg;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Capture sources
// ---------------------------------------------------------------------------

export async function listCaptureSources(): Promise<CaptureSource[]> {
  const sources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 180 },
    fetchWindowIcons: true
  });
  return sources.map((source) => ({
    id: source.id,
    name: source.name || (source.id.startsWith('screen') ? 'Display' : 'Window'),
    kind: source.id.startsWith('screen') ? 'screen' : 'window',
    displayId: source.display_id || null,
    thumbnail: source.thumbnail.isEmpty() ? null : source.thumbnail.toDataURL(),
    appIcon: source.appIcon && !source.appIcon.isEmpty() ? source.appIcon.toDataURL() : null
  }));
}

/** What the next getDisplayMedia() call is allowed to capture. Cleared once used. */
let pendingRequest: { sourceId: string; audio: boolean } | null = null;

/**
 * Installs the display-media handler that backs getDisplayMedia() in the renderer. Only a source the
 * user picked in Record Studio is ever granted; any other request is denied instead of silently
 * capturing the screen.
 */
export function installDisplayMediaHandler(): void {
  try {
    session.defaultSession.setDisplayMediaRequestHandler(
      (_request, callback) => {
        const pending = pendingRequest;
        pendingRequest = null;
        if (!pending) {
          callback({});
          return;
        }
        desktopCapturer
          .getSources({ types: ['screen', 'window'] })
          .then((sources) => {
            const chosen = sources.find((source) => source.id === pending.sourceId);
            if (!chosen) {
              callback({});
              return;
            }
            // Windows loopback captures the machine's own output. Elsewhere desktop audio is not
            // offered, so the recording falls back to the microphone (or silence).
            const loopback = pending.audio && process.platform === 'win32';
            try {
              callback(loopback ? { video: chosen, audio: 'loopback' } : { video: chosen });
            } catch {
              callback({ video: chosen });
            }
          })
          .catch(() => callback({}));
      },
      { useSystemPicker: false }
    );
  } catch {
    /* an older Electron without the handler: the renderer reports the failure honestly */
  }
}

// ---------------------------------------------------------------------------
// Writer
// ---------------------------------------------------------------------------

interface ActiveRecording {
  id: string;
  file: string;
  stream: fs.WriteStream;
  bytes: number;
  startedAt: number;
  mime: string;
  sourceName: string;
  scene: string;
}

let active: ActiveRecording | null = null;
let migrationResult: { moved: string[]; failed: string[]; legacyUsed: boolean } | null = null;

export function isRecording(): boolean {
  return !!active;
}

/** Set the migration result so recordingState() can report it. Called once after migrateLegacyRecordings(). */
export function setMigrationResult(result: { moved: string[]; failed: string[]; legacyUsed: boolean }): void {
  migrationResult = result;
}

async function begin(payload: {
  sourceId: string;
  mime: string;
  scene?: string;
  sourceName?: string;
  audio?: boolean;
}): Promise<{ ok: boolean; id?: string; file?: string; name?: string; freeBytes?: number | null; error?: string }> {
  if (active) return { ok: false, error: 'A recording is already in progress.' };
  if (!payload?.sourceId) return { ok: false, error: 'Choose a capture source first.' };
  if (!payload.mime) return { ok: false, error: 'No recording format is available on this machine.' };

  try {
    const dir = ensureDirectory();
    const free = freeBytes(dir);
    if (free !== null && free < MIN_FREE_BYTES) {
      return { ok: false, error: `Not enough free disk space in ${dir} — free some space and try again.` };
    }

    const ext = extensionFor(payload.mime);
    const scene = slug(payload.scene || 'Recording') || 'Recording';
    const stem = `Infinity-Studio-${scene}-${stamp()}`;
    const file = uniqueFile(dir, stem, ext);

    // 'wx' refuses to truncate an existing file: a name clash can never overwrite a recording.
    const stream = fs.createWriteStream(file, { flags: 'wx' });
    await once(stream, 'open');

    const id = randomUUID();
    active = {
      id,
      file,
      stream,
      bytes: 0,
      startedAt: Date.now(),
      mime: payload.mime,
      sourceName: payload.sourceName || '',
      scene: payload.scene || ''
    };
    pendingRequest = { sourceId: payload.sourceId, audio: payload.audio !== false };

    // A real frame of the source becomes the history thumbnail.
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 640, height: 360 }
      });
      const source = sources.find((s) => s.id === payload.sourceId);
      if (source && !source.thumbnail.isEmpty()) {
        fs.writeFileSync(thumbFor(file), source.thumbnail.toJPEG(82));
      }
    } catch {
      /* thumbnail is optional */
    }

    return {
      ok: true,
      id,
      file,
      name: path.basename(file),
      freeBytes: free
    };
  } catch (err) {
    return { ok: false, error: `Could not create the recording file: ${(err as Error).message}` };
  }
}

async function writeChunk(id: string, data: Uint8Array | ArrayBuffer | Buffer): Promise<number> {
  if (!active || active.id !== id) throw new Error('That recording is no longer open.');
  const chunk = Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : (data as Uint8Array));
  if (!chunk.length) return active.bytes;
  active.bytes += chunk.length;
  if (!active.stream.write(chunk)) {
    await once(active.stream, 'drain');
  }
  return active.bytes;
}

async function finish(
  id: string,
  meta?: { durationMs?: number; width?: number | null; height?: number | null; audio?: boolean }
): Promise<SavedRecording | { ok: false; error: string }> {
  if (!active || active.id !== id) return { ok: false, error: 'That recording is no longer open.' };
  const recording = active;
  active = null;

  try {
    await new Promise<void>((resolve, reject) => {
      recording.stream.once('error', reject);
      recording.stream.end(() => resolve());
    });

    const size = fs.existsSync(recording.file) ? fs.statSync(recording.file).size : 0;
    if (size < 1024) {
      try {
        fs.unlinkSync(recording.file);
      } catch {
        /* nothing to remove */
      }
      return {
        ok: false,
        error: 'The recording produced no video data (the capture source may have closed). Nothing was saved.'
      };
    }

    const durationMs =
      Number(meta?.durationMs) > 0 ? Math.round(Number(meta?.durationMs)) : Date.now() - recording.startedAt;

    fs.writeFileSync(
      sidecarFor(recording.file),
      JSON.stringify(
        {
          version: 1,
          durationMs,
          width: meta?.width ?? null,
          height: meta?.height ?? null,
          audio: !!meta?.audio,
          mime: recording.mime,
          scene: recording.scene,
          source: recording.sourceName,
          createdAt: recording.startedAt
        },
        null,
        2
      ),
      'utf8'
    );

    return {
      ok: true,
      id,
      file: recording.file,
      name: path.basename(recording.file),
      size,
      durationMs,
      width: meta?.width ?? null,
      height: meta?.height ?? null
    };
  } catch (err) {
    return { ok: false, error: `Could not finalize the recording: ${(err as Error).message}` };
  }
}

/**
 * App shutdown: close the destination stream so the bytes already written stay on disk. The file
 * keeps its real size; history lists it with no duration sidecar rather than pretending it is a
 * complete session.
 */
export function stopActiveRecording(): void {
  if (!active) return;
  const recording = active;
  active = null;
  try {
    recording.stream.end();
  } catch {
    /* the process is going away */
  }
}

async function cancel(id: string): Promise<{ ok: boolean }> {
  if (!active || active.id !== id) return { ok: false };
  const recording = active;
  active = null;
  try {
    recording.stream.destroy();
    fs.rmSync(recording.file, { force: true });
    fs.rmSync(sidecarFor(recording.file), { force: true });
    fs.rmSync(thumbFor(recording.file), { force: true });
  } catch {
    /* best effort */
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

export function listRecordings(): RecordingEntry[] {
  const dir = recordingDirectory();
  let files: string[] = [];
  try {
    files = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
      .map((entry) => path.join(dir, entry.name));
  } catch {
    return [];
  }

  const entries: RecordingEntry[] = [];
  for (const file of files.slice(0, 200)) {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      continue;
    }
    let meta: any = null;
    try {
      meta = JSON.parse(fs.readFileSync(sidecarFor(file), 'utf8'));
    } catch {
      meta = null;
    }
    entries.push({
      id: path.basename(file),
      file,
      name: path.basename(file),
      size: stat.size,
      created: Number(meta?.createdAt) || stat.birthtimeMs || stat.mtimeMs,
      durationMs: Number(meta?.durationMs) > 0 ? Number(meta.durationMs) : null,
      width: Number(meta?.width) > 0 ? Number(meta.width) : null,
      height: Number(meta?.height) > 0 ? Number(meta.height) : null,
      audio: !!meta?.audio,
      scene: typeof meta?.scene === 'string' && meta.scene ? meta.scene : null,
      thumbnail: dataUrl(thumbFor(file))
    });
  }
  return entries.sort((a, b) => b.created - a.created);
}

function safeName(input: string): string {
  return input
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
}

export function renameRecording(file: string, requested: string): { ok: boolean; file?: string; error?: string } {
  const dir = recordingDirectory();
  const current = path.resolve(file);
  if (path.dirname(current) !== path.resolve(dir)) return { ok: false, error: 'That file is not in the recordings folder.' };
  const name = safeName(requested || '');
  if (!name) return { ok: false, error: 'Give the recording a name.' };

  const ext = path.extname(current);
  const stem = name.toLowerCase().endsWith(ext.toLowerCase()) ? name.slice(0, -ext.length) : name;
  const target = uniqueFile(dir, stem, ext);
  if (path.resolve(target) === current) return { ok: true, file: current };
  try {
    fs.renameSync(current, target);
    for (const sibling of [
      [sidecarFor(current), sidecarFor(target)],
      [thumbFor(current), thumbFor(target)]
    ]) {
      if (fs.existsSync(sibling[0])) fs.renameSync(sibling[0], sibling[1]);
    }
    return { ok: true, file: target };
  } catch (err) {
    return { ok: false, error: `Could not rename that recording: ${(err as Error).message}` };
  }
}

export async function removeRecording(file: string): Promise<{ ok: boolean; error?: string }> {
  const dir = recordingDirectory();
  const target = path.resolve(file);
  if (path.dirname(target) !== path.resolve(dir)) return { ok: false, error: 'That file is not in the recordings folder.' };
  if (active && path.resolve(active.file) === target) {
    return { ok: false, error: 'Stop the recording before deleting it.' };
  }
  try {
    await shell.trashItem(target);
    try {
      fs.rmSync(sidecarFor(target), { force: true });
      fs.rmSync(thumbFor(target), { force: true });
    } catch {
      /* optional companions */
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `Could not delete that recording: ${(err as Error).message}` };
  }
}

function saveScreenshot(buffer: Uint8Array | ArrayBuffer): { ok: boolean; file?: string; error?: string } {
  try {
    const dir = ensureDirectory();
    const file = uniqueFile(dir, `Infinity-Studio-Screenshot-${stamp()}`, '.png');
    fs.writeFileSync(file, Buffer.from(buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : buffer), { flag: 'wx' });
    if (fs.statSync(file).size < 64) {
      fs.rmSync(file, { force: true });
      return { ok: false, error: 'The screenshot came back empty.' };
    }
    return { ok: true, file };
  } catch (err) {
    return { ok: false, error: `Could not save the screenshot: ${(err as Error).message}` };
  }
}

export function recordingState(): {
  settings: RecordingSettings;
  directory: string;
  freeBytes: number | null;
  recording: boolean;
  migrated: { moved: string[]; failed: string[]; legacyUsed: boolean } | null;
} {
  const directory = recordingDirectory();
  // statfs on a folder that does not exist yet returns null, which used to show "unknown" free
  // space on a fresh install. Create it before measuring instead.
  try {
    fs.mkdirSync(directory, { recursive: true });
  } catch {
    /* a removed or read-only drive is reported as unknown free space, not as a crash */
  }
  return {
    settings: stateSettings(),
    directory,
    freeBytes: freeBytes(directory),
    recording: !!active,
    migrated: migrationResult
  };
}

// ---------------------------------------------------------------------------
// In-app playback
// ---------------------------------------------------------------------------

export interface RecordingPlayback {
  ok: boolean;
  /** infinity-recording:// URL, or null when the file cannot be served in-app. */
  url: string | null;
  mime: string;
  name: string;
  file: string;
  /** False for containers Chromium cannot decode (MKV/MOV): the system player handles those. */
  supported: boolean;
  error: string | null;
}

/**
 * Resolves the name in an infinity-recording:// URL to a file in the recordings folder. Only a
 * plain file name directly inside that folder resolves, so the scheme cannot reach anything else
 * on disk — no traversal, no absolute paths, no other directories.
 */
export function resolveRecordingFile(name: string): { path: string; mime: string } | null {
  const requested = String(name || '');
  const clean = path.basename(requested);
  if (!clean || clean !== requested || clean.startsWith('.')) return null;
  const dir = path.resolve(recordingDirectory());
  const file = path.resolve(dir, clean);
  if (path.dirname(file) !== dir) return null;
  if (!VIDEO_EXTENSIONS.has(path.extname(file).toLowerCase())) return null;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size <= 0) return null;
    return { path: file, mime: videoMimeFor(file) };
  } catch {
    return null;
  }
}

/** What the renderer needs to open a saved recording in the Studio player. Reads only. */
export function playbackFor(file: string): RecordingPlayback {
  const target = path.resolve(String(file || ''));
  const name = path.basename(target);
  const base: RecordingPlayback = {
    ok: false,
    url: null,
    mime: videoMimeFor(target),
    name,
    file: target,
    supported: false,
    error: null
  };
  if (!file || path.dirname(target) !== path.resolve(recordingDirectory())) {
    return { ...base, error: 'That file is not in the recordings folder.' };
  }
  if (!VIDEO_EXTENSIONS.has(path.extname(target).toLowerCase())) {
    return { ...base, error: 'That file is not a video the Studio can play.' };
  }
  const resolved = resolveRecordingFile(name);
  if (!resolved) {
    return { ...base, error: 'That recording is no longer on disk — it may have been moved or deleted.' };
  }
  return {
    ok: true,
    url: `infinity-recording://video/${encodeURIComponent(name)}`,
    mime: resolved.mime,
    name,
    file: target,
    supported: INLINE_EXTENSIONS.has(path.extname(target).toLowerCase()),
    error: null
  };
}

/**
 * Serves one saved recording by file name over infinity-recording://. Only files directly inside
 * the recordings folder resolve, and byte ranges are answered as 206 so the video element can
 * seek through a long take without reading the whole file first.
 */
export function registerRecordingProtocol(): void {
  protocol.handle('infinity-recording', (request) => {
    try {
      const url = new URL(request.url);
      const name = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      const recording = resolveRecordingFile(name);
      if (!recording) return new Response('Not a saved recording', { status: 404 });
      return serveMediaFile(request, recording.path, recording.mime);
    } catch (err) {
      return new Response(`Could not read that recording: ${(err as Error).message}`, { status: 500 });
    }
  });
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

export function registerRecordingIpc(): void {
  ipcMain.handle('recording:sources', () => listCaptureSources());
  ipcMain.handle('recording:state', () => recordingState());

  ipcMain.handle('recording:save-settings', (_e, patch: Partial<RecordingSettings>) => {
    const current = stateSettings();
    const next: RecordingSettings = {
      ...current,
      ...(patch || {}),
      fps: clampFps(Number(patch?.fps ?? current.fps)),
      quality: (['low', 'balanced', 'high'] as const).includes(patch?.quality as any)
        ? (patch!.quality as RecordingSettings['quality'])
        : current.quality,
      resolution: (['source', '1080p', '720p', '480p'] as const).includes(patch?.resolution as any)
        ? (patch!.resolution as RecordingSettings['resolution'])
        : current.resolution,
      micVolume: clampVolume(Number(patch?.micVolume ?? current.micVolume)),
      desktopVolume: clampVolume(Number(patch?.desktopVolume ?? current.desktopVolume))
    };
    updateState({ settings: { ...getState().settings, recording: next } as any });
    return recordingState();
  });

  ipcMain.handle('recording:choose-folder', async () => {
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null;
    const result = await dialog.showOpenDialog(win!, {
      title: 'Where should Infinity Studio save recordings?',
      defaultPath: recordingDirectory(),
      properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || !result.filePaths[0]) return { ok: false };
    const settings = stateSettings();
    updateState({ settings: { ...getState().settings, recording: { ...settings, directory: result.filePaths[0] } } as any });
    return { ok: true, directory: result.filePaths[0] };
  });

  ipcMain.handle('recording:open-video-folder', async () => {
    const dir = ensureDirectory();
    const failure = await shell.openPath(dir);
    return { path: dir, opened: !failure, error: failure || null };
  });

  ipcMain.handle('recording:begin', (_e, payload: any) => begin(payload));
  ipcMain.handle('recording:chunk', (_e, id: string, data: Uint8Array) => writeChunk(id, data));
  ipcMain.handle('recording:finish', (_e, id: string, meta: any) => finish(id, meta));
  ipcMain.handle('recording:cancel', (_e, id: string) => cancel(id));
  ipcMain.handle('recording:save-screenshot', (_e, data: Uint8Array) => saveScreenshot(data));

  ipcMain.handle('recording:history', () => listRecordings());
  // In-app playback: the renderer streams the file through infinity-recording:// instead of
  // handing it to another application. `recording:open-external` is the explicit fallback.
  ipcMain.handle('recording:play', (_e, file: string) => playbackFor(file));
  ipcMain.handle('recording:open-external', async (_e, file: string) => {
    const target = path.resolve(String(file || ''));
    if (!file || path.dirname(target) !== path.resolve(recordingDirectory())) {
      return { ok: false, error: 'That file is not in the recordings folder.' };
    }
    if (!fs.existsSync(target)) {
      return { ok: false, error: 'That recording is no longer on disk.' };
    }
    const failure = await shell.openPath(target);
    return { ok: !failure, error: failure || null };
  });
  ipcMain.handle('recording:reveal', (_e, file: string) => {
    shell.showItemInFolder(file);
    return true;
  });
  ipcMain.handle('recording:rename', (_e, file: string, name: string) => renameRecording(file, name));
  ipcMain.handle('recording:delete', (_e, file: string) => removeRecording(file));
}

function clampFps(value: number): number {
  if (!Number.isFinite(value)) return 30;
  return [15, 24, 30, 60].includes(Math.round(value)) ? Math.round(value) : 30;
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(0, Math.min(2, value));
}
