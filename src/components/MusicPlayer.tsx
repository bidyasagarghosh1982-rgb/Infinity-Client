import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';

interface MusicTrack {
  id: string;
  path: string;
  title: string;
  artist: string;
  album: string;
  ext: string;
  sizeBytes: number;
  folder: string | null;
}

interface MusicPlaylist {
  id: string;
  name: string;
  tracks: string[];
  createdAt: number;
  updatedAt: number;
}

interface MusicLibrary {
  folders: string[];
  files: string[];
  tracks: MusicTrack[];
  errors: string[];
  volume: number;
}

function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

function size(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const trackUrl = (id: string) => `infinity-music://track/${id}`;
const countLabel = (n: number) => `${n} track${n === 1 ? '' : 's'}`;

/**
 * Music for Record Studio. Plays files the PC already has — nothing is copied, uploaded or
 * downloaded — and keeps playlists as track ids in `<dataDir>/music.json`.
 */
export function MusicPlayer() {
  const [library, setLibrary] = useState<MusicLibrary | null>(null);
  const [playlists, setPlaylists] = useState<MusicPlaylist[]>([]);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [queue, setQueue] = useState<string[]>([]);
  const [queueIndex, setQueueIndex] = useState(-1);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.7);
  const [filter, setFilter] = useState('');
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const tracksById = useMemo(() => {
    const map = new Map<string, MusicTrack>();
    for (const track of library?.tracks || []) map.set(track.id, track);
    return map;
  }, [library]);

  const activePlaylist = playlists.find((playlist) => playlist.id === activePlaylistId) || null;
  const current = currentId ? tracksById.get(currentId) || null : null;

  const load = useCallback(async () => {
    try {
      const [nextLibrary, nextPlaylists] = await Promise.all([
        call<MusicLibrary>('music:library'),
        call<MusicPlaylist[]>('music:playlists')
      ]);
      if (nextLibrary) {
        setLibrary(nextLibrary);
        setVolume(nextLibrary.volume ?? 0.7);
      }
      if (Array.isArray(nextPlaylists)) setPlaylists(nextPlaylists);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // One audio element for the whole section: the source only changes when the track does, so
  // pausing does not restart it.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentId) return;
    if (audio.getAttribute('data-track') !== currentId) {
      audio.setAttribute('data-track', currentId);
      audio.src = trackUrl(currentId);
      audio.load();
      setTime(0);
      setDuration(0);
    }
    audio.volume = volume;
    if (playing) {
      const promise = audio.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch((err: Error) => {
          setPlaying(false);
          setError(`Windows could not play this file: ${err.message}`);
        });
      }
    } else {
      audio.pause();
    }
  }, [currentId, playing, volume]);

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const startQueue = (ids: string[], startIndex: number) => {
    if (!ids.length) return;
    const index = Math.max(0, Math.min(ids.length - 1, startIndex));
    setQueue(ids);
    setQueueIndex(index);
    setCurrentId(ids[index]);
    setPlaying(true);
  };

  const step = (delta: number) => {
    if (!queue.length) return;
    const next = queueIndex + delta;
    if (next < 0 || next >= queue.length) {
      if (next < 0) return;
      setQueueIndex(0);
      setCurrentId(queue[0]);
      setPlaying(true);
      return;
    }
    setQueueIndex(next);
    setCurrentId(queue[next]);
    setPlaying(true);
  };

  const toggle = () => {
    const audio = audioRef.current;
    if (!currentId) {
      const first = activePlaylist?.tracks[0] || library?.tracks[0]?.id;
      if (first) {
        const ids = activePlaylist?.tracks.length ? activePlaylist.tracks : (library?.tracks || []).map((t) => t.id);
        startQueue(ids, Math.max(0, ids.indexOf(first)));
      }
      return;
    }
    if (!audio) return;
    if (playing) {
      setPlaying(false);
    } else {
      setPlaying(true);
    }
  };

  const seek = (value: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = value;
    setTime(value);
  };

  const changeVolume = (value: number) => {
    setVolume(value);
    if (audioRef.current) audioRef.current.volume = value;
    call('music:volume', value).catch(() => {});
  };

  const addFolder = () =>
    act('add-folder', async () => {
      const next = await call<MusicLibrary>('music:folders-add');
      if (next) setLibrary(next);
    });

  const addFiles = () =>
    act('add-files', async () => {
      const next = await call<MusicLibrary>('music:add-files');
      if (next) setLibrary(next);
    });

  const removeFolder = (folder: string) =>
    act('remove-folder', async () => {
      const next = await call<MusicLibrary>('music:folders-remove', folder);
      if (next) setLibrary(next);
    });

  const createPlaylist = () =>
    act('create-playlist', async () => {
      const created = await call<MusicPlaylist>('music:playlist-create', newName || 'Playlist');
      setNewName('');
      const next = await call<MusicPlaylist[]>('music:playlists');
      if (Array.isArray(next)) setPlaylists(next);
      if (created?.id) setActivePlaylistId(created.id);
    });

  const deletePlaylist = (id: string) =>
    act('delete-playlist', async () => {
      await call('music:playlist-delete', id);
      const next = await call<MusicPlaylist[]>('music:playlists');
      if (Array.isArray(next)) setPlaylists(next);
      if (activePlaylistId === id) setActivePlaylistId(null);
    });

  const addToPlaylist = (trackId: string) =>
    act('add-to-playlist', async () => {
      if (!activePlaylistId) {
        setError('Create or pick a playlist first, then add tracks to it.');
        return;
      }
      await call('music:playlist-add', activePlaylistId, [trackId]);
      const next = await call<MusicPlaylist[]>('music:playlists');
      if (Array.isArray(next)) setPlaylists(next);
    });

  const removeFromPlaylist = (playlistId: string, trackId: string) =>
    act('remove-from-playlist', async () => {
      await call('music:playlist-remove', playlistId, trackId);
      const next = await call<MusicPlaylist[]>('music:playlists');
      if (Array.isArray(next)) setPlaylists(next);
    });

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

  const playlistTracks = (activePlaylist?.tracks || []).map((id) => tracksById.get(id)).filter(Boolean) as MusicTrack[];

  return (
    <section className="studio-card music-card">
      <div className="studio-head">
        <span className="edition-icon accent">
          <Icon.Bolt size={20} />
        </span>
        <div className="grow">
          <h3>Music</h3>
          <p className="muted small-text">
            Plays the files already on this PC — nothing is uploaded or copied.
          </p>
        </div>
        <span className="pill">{library ? `${library.tracks.length} tracks` : '—'}</span>
      </div>

      <div className="music-toolbar">
        <button className="ghost small" disabled={busy} onClick={addFolder}>
          <Icon.Folder size={13} /> Add folder
        </button>
        <button className="ghost small" disabled={busy} onClick={addFiles}>
          <Icon.Plus size={13} /> Add files
        </button>
        <button className="ghost small" disabled={busy} onClick={load} title="Rescan the folders">
          <Icon.Refresh size={13} /> Rescan
        </button>
        <input
          className="music-filter"
          placeholder="Filter tracks…"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      </div>

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} />
          <span>{error}</span>
        </div>
      )}

      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
        onEnded={() => step(1)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => {
          if (!currentId) return;
          setPlaying(false);
          setError(`Windows could not play ${current ? current.title : 'that track'} — the file may have moved.`);
        }}
      />

      <div className="music-body">
        <div className="music-list">
          <div className="music-list-head">
            <strong>Library</strong>
            {filter && <span className="muted small-text">{visibleTracks.length} match</span>}
          </div>
          {visibleTracks.length === 0 ? (
            <p className="hint">
              {library && library.tracks.length > 0
                ? 'No track matches that filter.'
                : 'No music yet. Add a folder (or a few files) and they appear here.'}
            </p>
          ) : (
            <div className="music-rows">
              {visibleTracks.slice(0, 400).map((track) => (
                <div key={track.id} className={`music-row ${currentId === track.id ? 'active' : ''}`}>
                  <button
                    className="music-play"
                    title={`Play ${track.title}`}
                    onClick={() => {
                      const ids = visibleTracks.map((entry) => entry.id);
                      startQueue(ids, ids.indexOf(track.id));
                    }}
                  >
                    <Icon.Play size={12} />
                  </button>
                  <div className="music-meta">
                    <span className="music-title" title={track.path}>
                      {track.title}
                    </span>
                    <span className="muted small-text">
                      {track.artist || 'Unknown artist'}
                      {track.album && track.album !== track.artist ? ` · ${track.album}` : ''} · {size(track.sizeBytes)}
                    </span>
                  </div>
                  <button
                    className="ghost small"
                    title={activePlaylist ? `Add to ${activePlaylist.name}` : 'Pick a playlist first'}
                    disabled={!activePlaylistId || busy}
                    onClick={() => addToPlaylist(track.id)}
                  >
                    <Icon.Plus size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {library && library.errors.length > 0 && (
            <p className="hint">{library.errors.slice(0, 2).join(' · ')}</p>
          )}
        </div>

        <div className="music-list">
          <div className="music-list-head">
            <strong>Playlists</strong>
            <span className="muted small-text">{playlists.length}</span>
          </div>
          <div className="music-new">
            <input
              placeholder="New playlist name"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') createPlaylist();
              }}
            />
            <button className="primary small" disabled={busy} onClick={createPlaylist}>
              <Icon.Plus size={12} /> Create
            </button>
          </div>

          {playlists.length === 0 ? (
            <p className="hint">Playlists group your tracks — create one, then add songs with the + button.</p>
          ) : (
            <div className="music-playlists">
              {playlists.map((playlist) => (
                <div
                  key={playlist.id}
                  className={`music-playlist ${playlist.id === activePlaylistId ? 'active' : ''}`}
                >
                  <button className="music-playlist-name" onClick={() => setActivePlaylistId(playlist.id)}>
                    <span>{playlist.name}</span>
                    <span className="muted small-text">{countLabel(playlist.tracks.length)}</span>
                  </button>
                  <button
                    className="ghost small"
                    title="Play this playlist"
                    disabled={!playlist.tracks.length}
                    onClick={() => startQueue(playlist.tracks, 0)}
                  >
                    <Icon.Play size={12} />
                  </button>
                  <button
                    className="ghost small"
                    title="Delete playlist"
                    disabled={busy}
                    onClick={() => deletePlaylist(playlist.id)}
                  >
                    <Icon.Trash size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {activePlaylist && (
            <>
              <div className="music-list-head">
                <strong>{activePlaylist.name}</strong>
                <span className="muted small-text">{countLabel(playlistTracks.length)}</span>
              </div>
              {playlistTracks.length === 0 ? (
                <p className="hint">Empty — press + on a library track to add it here.</p>
              ) : (
                <div className="music-rows narrow">
                  {playlistTracks.map((track, position) => (
                    <div key={`${track.id}-${position}`} className="music-row">
                      <button className="music-play" onClick={() => startQueue(activePlaylist.tracks, position)}>
                        <Icon.Play size={12} />
                      </button>
                      <div className="music-meta">
                        <span className="music-title">{track.title}</span>
                        <span className="muted small-text">{track.artist || 'Unknown artist'}</span>
                      </div>
                      <button
                        className="ghost small"
                        title="Remove from playlist"
                        disabled={busy}
                        onClick={() => removeFromPlaylist(activePlaylist.id, track.id)}
                      >
                        <Icon.Close size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {library && library.folders.length > 0 && (
            <div className="music-folders">
              {library.folders.map((folder) => (
                <div key={folder} className="music-folder">
                  <Icon.Folder size={12} />
                  <span title={folder}>{folder}</span>
                  <button
                    className="ghost small"
                    title="Stop indexing this folder (the files stay where they are)"
                    disabled={busy}
                    onClick={() => removeFolder(folder)}
                  >
                    <Icon.Close size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="music-player">
        <div className="music-now">
          <span className={`pill ${playing ? 'ok' : ''}`}>{playing ? 'Playing' : currentId ? 'Paused' : 'Stopped'}</span>
          <div className="music-now-text">
            <strong>{current ? current.title : 'Nothing playing'}</strong>
            <span className="muted small-text">
              {current ? `${current.artist || 'Unknown artist'}${queue.length > 1 ? ` · ${queueIndex + 1}/${queue.length}` : ''}` : 'Pick a track from the library or a playlist.'}
            </span>
          </div>
        </div>
        <div className="music-controls">
          <button className="ghost small" onClick={() => step(-1)} disabled={!queue.length} title="Previous">
            <Icon.Chevron size={13} className="rewind" />
          </button>
          <button className="primary small" onClick={toggle} disabled={!library?.tracks.length}>
            <Icon.Play size={13} /> {playing ? 'Pause' : 'Play'}
          </button>
          <button className="ghost small" onClick={() => step(1)} disabled={!queue.length} title="Next">
            <Icon.Chevron size={13} className="forward" />
          </button>
        </div>
        <div className="music-seek">
          <span className="muted small-text">{clock(time)}</span>
          <input
            type="range"
            min={0}
            max={Number.isFinite(duration) && duration > 0 ? duration : 0}
            step={0.5}
            value={Math.min(time, Number.isFinite(duration) ? duration : 0)}
            onChange={(event) => seek(Number(event.target.value))}
            disabled={!currentId || !Number.isFinite(duration) || duration === 0}
          />
          <span className="muted small-text">{clock(duration)}</span>
        </div>
        <div className="music-volume">
          <span className="muted small-text">Volume</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(event) => changeVolume(Number(event.target.value))}
          />
        </div>
      </div>
    </section>
  );
}
