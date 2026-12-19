import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';
import { useMusicPlayer } from '../lib/music-player';
import { MusicVisualizer } from '../components/MusicVisualizer';

const PlayPause: React.FC<{ playing: boolean }> = ({ playing }) => (
  <svg width={28} height={28} viewBox="0 0 24 24" fill={playing ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.2} strokeLinejoin="round" aria-hidden>
    {playing ? (
      <>
        <rect x="7" y="4" width="3.4" height="16" rx="1.2" fill="currentColor" stroke="none" />
        <rect x="13.6" y="4" width="3.4" height="16" rx="1.2" fill="currentColor" stroke="none" />
      </>
    ) : (
      <path d="M8.7 5.2c0-.9 1-1.4 1.7-.9l8.3 6.1c.6.4.6 1.4 0 1.8l-8.3 6.1c-.7.5-1.7 0-1.7-.9V5.2Z" />
    )}
  </svg>
);

const formatTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
};

const size = (bytes: number): string => {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

const shorten = (value: string, at = 26): string => {
  if (value.length <= at) return value;
  return `${value.slice(0, at - 1)}…`;
};

type View = 'home' | 'discover' | 'pvp' | 'spotify' | 'library' | 'playlists' | 'favorites' | 'recent' | 'downloads';

/** PvP soundtrack categories. The launcher ships no audio: each one is a playlist you fill. */
const PVP_CATEGORIES = [
  { id: 'battle', label: 'PvP Battle', blurb: 'Clean combat loops for duels and practice.' },
  { id: 'electronic', label: 'Electronic', blurb: 'Synth and drum-machine energy.' },
  { id: 'phonk', label: 'Phonk-inspired', blurb: 'Your own phonk-style tracks, not copied recordings.' },
  { id: 'fast', label: 'Fast-paced Gaming', blurb: 'High tempo for quick rounds.' },
  { id: 'boss', label: 'Boss Battle', blurb: 'Heavy, dramatic tracks for the big fight.' },
  { id: 'competitive', label: 'Competitive Gaming', blurb: 'Focused, steady tracks for ranked play.' },
  { id: 'originals', label: 'Infinity Originals', blurb: 'Music you made or own for this launcher.' }
];

const VIEW_LABELS: Record<View, string> = {
  home: 'Home',
  discover: 'Discover',
  pvp: 'PvP Soundtrack',
  spotify: 'Spotify',
  library: 'Your Library',
  playlists: 'Playlists',
  favorites: 'Favorites',
  recent: 'Recently Played',
  downloads: 'Downloads'
};

interface MusicTrack {
  id: string;
  path: string;
  title: string;
  artist: string;
  album: string;
  ext: string;
  sizeBytes: number;
  folder: string | null;
  artwork: string | null;
}

interface MusicLibrary {
  folders: string[];
  files: string[];
  tracks: MusicTrack[];
  errors: string[];
  volume: number;
  favourites: string[];
  recent: (MusicTrack & { at: number })[];
}

interface MusicPlaylist {
  id: string;
  name: string;
  tracks: string[];
  createdAt: number;
  updatedAt: number;
}

export function MusicView() {
  const { notify, state } = useApp();
  const [view, setView] = useState<View>('home');
  const [library, setLibrary] = useState<MusicLibrary | null>(null);
  const [playlists, setPlaylists] = useState<MusicPlaylist[]>([]);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [ytLink, setYtLink] = useState('');
  const [ytNote, setYtNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Playback lives in the shared provider, so a track keeps playing on other pages and the
  // optional mini-player can show it.
  const player = useMusicPlayer();
  const { currentId, current, playing, time, duration, volume, shuffle, repeat, queue, queueIndex } = player;

  const load = useCallback(async () => {
    try {
      const [nextLibrary, nextPlaylists] = await Promise.all([
        call<MusicLibrary>('music:library'),
        call<MusicPlaylist[]>('music:playlists')
      ]);
      if (nextLibrary) setLibrary(nextLibrary);
      if (Array.isArray(nextPlaylists)) setPlaylists(nextPlaylists);
      setError('');
    } catch {
      setError('Could not read your music library — add a folder from Record Studio to try again.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // The provider records a play only when audio really starts, so a failed file never lands in
  // history. This keeps the visible Recently Played list in step with that.
  // The shared player needs the library's titles and artwork to label Next and Previous.
  useEffect(() => {
    player.rememberTracks(library?.tracks || []);
  }, [library, player.rememberTracks]);

  const lastPlayCount = useRef(0);
  useEffect(() => {
    if (player.playCount === lastPlayCount.current) return;
    lastPlayCount.current = player.playCount;
    const id = player.currentId;
    if (!id) return;
    const at = Date.now();
    setLibrary((prev) => {
      if (!prev) return prev;
      const played = prev.tracks.find((track) => track.id === id);
      if (!played) return prev;
      const recent = [{ ...played, at }, ...prev.recent.filter((entry) => entry.id !== id)];
      return { ...prev, recent: recent.slice(0, 20) };
    });
  }, [player.playCount, player.currentId]);

  const tracksById = useMemo(() => {
    const map = new Map<string, MusicTrack>();
    for (const track of library?.tracks || []) map.set(track.id, track);
    return map;
  }, [library]);
  const activePlaylist = playlists.find((playlist) => playlist.id === activePlaylistId) || null;

  const favourites = library?.favourites || [];
  const recentTracks = useMemo(
    () => (library?.recent || []).filter((track) => tracksById.has(track.id)),
    [library, tracksById]
  );

  const startQueue = (ids: string[], startIndex: number) => {
    if (!ids.length) return;
    const index = Math.max(0, Math.min(ids.length - 1, startIndex));
    const track = tracksById.get(ids[index]);
    if (!track) return;
    player.playQueue(ids, index, track);
  };

  const step = (delta: number) => {
    if (delta > 0) player.next();
    else player.prev();
  };

  const toggle = () => {
    if (!currentId) {
      const first = activePlaylist?.tracks[0] || library?.tracks[0]?.id;
      if (first) {
        const ids = activePlaylist?.tracks.length ? activePlaylist.tracks : (library?.tracks || []).map((track) => track.id);
        startQueue(ids, Math.max(0, ids.indexOf(first)));
      }
      return;
    }
    player.toggle();
  };

  const seek = (value: number) => player.seek(value);

  const changeVolume = (value: number) => player.setVolume(value);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch {
      setError('That did not work — check the folder you pointed it at.');
    } finally {
      setBusy(false);
    }
  };

  const addFolder = () =>
    act(async () => {
      const next = await call<MusicLibrary>('music:folders-add');
      if (next) setLibrary(next);
    });
  const addFiles = () =>
    act(async () => {
      const next = await call<MusicLibrary>('music:add-files');
      if (next) setLibrary(next);
    });
  const removeFolder = (folder: string) =>
    act(async () => {
      const next = await call<MusicLibrary>('music:folders-remove', folder);
      if (next) setLibrary(next);
    });

  const createPlaylist = () =>
    act(async () => {
      const created = await call<MusicPlaylist>('music:playlist-create', newName || 'Playlist');
      if (!created) return;
      setNewName('');
      const next = await call<MusicPlaylist[]>('music:playlists');
      if (Array.isArray(next)) setPlaylists(next);
      if (created?.id) setActivePlaylistId(created.id);
      setView('playlists');
    });

  const deletePlaylist = (id: string) =>
    act(async () => {
      await call('music:playlist-delete', id);
      const next = await call<MusicPlaylist[]>('music:playlists');
      if (Array.isArray(next)) setPlaylists(next);
      if (activePlaylistId === id) setActivePlaylistId(null);
    });

  const renamePlaylist = (id: string, name: string) =>
    act(async () => {
      await call('music:playlist-rename', id, name);
      const next = await call<MusicPlaylist[]>('music:playlists');
      if (Array.isArray(next)) setPlaylists(next);
    });

  // Electron has no window.prompt, so a playlist is renamed with an inline field instead.
  const startRename = (playlist: MusicPlaylist) => {
    setRenamingId(playlist.id);
    setRenameDraft(playlist.name);
  };

  const commitRename = (id: string) => {
    const name = renameDraft.trim();
    setRenamingId(null);
    if (name) void renamePlaylist(id, name);
  };

  const renameField = (id: string) => (
    <span className="music-rename">
      <input
        autoFocus
        value={renameDraft}
        onChange={(event) => setRenameDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commitRename(id);
          if (event.key === 'Escape') setRenamingId(null);
        }}
        aria-label="Playlist name"
      />
      <button className="ghost small" title="Save name" disabled={busy} onClick={() => commitRename(id)}>
        <Icon.Check size={12} />
      </button>
      <button className="ghost small" title="Cancel" onClick={() => setRenamingId(null)}>
        <Icon.Close size={12} />
      </button>
    </span>
  );

  const moveInPlaylist = (id: string, from: number, to: number) =>
    act(async () => {
      await call('music:playlist-move', id, from, to);
      const next = await call<MusicPlaylist[]>('music:playlists');
      if (Array.isArray(next)) setPlaylists(next);
    });

  const addToPlaylist = (trackId: string) =>
    act(async () => {
      if (!activePlaylistId) {
        setError('Create or pick a playlist first, then add songs with the + button.');
        return;
      }
      await call('music:playlist-add', activePlaylistId, [trackId]);
      const next = await call<MusicPlaylist[]>('music:playlists');
      if (Array.isArray(next)) setPlaylists(next);
    });

  const removeFromPlaylist = (playlistId: string, trackId: string) =>
    act(async () => {
      await call('music:playlist-remove', playlistId, trackId);
      const next = await call<MusicPlaylist[]>('music:playlists');
      if (Array.isArray(next)) setPlaylists(next);
    });

  const toggleFavourite = async (trackId: string) => {
    try {
      const result = await call<{ favourites: string[]; isFavourite: boolean }>('music:toggle-favourite', trackId);
      if (library) {
        setLibrary({ ...library, favourites: result.favourites });
      }
    } catch {
      setError('Could not save that favourite.');
    }
  };

  const openExternal = (url: string) => void call('app:external', url).catch(() => {});

  const openInSpotify = (track: MusicTrack) => {
    // No Spotify account or credentials exist yet, so there is nothing to open. The link is a
    // plain search in the browser rather than a playback call.
    openExternal(`https://open.spotify.com/search/${encodeURIComponent(`${track.title} ${track.artist}`)}`);
  };

  const openInBrowser = (track: MusicTrack) => {
    // YouTube links are opened, never downloaded or embedded.
    openExternal(`https://www.youtube.com/results?search_query=${encodeURIComponent(`${track.title} ${track.artist}`)}`);
  };

  /** Opens a pasted YouTube link in the default browser. No audio is fetched here. */
  const openYouTubeLink = () => {
    const raw = ytLink.trim();
    if (!raw) return;
    let url: URL;
    try {
      url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    } catch {
      setYtNote('That does not look like a link.');
      return;
    }
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    const allowed = ['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'];
    if (!allowed.includes(host)) {
      setYtNote('Only YouTube links open from here.');
      return;
    }
    const videoId = host === 'youtu.be' ? url.pathname.slice(1) : url.searchParams.get('v');
    setYtNote(videoId ? `Opening video ${videoId} in your browser.` : `Opening ${host} in your browser.`);
    openExternal(url.toString());
  };

  const visibleTracks = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const tracks = library?.tracks || [];
    if (!needle) return tracks;
    return tracks.filter(
      (track) =>
        track.title.toLowerCase().includes(needle) ||
        track.artist.toLowerCase().includes(needle) ||
        track.album.toLowerCase().includes(needle)
    );
  }, [library, filter]);

  const playlistTracks = (activePlaylist?.tracks || [])
    .map((id) => tracksById.get(id))
    .filter(Boolean) as MusicTrack[];

  const pvpPlaylistFor = (label: string) => playlists.find((playlist) => playlist.name === `PvP · ${label}`) || null;

  const pvpOpen = (label: string) =>
    act(async () => {
      const existing = pvpPlaylistFor(label);
      if (existing) {
        setActivePlaylistId(existing.id);
        setView('playlists');
        return;
      }
      const created = await call<MusicPlaylist>('music:playlist-create', `PvP · ${label}`);
      const next = await call<MusicPlaylist[]>('music:playlists');
      if (Array.isArray(next)) setPlaylists(next);
      if (created?.id) setActivePlaylistId(created.id);
      setView('playlists');
      notify('success', `Created PvP · ${label}. Add your own tracks with the + button.`);
    });

  const pvpPlay = (label: string) => {
    const list = pvpPlaylistFor(label);
    if (!list || !list.tracks.length) {
      setError('That PvP playlist is empty. Open it and add your own tracks with the + button.');
      return;
    }
    const first = tracksById.get(list.tracks[0]);
    if (first) player.playQueue(list.tracks, 0, first);
  };

  // Automatic PvP music: only local tracks from a PvP playlist, never a bundled or streamed one.
  useEffect(() => {
    if (view !== 'pvp' || !state.settings.musicPvpAuto || player.currentId) return;
    const list = playlists.find((playlist) => playlist.name.startsWith('PvP · ') && playlist.tracks.length);
    if (!list) return;
    const first = tracksById.get(list.tracks[0]);
    if (first) player.playQueue(list.tracks, 0, first);
  }, [view, state.settings.musicPvpAuto, playlists, tracksById]);

  const trackRow = (track: MusicTrack, extra?: { remove?: boolean; onClick?: () => void }) => {
    const isFavourite = favourites.includes(track.id);
    return (
      <div
        key={track.id}
        className={`music-row ${currentId === track.id ? 'active' : ''}`}
        onDoubleClick={() => startQueue(queue.length ? queue : library?.tracks.map((t) => t.id) || [], queue.indexOf(track.id) >= 0 ? queueIndex : 0)}
      >
        <button
          className="music-play"
          title={`Play ${track.title}`}
          onClick={() => {
            const ids = queue.length ? queue : library?.tracks.map((t) => t.id) || [];
            startQueue(ids, ids.indexOf(track.id));
          }}
        >
          <Icon.Play size={12} />
        </button>
        <div className="music-art">
          {track.artwork ? <img src={track.artwork} alt="" width={28} height={28} /> : <Icon.Volume size={14} />}
        </div>
        <div className="music-meta">
          <span className="music-title" title={track.path}>
            {track.title}
          </span>
          <span className="muted small-text">
            {track.artist || 'Unknown artist'}
            {track.album && track.album !== track.artist ? ` · ${track.album}` : ''}
            {' · '}
            {size(track.sizeBytes)}
          </span>
        </div>
        <button
          className={`ghost small favourite${isFavourite ? ' on' : ''}`}
          title={isFavourite ? 'Remove from favourites' : 'Add to favourites'}
          onClick={() => void toggleFavourite(track.id)}
        >
          {isFavourite ? <Icon.HeartSolid size={12} /> : <Icon.Heart size={12} />}
        </button>
        <button
          className="ghost small"
          title={activePlaylist ? `Add to ${activePlaylist.name}` : 'Pick a playlist first'}
          disabled={!activePlaylistId || busy}
          onClick={() => void addToPlaylist(track.id)}
        >
          <Icon.Plus size={12} />
        </button>
        {extra?.remove ? (
          <button
            className="ghost small"
            title="Remove from playlist"
            disabled={busy}
            onClick={() => extra.remove && void removeFromPlaylist(activePlaylist!.id, track.id)}
          >
            <Icon.Close size={12} />
          </button>
        ) : null}
        <button className="icon-only" title={`Open ${track.title} in Spotify`} onClick={() => openInSpotify(track)}>
          <Icon.External size={12} />
        </button>
        <button className="icon-only" title="Search a YouTube video for this track (opens in your browser)" onClick={() => openInBrowser(track)}>
          <Icon.Play size={12} />
        </button>
      </div>
    );
  };

  const artBox = (track: { artwork: string | null } | undefined, sizeClass = 'art-large') => (
    <div className={`music-art-box ${sizeClass}`}>
      {track?.artwork ? <img src={track.artwork} alt="" /> : <Icon.Volume size={22} />}
    </div>
  );

  const renderHome = () => (
    <div className="music-sections">
      <section className="music-section">
        <div className="music-section-head">
          <h2>Good evening</h2>
          <button className="ghost small" onClick={load} disabled={busy}>
            <Icon.Refresh size={12} /> Rescan
          </button>
        </div>
        <p className="hint">
          Plays files already on this PC — nothing is uploaded, copied or downloaded. Add a folder or a few files to
          begin.
        </p>
      </section>

      <section className="music-section">
        <div className="music-section-head">
          <h2>Your recent picks</h2>
          <button className="ghost small" onClick={() => setView('recent')}>
            See all
          </button>
        </div>
        {recentTracks.length === 0 ? (
          <p className="hint">Nothing played yet — start a track and it will appear here.</p>
        ) : (
          <div className="music-cards">
            {recentTracks.slice(0, 8).map((track) => (
              <button
                key={track.id}
                className="music-card"
                onClick={() => startQueue(library?.tracks.map((t) => t.id) || [], (library?.tracks || []).findIndex((t) => t.id === track.id))}
              >
                {artBox(track)}
                <span className="music-card-title" title={track.title}>
                  {shorten(track.title, 22)}
                </span>
                <span className="muted small-text">{shorten(track.artist || 'Unknown artist', 22)}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="music-section">
        <div className="music-section-head">
          <h2>Favourites</h2>
          <button className="ghost small" onClick={() => setView('favorites')}>
            See all
          </button>
        </div>
        {favourites.length === 0 ? (
          <p className="hint">
            No favourites yet. Press the heart on any track to keep it here.
          </p>
        ) : (
          <div className="music-cards">
            {library?.tracks
              .filter((track) => favourites.includes(track.id))
              .slice(0, 8)
              .map((track) => (
                <button
                  key={track.id}
                  className="music-card"
                  onClick={() => {
                    const ids = library?.tracks.map((t) => t.id) || [];
                    startQueue(ids, ids.indexOf(track.id));
                  }}
                >
                  {artBox(track)}
                  <span className="music-card-title" title={track.title}>
                    {shorten(track.title, 22)}
                  </span>
                  <span className="muted small-text">{shorten(track.artist || 'Unknown artist', 22)}</span>
                </button>
              ))}
          </div>
        )}
      </section>

      <section className="music-section">
        <div className="music-section-head">
          <h2>Quick actions</h2>
        </div>
        <div className="music-quick">
          <button className="panel-block" onClick={addFolder} disabled={busy}>
            <Icon.Folder size={20} /> Add folder
          </button>
          <button className="panel-block" onClick={addFiles} disabled={busy}>
            <Icon.Plus size={20} /> Add files
          </button>
          <button className="panel-block" onClick={() => setView('playlists')}>
            <Icon.Book size={20} /> Playlists
          </button>
          <button className="panel-block" onClick={() => setView('favorites')}>
            <Icon.Heart size={20} /> Favourites
          </button>
        </div>
        {library && library.folders.length > 0 && (
          <div className="music-folders">
            {library.folders.map((folder) => (
              <div key={folder} className="music-folder">
                <Icon.Folder size={12} />
                <span title={folder}>{shorten(folder, 60)}</span>
                <button
                  className="ghost small"
                  title="Stop indexing this folder (the files stay where they are)"
                  disabled={busy}
                  onClick={() => void removeFolder(folder)}
                >
                  <Icon.Close size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );

  const renderLibrary = () => (
    <div className="music-layout">
      <div className="music-rail">
        <div className="music-list">
          <div className="music-list-head">
            <strong>Library</strong>
            <span className="muted small-text">{library?.tracks.length || 0}</span>
          </div>
          <input
            className="music-filter"
            placeholder="Filter tracks…"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {visibleTracks.length === 0 ? (
            <p className="hint">
              {library && library.tracks.length > 0 ? 'No tracks match that filter.' : 'No music yet — add a folder or a few files.'}
            </p>
          ) : (
            <div className="music-rows">
              {visibleTracks.slice(0, 400).map((track) => trackRow(track))}
            </div>
          )}
          {library && library.errors.length > 0 && <p className="hint">{library.errors.slice(0, 2).join(' · ')}</p>}
        </div>
      </div>

      <div className="music-main">
        <div className="music-now-card">
          <div className={`music-now-art${playing && state.settings.musicAnimatedArtwork ? ' animated' : ''}`}>
            {current ? artBox(current, 'art-large') : <div className="music-art-box art-large" />}
          </div>
          <div className="music-now-text">
            <strong>{current ? current.title : 'Nothing playing'}</strong>
            <span className="muted small-text">
              {current
                ? `${current.artist || 'Unknown artist'}${current.album && current.album !== current.artist ? ` · ${current.album}` : ''}`
                : 'Pick a track from the library.'}
            </span>
          </div>
          <button className="ghost small" title="Favourite" disabled={!current} onClick={() => current && void toggleFavourite(current.id)}>
            {current && favourites.includes(current.id) ? <Icon.HeartSolid size={14} /> : <Icon.Heart size={14} />}
          </button>
        </div>

        {activePlaylist ? (
          <>
            <div className="music-list-head">
              <strong>{activePlaylist.name}</strong>
              <span className="muted small-text">{playlistTracks.length}</span>
              {renamingId === activePlaylist.id ? (
                renameField(activePlaylist.id)
              ) : (
                <button className="ghost small" disabled={busy} onClick={() => startRename(activePlaylist)}>
                  <Icon.Pencil size={12} /> Rename
                </button>
              )}
              <button className="ghost small" disabled={busy} onClick={() => moveInPlaylist(activePlaylist.id, 0, playlistTracks.length)}>
                <Icon.ArrowDown size={12} /> Move last
              </button>
            </div>
            {playlistTracks.length === 0 ? (
              <p className="hint">Empty — press + on a library track to add it here.</p>
            ) : (
              <div className="music-rows">
                {playlistTracks.map((track, index) =>
                  trackRow(track, {
                    remove: true,
                    onClick: () => startQueue(activePlaylist.tracks, index)
                  })
                )}
              </div>
            )}
          </>
        ) : (
          <div className="big-empty">
            <Icon.Play size={34} />
            <strong>Pick a playlist</strong>
            <p>Choose a playlist on the left, or add tracks to one with the + button.</p>
          </div>
        )}
      </div>
    </div>
  );

  const renderPlaylists = () => (
    <div className="music-sections">
      <section className="music-section">
        <div className="music-section-head">
          <h2>Playlists</h2>
          <div className="music-new">
            <input placeholder="New playlist name" value={newName} onChange={(event) => setNewName(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && void createPlaylist()} />
            <button className="primary small" disabled={busy} onClick={() => void createPlaylist()}>
              <Icon.Plus size={12} /> Create
            </button>
          </div>
        </div>
        {playlists.length === 0 ? (
          <p className="hint">Playlists group your tracks — create one, then add songs with the + button.</p>
        ) : (
          <div className="music-playlist-grid">
            {playlists.map((playlist) => (
              <div key={playlist.id} className={`music-playlist-card${playlist.id === activePlaylistId ? ' active' : ''}`}>
                {renamingId === playlist.id ? (
                  renameField(playlist.id)
                ) : (
                  <button className="music-playlist-main" onClick={() => setActivePlaylistId(playlist.id)}>
                    <Icon.Book size={18} />
                    <span className="music-playlist-name">
                      {playlist.name}
                      <span className="muted small-text">
                        {playlist.tracks.length} track{playlist.tracks.length === 1 ? '' : 's'}
                      </span>
                    </span>
                  </button>
                )}
                <div className="music-playlist-actions">
                  <button
                    className="ghost small"
                    title="Play this playlist"
                    disabled={!playlist.tracks.length}
                    onClick={() => startQueue(playlist.tracks, 0)}
                  >
                    <Icon.Play size={12} />
                  </button>
                  <button className="ghost small" title="Rename" disabled={busy} onClick={() => startRename(playlist)}>
                    <Icon.Pencil size={12} />
                  </button>
                  <button
                    className="ghost small"
                    title="Delete playlist"
                    disabled={busy}
                    onClick={() => void deletePlaylist(playlist.id)}
                  >
                    <Icon.Trash size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );

  const renderFavorites = () => {
    const favouriteTracks = (library?.tracks || []).filter((track) => favourites.includes(track.id));
    return (
      <div className="music-layout">
        <div className="music-main">
          <div className="music-list-head">
            <h2>Favourites</h2>
            <span className="muted small-text">{favouriteTracks.length}</span>
          </div>
          {favouriteTracks.length === 0 ? (
            <p className="hint">No favourites yet. Press the heart on any track.</p>
          ) : (
            <div className="music-rows">
              {favouriteTracks.map((track) => trackRow(track))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderRecent = () => (
    <div className="music-layout">
      <div className="music-main">
        <div className="music-list-head">
          <h2>Recently Played</h2>
          <button
            className="ghost small"
            disabled={busy}
            onClick={() => void call('music:clear-recent').then(() => load())}
          >
            Clear history
          </button>
        </div>
        {recentTracks.length === 0 ? (
          <p className="hint">Nothing played yet.</p>
        ) : (
          <div className="music-rows">
            {recentTracks.map((track, index) => (
              <div
                key={`${track.id}-${track.at}`}
                className="music-row"
                onDoubleClick={() => {
                  const ids = (library?.tracks || []).map((t) => t.id);
                  startQueue(ids, ids.indexOf(track.id));
                }}
              >
                <span className="music-index">{index + 1}</span>
                <div className="music-art">
                  {track.artwork ? <img src={track.artwork} alt="" width={28} height={28} /> : <Icon.Volume size={14} />}
                </div>
                <div className="music-meta">
                  <span className="music-title">{track.title}</span>
                  <span className="muted small-text">
                    {track.artist || "Unknown artist"} · {track.at ? new Date(track.at).toLocaleString() : ""}
                  </span>
                </div>
                <button className="music-play" title="Play" onClick={() => { const ids = (library?.tracks || []).map((t) => t.id); startQueue(ids, ids.indexOf(track.id)); }}>
                  <Icon.Play size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const renderDownloads = () => (
    <div className="music-sections">
      <section className="music-section">
        <div className="music-section-head">
          <h2>Downloads</h2>
        </div>
        <div className="music-note">
          <Icon.Shield size={16} />
          <p>
            This library only plays <strong>files that are already on this PC</strong>. Infinity Launcher never
            downloads audio: it does not rip Spotify or any other streaming service, and it does not download
            YouTube audio.
          </p>
        </div>
        <p className="hint">
          To play something offline here, add the files themselves (Add folder / Add files). That is the only source
          of audio this page can play.
        </p>
      </section>
    </div>
  );

  const renderPvp = () => (
    <div className="music-sections">
      <section className="music-section">
        <div className="music-section-head">
          <h2>Infinity PvP Soundtrack</h2>
        </div>
        <div className="music-note">
          <Icon.Shield size={16} />
          <p>
            No music is bundled with the launcher. Each category is a playlist you fill with{' '}
            <strong>your own original tracks, licensed tracks or files you have permission to use</strong>.
            Nothing here is copied from another launcher, and nothing is downloaded for you.
          </p>
        </div>
        <div className="pvp-grid">
          {PVP_CATEGORIES.map((category) => {
            const list = pvpPlaylistFor(category.label);
            const count = list?.tracks.length || 0;
            return (
              <div className="pvp-card" key={category.id}>
                <div className="pvp-card-head">
                  <strong>{category.label}</strong>
                  <span className="muted small-text">
                    {count} track{count === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="muted small-text">{category.blurb}</p>
                <div className="pvp-actions">
                  <button className="ghost small" disabled={busy} onClick={() => void pvpOpen(category.label)}>
                    <Icon.Plus size={12} /> {list ? 'Open playlist' : 'Create playlist'}
                  </button>
                  <button className="ghost small" disabled={!count} onClick={() => pvpPlay(category.label)}>
                    <Icon.Play size={12} /> Play
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <p className="hint">
          Shuffle and repeat use the controls above. Automatic playback when this tab opens is a
          switch in Launcher Settings → Music.
        </p>
      </section>
    </div>
  );

  const renderSpotify = () => (
    <div className="music-sections">
      <section className="music-section spotify-setup">
        <div className="music-section-head">
          <h2>Spotify</h2>
        </div>
        <div className="music-note">
          <Icon.Shield size={16} />
          <p>
            Spotify is not connected yet. Setting up the integration needs your own Spotify Developer app (a client
            ID and redirect URI) and your Spotify account. Until that is in place, nothing here plays, searches or
            downloads — and this launcher never downloads Spotify audio.
          </p>
        </div>
        <ol className="music-setup-list">
          <li>Create an app in the Spotify Developer Dashboard and add a redirect URI for the desktop client.</li>
          <li>Sign in with Spotify here once the app is connected.</li>
          <li>Then search, browse your playlists and open tracks in Spotify.</li>
        </ol>
        <div className="music-quick">
          <button className="panel-block" disabled>
            <Icon.Bolt size={20} /> Connect Spotify (needs an app client ID)
          </button>
          <button className="panel-block" disabled>
            <Icon.External size={20} /> Open in Spotify (search)
          </button>
        </div>
        <p className="hint">
          Offline listening in Spotify happens inside the official Spotify app, if you have Premium. It is not
          available from this library.
        </p>
      </section>
    </div>
  );

  const renderDiscover = () => (
    <div className="music-sections">
      <section className="music-section">
        <div className="music-section-head">
          <h2>Discover</h2>
        </div>
        <p className="hint">
          Discovery is local: what you add to your library. There is no streaming catalogue here, so there is
          nothing to browse from Spotify or any other service yet.
        </p>
      </section>
      <section className="music-section">
        <div className="music-section-head">
          <h2>YouTube</h2>
        </div>
        <p className="hint">
          Paste a YouTube or YouTube Music link to open it in your browser. The launcher does not
          download or extract YouTube audio.
        </p>
        <div className="yt-row">
          <input
            value={ytLink}
            onChange={(event) => setYtLink(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && openYouTubeLink()}
            placeholder="https://www.youtube.com/watch?v=..."
            aria-label="YouTube link"
          />
          <button className="ghost small" onClick={openYouTubeLink}>
            <Icon.External size={12} /> Open in browser
          </button>
        </div>
        {ytNote && <p className="hint">{ytNote}</p>}
      </section>
      <section className="music-section">
        <div className="music-section-head">
          <h2>Recently played</h2>
        </div>
        {recentTracks.length === 0 ? (
          <p className="hint">Nothing played yet.</p>
        ) : (
          <div className="music-cards">
            {recentTracks.slice(0, 8).map((track) => (
              <button
                key={track.id}
                className="music-card"
                onClick={() => {
                  const ids = library?.tracks.map((t) => t.id) || [];
                  startQueue(ids, ids.indexOf(track.id));
                }}
              >
                {artBox(track)}
                <span className="music-card-title" title={track.title}>
                  {shorten(track.title, 22)}
                </span>
                <span className="muted small-text">{shorten(track.artist || 'Unknown artist', 22)}</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );

  const viewContent: Record<View, () => JSX.Element> = {
    home: renderHome,
    discover: renderDiscover,
    pvp: renderPvp,
    spotify: renderSpotify,
    library: renderLibrary,
    playlists: renderPlaylists,
    favorites: renderFavorites,
    recent: renderRecent,
    downloads: renderDownloads
  };

  return (
    <div className="page music-page-new">
      <div className="page-head">
        <div>
          <h1>Music</h1>
          <p className="muted">Plays the files already on this PC — nothing is uploaded, copied or downloaded.</p>
        </div>
        <div className="page-head-actions">
          <span className="pill">{library ? `${library.tracks.length} track${library.tracks.length === 1 ? '' : 's'}` : '—'}</span>
        </div>
      </div>

      <div className="music-subnav" role="tablist" aria-label="Music sections">
        {(Object.keys(VIEW_LABELS) as View[]).map((key) => (
          <button
            key={key}
            role="tab"
            aria-selected={view === key}
            className={`music-subnav-item${view === key ? ' active' : ''}`}
            onClick={() => setView(key)}
          >
            {VIEW_LABELS[key]}
          </button>
        ))}
      </div>

      <div className="music-toolbar">
        <button className="ghost small" disabled={busy} onClick={addFolder}>
          <Icon.Folder size={13} /> Add folder
        </button>
        <button className="ghost small" disabled={busy} onClick={addFiles}>
          <Icon.Plus size={13} /> Add files
        </button>
        <button className="ghost small" disabled={busy} onClick={load}>
          <Icon.Refresh size={13} /> Rescan
        </button>
        <div className="music-spacer" />
        <span className="muted small-text">
          {shuffle ? 'Shuffle on' : 'Shuffle off'} · {repeat === 'off' ? 'Repeat off' : `Repeat ${repeat}`}
        </span>
        <button
          className={`ghost small${shuffle ? ' on' : ''}`}
          onClick={() => player.setShuffle(!shuffle)}
          title="Shuffle the queue"
        >
          <Icon.Shuffle size={13} />
        </button>
        <button
          className={`ghost small${repeat !== 'off' ? ' on' : ''}`}
          onClick={() => player.setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}
          title="Repeat mode"
        >
          <Icon.Repeat size={13} />
        </button>
      </div>

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} />
          <span>{error}</span>
        </div>
      )}
      {player.error && (
        <div className="inline-error">
          <button className="ghost small" onClick={player.dismissError} title="Dismiss">
            <Icon.Close size={14} />
          </button>
          <span>{player.error}</span>
        </div>
      )}

      <div className="music-stage-new">{viewContent[view]()}</div>

      {state.settings.musicVisualizer && state.settings.musicVisualizer !== 'off' && (
        <section className="music-viz-shell" aria-label="Visualizer">
          {player.analyser ? (
            <MusicVisualizer
              analyser={player.analyser}
              playing={playing}
              style={state.settings.musicVisualizer}
              height={110}
            />
          ) : (
            <p className="hint">
              The visualizer starts with the next track. It uses real audio from the player, and only
              while a track plays.
            </p>
          )}
        </section>
      )}

      <div className="music-player-bar">
        <div className="music-now">
          <span className={`pill ${playing ? 'ok' : ''}`}>{playing ? 'Playing' : currentId ? 'Paused' : 'Stopped'}</span>
          <div className="music-now-text">
            <strong>{current ? current.title : 'Nothing playing'}</strong>
            <span className="muted small-text">
              {current
                ? `${current.artist || 'Unknown artist'}${queue.length > 1 ? ` · ${queueIndex + 1}/${queue.length}` : ''}`
                : 'Pick a track from the library or a playlist.'}
            </span>
          </div>
        </div>

        {currentId ? (
          <div className="music-time">
            <input
              type="range"
              min={0}
              max={duration || 1}
              step={0.05}
              value={time}
              onChange={(event) => seek(Number((event.target as HTMLInputElement).value))}
              className="music-seek"
            />
            <span className="muted small-text">{formatTime(time)}</span>
          </div>
        ) : null}

        <div className="music-controls">
          <button className="ghost small" title="Previous" disabled={!queue.length} onClick={() => step(-1)}>
            <Icon.Chevron size={14} />
          </button>
          <button className="play-main" onClick={toggle} title="Play / pause">
            <PlayPause playing={playing} />
          </button>
          <button className="ghost small" title="Next" disabled={!queue.length} onClick={() => step(1)}>
            <Icon.Chevron size={14} />
          </button>
          <div className="music-volume">
            <Icon.Volume size={14} />
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(event) => changeVolume(Number((event.target as HTMLInputElement).value))}
              className="music-vol"
            />
          </div>
        </div>
      </div>

    </div>
  );
}
