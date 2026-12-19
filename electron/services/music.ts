import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Record Studio's music library.
 *
 * The launcher never copies or moves the player's files: it indexes the folders they add (plus the
 * system Music folder on first open), and the main process streams a track by id through the
 * `infinity-music://` protocol. Playlists are just ids in `<dataDir>/music.json`, so renaming a
 * folder leaves the playlists intact and a deleted file simply drops out of the library.
 *
 * Electron-free on purpose: every function takes the data directory, which keeps it testable from
 * plain node.
 */

export const AUDIO_EXTENSIONS = [
  '.mp3',
  '.m4a',
  '.aac',
  '.flac',
  '.wav',
  '.ogg',
  '.oga',
  '.opus',
  '.wma',
  '.aiff',
  '.aif',
  '.alac'
];

/** Deep enough for Artist/Album/01 track folders, shallow enough to stay instant. */
const MAX_DEPTH = 4;
const MAX_FILES = 5000;
const CACHE_MS = 5000;
const RECENT_LIMIT = 50;
/** A cover must be an image, and we keep it small enough to hold many in one library. */
const ARTWORK_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'];

export interface MusicTrack {
  /** Stable id: sha1 of the normalised absolute path, first 20 hex characters. */
  id: string;
  path: string;
  title: string;
  artist: string;
  album: string;
  ext: string;
  sizeBytes: number;
  /** Root folder this track was found in, or null for a file added on its own. */
  folder: string | null;
  /** Cover art next to the file (or in its folder) as a data URL, or null when there is none. */
  artwork: string | null;
}

export interface MusicPlaylist {
  id: string;
  name: string;
  tracks: string[];
  createdAt: number;
  updatedAt: number;
}

/** How the player moves after the last track of a queue. */
export type RepeatMode = 'off' | 'all' | 'one';

export interface MusicQueue {
  ids: string[];
  index: number;
  shuffle: boolean;
  repeat: RepeatMode;
}

export interface MusicState {
  folders: string[];
  files: string[];
  playlists: MusicPlaylist[];
  volume: number;
  /** Track ids the user has favourited, in favourite order. */
  favourites: string[];
  /** Recently played ids, most recent first, capped at RECENT_LIMIT. */
  recent: { id: string; at: number }[];
}

export interface MusicLibrary {
  folders: string[];
  files: string[];
  tracks: MusicTrack[];
  errors: string[];
  volume: number;
  /** Track ids the user has favourited, in favourite order. */
  favourites: string[];
  /** Recently played tracks (full entries), most recent first, with the time each one played. */
  recent: (MusicTrack & { at: number })[];
}

function emptyState(): MusicState {
  return { folders: [], files: [], playlists: [], volume: 0.7, favourites: [], recent: [] };
}

export function musicStatePath(dataDir: string): string {
  return path.join(dataDir, 'music.json');
}

export function isAudioFile(file: string): boolean {
  return AUDIO_EXTENSIONS.includes(path.extname(file).toLowerCase());
}

/** Paths are compared case-insensitively on Windows, so the id ignores case too. */
export function trackId(filePath: string): string {
  return crypto.createHash('sha1').update(path.resolve(filePath).toLowerCase()).digest('hex').slice(0, 20);
}

export function mimeFor(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.mp3':
      return 'audio/mpeg';
    case '.m4a':
    case '.aac':
    case '.alac':
      return 'audio/mp4';
    case '.flac':
      return 'audio/flac';
    case '.wav':
      return 'audio/wav';
    case '.ogg':
    case '.oga':
      return 'audio/ogg';
    case '.opus':
      return 'audio/ogg';
    case '.wma':
      return 'audio/x-ms-wma';
    case '.aiff':
    case '.aif':
      return 'audio/aiff';
    default:
      return 'application/octet-stream';
  }
}

/** "01 - Artist - Title.mp3" → title "Title", artist "Artist". */
export function splitFileName(fileName: string): { title: string; artist: string } {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const withoutNumber = base.replace(/^\s*\d{1,3}\s*[-.)]\s*/, '').trim();
  const parts = withoutNumber.split(/\s+-\s+/);
  if (parts.length >= 2) {
    const artist = parts[0].trim();
    const title = parts.slice(1).join(' - ').trim();
    if (artist && title) return { title, artist };
  }
  return { title: withoutNumber || base || fileName, artist: '' };
}

function safeStat(file: string): fs.Stats | null {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

export function mimeForImage(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.avif':
      return 'image/avif';
    default:
      return 'image/jpeg';
  }
}

export function isArtworkFile(file: string): boolean {
  return ARTWORK_EXTENSIONS.includes(path.extname(file).toLowerCase());
}

/**
 * Cover art for a track: a well-known name in its folder (cover.jpg, folder.jpg, …) or a file
 * named after the track itself. Returns a data URL so the renderer never needs a path outside the
 * library, or null when there is no usable image.
 */
export function findArtwork(file: string, limitBytes = 2 * 1024 * 1024): string | null {
  const dir = path.dirname(file);
  const stem = path.basename(file, path.extname(file)).toLowerCase();
  const named = path.join(dir, `${stem}.jpg`);
  const candidates = [
    path.join(dir, 'cover.jpg'),
    path.join(dir, 'cover.jpeg'),
    path.join(dir, 'cover.png'),
    path.join(dir, 'cover.webp'),
    path.join(dir, 'folder.jpg'),
    path.join(dir, 'folder.png'),
    path.join(dir, 'front.jpg'),
    path.join(dir, 'album.jpg'),
    ...(path.resolve(named) === path.resolve(file) ? [] : [named])
  ];
  for (const candidate of candidates) {
    const stat = safeStat(candidate);
    if (!stat || stat.size === 0 || stat.size > limitBytes) continue;
    try {
      return `data:${mimeForImage(path.extname(candidate))};base64,${fs.readFileSync(candidate).toString('base64')}`;
    } catch {
      /* unreadable art is treated as no art */
    }
  }
  return null;
}

export function trackFromPath(file: string, folder: string | null): MusicTrack | null {
  if (!isAudioFile(file)) return null;
  const stat = safeStat(file);
  if (!stat) return null;
  const { title, artist } = splitFileName(path.basename(file));
  // Only a folder below the library root can name an artist or album: the root itself is a place
  // on disk, not a band.
  const parent = path.dirname(file);
  const inRoot = !folder || path.resolve(parent) === path.resolve(folder);
  const guessed = inRoot ? '' : path.basename(parent);
  return {
    id: trackId(file),
    path: path.resolve(file),
    title,
    artist: artist || guessed,
    album: guessed,
    ext: path.extname(file).toLowerCase(),
    sizeBytes: stat.size,
    folder,
    artwork: findArtwork(path.resolve(file))
  };
}

/** Depth-first walk that never throws on unreadable folders. */
function walk(dir: string, depth: number, out: string[], errors: string[], budget: { left: number }): void {
  if (depth > MAX_DEPTH || budget.left <= 0) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    errors.push(`${dir}: ${(err as Error).message}`);
    return;
  }
  for (const entry of entries) {
    if (budget.left <= 0) return;
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, depth + 1, out, errors, budget);
    } else if (entry.isFile() && isAudioFile(entry.name)) {
      out.push(full);
      budget.left--;
    }
  }
}

export function loadMusicState(dataDir: string, defaultFolder?: string): MusicState {
  const file = musicStatePath(dataDir);
  if (!fs.existsSync(file)) {
    const state = emptyState();
    if (defaultFolder && safeDirectory(defaultFolder)) state.folders.push(path.resolve(defaultFolder));
    return state;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<MusicState>;
    const state = emptyState();
    state.folders = (raw.folders || []).filter((folder) => typeof folder === 'string');
    state.files = (raw.files || []).filter((entry) => typeof entry === 'string');
    state.volume = typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1 ? raw.volume : 0.7;
    state.playlists = (raw.playlists || [])
      .filter(
        (playlist): playlist is MusicPlaylist =>
          !!playlist && typeof playlist.id === 'string' && typeof playlist.name === 'string'
      )
      .map((playlist) => ({
        id: playlist.id,
        name: playlist.name,
        tracks: Array.isArray(playlist.tracks) ? playlist.tracks.filter((id) => typeof id === 'string') : [],
        createdAt: Number(playlist.createdAt) || Date.now(),
        updatedAt: Number(playlist.updatedAt) || Date.now()
      }));
    state.favourites = (raw.favourites || []).filter((id) => typeof id === 'string');
    state.recent = (raw.recent || [])
      .filter(
        (entry): entry is { id: string; at: number } =>
          !!entry && typeof (entry as any).id === 'string' && typeof (entry as any).at === 'number'
      )
      .map((entry) => ({ id: entry.id, at: entry.at }))
      .slice(0, RECENT_LIMIT);
    return state;
  } catch {
    return emptyState();
  }
}

export function saveMusicState(dataDir: string, state: MusicState): void {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = musicStatePath(dataDir);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, file);
}

function safeDirectory(dir: string): boolean {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** Indexes every configured folder plus any single files added by hand. */
export function scanMusic(dataDir: string, options: { defaultFolder?: string } = {}): MusicLibrary {
  const firstRun = !fs.existsSync(musicStatePath(dataDir));
  const state = loadMusicState(dataDir, options.defaultFolder);
  // The system Music folder is seeded once and then remembered, so removing it stays removed.
  if (firstRun && state.folders.length) saveMusicState(dataDir, state);
  const errors: string[] = [];
  const tracks: MusicTrack[] = [];
  const seen = new Set<string>();

  for (const folder of state.folders) {
    if (!safeDirectory(folder)) {
      errors.push(`${folder} is no longer there`);
      continue;
    }
    const found: string[] = [];
    walk(folder, 0, found, errors, { left: MAX_FILES });
    for (const file of found) {
      const track = trackFromPath(file, folder);
      if (track && !seen.has(track.id)) {
        seen.add(track.id);
        tracks.push(track);
      }
    }
  }

  for (const file of state.files) {
    const track = trackFromPath(file, null);
    if (track && !seen.has(track.id)) {
      seen.add(track.id);
      tracks.push(track);
    }
  }

  tracks.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  const byId = new Map(tracks.map((track) => [track.id, track]));
  return {
    folders: state.folders,
    files: state.files,
    tracks,
    errors: dedupe(errors),
    volume: state.volume,
    favourites: state.favourites.filter((id) => byId.has(id)),
    recent: state.recent
      .map((entry) => {
        const track = byId.get(entry.id);
        return track ? { ...track, at: entry.at } : null;
      })
      .filter((track): track is MusicTrack & { at: number } => Boolean(track))
  };
}

function dedupe(values: string[]): string[] {
  return [...new Set(values)];
}

let cache: { dataDir: string; at: number; byId: Map<string, MusicTrack> } | null = null;

/** One track by id, for the streaming protocol. Never resolves a path the library does not own. */
export function resolveTrack(dataDir: string, id: string): MusicTrack | null {
  if (!/^[a-f0-9]{20}$/.test(id)) return null;
  const now = Date.now();
  if (!cache || cache.dataDir !== dataDir || now - cache.at > CACHE_MS) {
    const library = scanMusic(dataDir);
    cache = { dataDir: dataDir, at: now, byId: new Map(library.tracks.map((track) => [track.id, track])) };
  }
  return cache.byId.get(id) || null;
}

export function addFolder(dataDir: string, folder: string): MusicLibrary {
  const resolved = path.resolve(folder);
  if (!safeDirectory(resolved)) throw new Error(`${folder} is not a folder this PC can read.`);
  const state = loadMusicState(dataDir);
  if (!state.folders.some((existing) => path.resolve(existing).toLowerCase() === resolved.toLowerCase())) {
    state.folders.push(resolved);
    saveMusicState(dataDir, state);
  }
  return scanMusic(dataDir);
}

export function removeFolder(dataDir: string, folder: string): MusicLibrary {
  const state = loadMusicState(dataDir);
  const target = path.resolve(folder).toLowerCase();
  state.folders = state.folders.filter((existing) => path.resolve(existing).toLowerCase() !== target);
  saveMusicState(dataDir, state);
  return scanMusic(dataDir);
}

export function addFiles(dataDir: string, files: string[]): MusicLibrary {
  const state = loadMusicState(dataDir);
  const known = new Set(state.files.map((file) => path.resolve(file).toLowerCase()));
  let added = 0;
  for (const file of files) {
    if (!isAudioFile(file) || !safeStat(file)) continue;
    const resolved = path.resolve(file);
    if (known.has(resolved.toLowerCase())) continue;
    known.add(resolved.toLowerCase());
    state.files.push(resolved);
    added++;
  }
  if (added === 0 && files.length > 0) {
    const playable = files.some((file) => isAudioFile(file));
    throw new Error(
      playable ? 'Those files are already in the library.' : `Infinity plays ${AUDIO_EXTENSIONS.join(', ')} files.`
    );
  }
  saveMusicState(dataDir, state);
  return scanMusic(dataDir);
}

export function removeFile(dataDir: string, file: string): MusicLibrary {
  const state = loadMusicState(dataDir);
  const target = path.resolve(file).toLowerCase();
  state.files = state.files.filter((existing) => path.resolve(existing).toLowerCase() !== target);
  saveMusicState(dataDir, state);
  return scanMusic(dataDir);
}

// ------------------------------------------------------------------ playlists

export function listPlaylists(dataDir: string): MusicPlaylist[] {
  return loadMusicState(dataDir).playlists.sort((a, b) => a.createdAt - b.createdAt);
}

export function createPlaylist(dataDir: string, name: string): MusicPlaylist {
  const trimmed = String(name || '').trim();
  if (!trimmed) throw new Error('Give the playlist a name.');
  const state = loadMusicState(dataDir);
  const now = Date.now();
  const playlist: MusicPlaylist = { id: crypto.randomUUID(), name: trimmed.slice(0, 60), tracks: [], createdAt: now, updatedAt: now };
  state.playlists.push(playlist);
  saveMusicState(dataDir, state);
  return playlist;
}

export function renamePlaylist(dataDir: string, playlistId: string, name: string): MusicPlaylist {
  const trimmed = String(name || '').trim();
  if (!trimmed) throw new Error('Give the playlist a name.');
  const state = loadMusicState(dataDir);
  const playlist = state.playlists.find((entry) => entry.id === playlistId);
  if (!playlist) throw new Error('That playlist no longer exists.');
  playlist.name = trimmed.slice(0, 60);
  playlist.updatedAt = Date.now();
  saveMusicState(dataDir, state);
  return playlist;
}

export function deletePlaylist(dataDir: string, playlistId: string): MusicPlaylist[] {
  const state = loadMusicState(dataDir);
  state.playlists = state.playlists.filter((entry) => entry.id !== playlistId);
  saveMusicState(dataDir, state);
  return state.playlists;
}

export function addToPlaylist(dataDir: string, playlistId: string, ids: string[]): MusicPlaylist {
  const state = loadMusicState(dataDir);
  const playlist = state.playlists.find((entry) => entry.id === playlistId);
  if (!playlist) throw new Error('That playlist no longer exists.');
  for (const id of ids) {
    if (typeof id !== 'string' || !id) continue;
    if (!playlist.tracks.includes(id)) playlist.tracks.push(id);
  }
  playlist.updatedAt = Date.now();
  saveMusicState(dataDir, state);
  return playlist;
}

export function removeFromPlaylist(dataDir: string, playlistId: string, id: string): MusicPlaylist {
  const state = loadMusicState(dataDir);
  const playlist = state.playlists.find((entry) => entry.id === playlistId);
  if (!playlist) throw new Error('That playlist no longer exists.');
  playlist.tracks = playlist.tracks.filter((entry) => entry !== id);
  playlist.updatedAt = Date.now();
  saveMusicState(dataDir, state);
  return playlist;
}

/** Moves one entry, so a playlist can be reordered without rewriting it by hand. */
export function moveInPlaylist(dataDir: string, playlistId: string, from: number, to: number): MusicPlaylist {
  const state = loadMusicState(dataDir);
  const playlist = state.playlists.find((entry) => entry.id === playlistId);
  if (!playlist) throw new Error('That playlist no longer exists.');
  if (from < 0 || from >= playlist.tracks.length) throw new Error('That entry is not in the playlist.');
  const clamped = Math.max(0, Math.min(playlist.tracks.length - 1, Math.trunc(to)));
  const [moved] = playlist.tracks.splice(from, 1);
  playlist.tracks.splice(clamped, 0, moved);
  playlist.updatedAt = Date.now();
  saveMusicState(dataDir, state);
  return playlist;
}

export function setVolume(dataDir: string, volume: number): number {
  const state = loadMusicState(dataDir);
  state.volume = Math.max(0, Math.min(1, Number(volume) || 0));
  saveMusicState(dataDir, state);
  return state.volume;
}

// ------------------------------------------------------------------ favourites & history

export function toggleFavourite(dataDir: string, id: string): { favourites: string[]; isFavourite: boolean } {
  const state = loadMusicState(dataDir);
  const index = state.favourites.indexOf(id);
  if (index >= 0) state.favourites.splice(index, 1);
  else state.favourites.unshift(id);
  saveMusicState(dataDir, state);
  return { favourites: state.favourites, isFavourite: index < 0 };
}

/** Records a play, keeping the most recent entries and dropping ids that no longer exist. */
export function recordPlay(dataDir: string, id: string, at = Date.now()): { recent: { id: string; at: number }[] } {
  const state = loadMusicState(dataDir);
  state.recent = [
    { id, at },
    ...state.recent.filter((entry) => entry.id !== id)
  ].slice(0, RECENT_LIMIT);
  saveMusicState(dataDir, state);
  return { recent: state.recent };
}

export function clearRecentlyPlayed(dataDir: string): { recent: { id: string; at: number }[] } {
  const state = loadMusicState(dataDir);
  state.recent = [];
  saveMusicState(dataDir, state);
  return { recent: state.recent };
}
