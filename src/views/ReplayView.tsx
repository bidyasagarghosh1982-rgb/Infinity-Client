import { useCallback, useRef, useState, useEffect, useMemo } from 'react';
import { useJavaReplay, type ReplayViewerState } from '../hooks/useJavaReplay';
import { call, type Bridge } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';
import type { JavaReplayFrame, JavaReplayMeta, LoadedReplay, ReplaySummary } from '../lib/types';

/** A loaded replay's metadata, passed through LoadedReplay.meta. */
function metaOf(loaded: LoadedReplay): JavaReplayMeta {
  return loaded.meta;
}


function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = total % 60;
  const minutes = Math.floor(total / 60);
  const hours = Math.floor(minutes / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(minutes % 60)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round(bytes)} B`;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${h}h ${pad(m)}m`;
  if (m > 0) return `${m}m ${pad(s)}s`;
  return `${s}s`;
}

function formatDate(ts: number): string {
  if (!Number.isFinite(ts)) return '—';
  return new Date(ts).toLocaleString();
}

function filteredLibrary(state: ReplayViewerState): ReplaySummary[] {
  const q = state.search.trim().toLowerCase();
  let items = state.library;
  if (q) {
    items = items.filter((r) => {
      if (!r.id.toLowerCase().includes(q)) return false;
      if (r.error && !r.error.toLowerCase().includes(q)) return false;
      return true;
    });
  }
  const key = state.sortKey;
  const dir = state.sortDir === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    const av = a[key];
    const bv = b[key];
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
    return String(av).localeCompare(String(bv)) * dir;
  });
}

export function ReplayView() {
  const { setPage } = useApp();
  const bridge = useMemo<Bridge>(
    () => ({
      invoke: (channel: string, ...args: unknown[]) => call(channel, ...args),
      on: () => () => {},
      platform: 'win32',
      isElectron: true
    }),
    []
  );
  const hook = useJavaReplay(bridge);

  const [confirmDelete, setConfirmDelete] = useState<ReplaySummary | null>(null);
  const [confirmRename, setConfirmRename] = useState<ReplaySummary | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const timelineRef = useRef<HTMLDivElement | null>(null);

  const sorted = useMemo(() => filteredLibrary(hook), [hook, hook.library, hook.search, hook.sortKey, hook.sortDir]);

  const sortedKeys = useMemo(() => {
    const keys: (keyof ReplaySummary)[] = ['modified', 'started', 'durationSeconds', 'id', 'frames', 'sizeBytes'];
    return keys;
  }, []);

  const meta = useMemo(() => (hook.loaded ? metaOf(hook.loaded) : null), [hook.loaded]);

  const currentFrame = useMemo(() => {
    if (!hook.loaded) return null;
    const idx = Math.min(hook.currentTick, hook.loaded.frames.length - 1);
    if (idx < 0 || idx >= hook.loaded.frames.length) return null;
    return hook.loaded.frames[idx];
  }, [hook.loaded, hook.currentTick]);

  const percent = useMemo(() => {
    if (!meta || meta.ticks === 0) return 0;
    return (hook.currentTick / meta.ticks) * 100;
  }, [meta, hook.currentTick]);

  const hasFrames = hook.loaded && hook.loaded.frames.length > 0;

  // ---- library row actions ----
  const openRow = useCallback(
    async (r: ReplaySummary) => {
      if (r.error) {
        hook.loadReplayByFile(r.path);
        return;
      }
      hook.loadReplay(r.id);
    },
    [hook]
  );

  const copyPath = useCallback((path: string) => {
    if (typeof navigator === 'undefined') return;
    navigator.clipboard.writeText(path).catch(() => {});
  }, []);

  const openFolder = useCallback(async () => {
    const result = await hook.openReplayFolder();
    if (!result.opened) {
      if (result.path) {
        call('app:external', result.path).catch(() => {});
      }
    }
  }, [hook]);

  const startDelete = useCallback((r: ReplaySummary) => setConfirmDelete(r), []);
  const cancelDelete = useCallback(() => setConfirmDelete(null), []);
  const confirmDeleteAction = useCallback(
    async () => {
      if (!confirmDelete) return;
      await hook.deleteReplay(confirmDelete.id);
      setConfirmDelete(null);
    },
    [confirmDelete, hook]
  );

  const startRename = useCallback((r: ReplaySummary) => {
    setConfirmRename(r);
    setRenameValue(r.id.replace(/^replay-/, ''));
  }, []);
  const cancelRename = useCallback(() => setConfirmRename(null), []);
  const confirmRenameAction = useCallback(
    async () => {
      if (!confirmRename) return;
      const ok = await hook.renameReplay(confirmRename.id, renameValue.trim() || confirmRename.id);
      if (ok) setConfirmRename(null);
    },
    [confirmRename, renameValue, hook]
  );

  // ---- timeline scrubbing ----
  const timelineClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!timelineRef.current || !hook.loaded) return;
      const rect = timelineRef.current.getBoundingClientRect();
      const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      hook.seekPercent(pct * 100);
    },
    [hook]
  );

  const timelineKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (!hook.loaded || hook.loaded.meta.ticks === 0) return;
      const ticks = hook.loaded.meta.ticks;
      const step = Math.max(1, Math.floor(ticks / 100));
      if (e.key === 'ArrowLeft') hook.seekTick(hook.currentTick - step);
      else if (e.key === 'ArrowRight') hook.seekTick(hook.currentTick + step);
      else if (e.key === 'Home') hook.seekTick(0);
      else if (e.key === 'End') hook.seekTick(ticks - 1);
    },
    [hook]
  );

  // ---- minimap that shows the played path ----
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const frames = hook.loaded?.frames;
    if (!frames || frames.length === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText('No frames', 12, 24);
      return;
    }

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const f of frames) {
      if (f.x < minX) minX = f.x;
      if (f.x > maxX) maxX = f.x;
      if (f.z < minZ) minZ = f.z;
      if (f.z > maxZ) maxZ = f.z;
    }
    if (!Number.isFinite(minX)) return;

    const rangeX = Math.max(1, maxX - minX);
    const rangeZ = Math.max(1, maxZ - minZ);
    const scale = Math.min(canvas.width / rangeX, canvas.height / rangeZ);
    const cx = canvas.width / 2 - ((minX + maxX) / 2) * scale;
    const cy = canvas.height / 2 - ((minZ + maxZ) / 2) * scale;

    // path
    ctx.strokeStyle = 'rgba(99,102,241,0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < frames.length; i++) {
      const px = frames[i].x * scale + cx;
      const py = frames[i].z * scale + cy;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // current position
    const idx = Math.min(hook.currentTick, frames.length - 1);
    const cur = frames[idx] ?? frames[0];
    if (cur) {
      const px = cur.x * scale + cx;
      const py = cur.z * scale + cy;
      ctx.fillStyle = '#6366f1';
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText(`${cur.x.toFixed(1)}, ${cur.y.toFixed(1)}, ${cur.z.toFixed(1)}`, Math.max(4, px + 8), Math.max(12, py + 4));
    }

    // dim label
    if (cur && hook.loaded) {
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText(`dim ${cur.dim}`, 12, canvas.height - 10);
    }
  }, [hook.loaded, hook.currentTick]);

  return (
    <div className="page replay-page">
      <div className="replay-shell">
        <header className="replay-header">
          <div className="replay-brand">
                          <Icon.Play size={16} />
            <div>
              <h1>Java Replay Viewer</h1>
              <span>Game-state replay traces from the Infinity Client</span>
            </div>
          </div>
          <div className="replay-head-actions">
            <button className="ghost small" onClick={() => setPage('home')}>
              <Icon.Home size={13} /> Back
            </button>
            <button className="ghost small" onClick={openFolder}>
              <Icon.Folder size={13} /> Replay folder
            </button>
            <button className="ghost small" onClick={hook.loadLibrary}>
              <Icon.Refresh size={13} /> Refresh
            </button>
          </div>
        </header>

        {hook.loadError && (
          <div className="inline-error">
            <Icon.Close size={14} />
            <span>{hook.loadError}</span>
          </div>
        )}
        {hook.libraryError && (
          <div className="inline-error">
            <Icon.Close size={14} />
            <span>{hook.libraryError}</span>
          </div>
        )}

        <div className="replay-grid">
          {/* Library */}
          <section className="replay-panel library-panel obs-panel">
            <div className="obs-head">
              <Icon.Play size={14} />
              <span>Replay library</span>
              <span className="muted">{hook.library.length} {hook.library.length === 1 ? 'replay' : 'replays'}</span>
            </div>

            <div className="replay-search">
              <Icon.Search size={13} />
              <input
                placeholder="Search by name or error"
                value={hook.search}
                onChange={(e) => hook.setSearch(e.target.value)}
              />
            </div>

            <div className="replay-toolbar">
              {sortedKeys.map((key) => (
                <button
                  key={String(key)}
                  className={`replay-sort ${hook.sortKey === key ? 'on' : ''}`}
                  onClick={() => hook.setSort(key)}
                  title={`Sort by ${key}`}
                >
                  {String(key)}
                  {hook.sortKey === key && (
                    <span className="replay-dir">{hook.sortDir === 'asc' ? '↑' : '↓'}</span>
                  )}
                </button>
              ))}
            </div>

            <ul className="replay-list">
              {sorted.map((r) => (
                <li key={r.id} className="replay-row">
                  <button
                    className={`replay-row-main ${hook.loaded?.meta.id === r.id ? 'active' : ''}`}
                    onClick={() => openRow(r)}
                  >
                    <Icon.Play size={14} />
                    <div className="replay-row-text">
                      <strong title={r.path}>{r.id}</strong>
                      <span className="replay-row-sub">
                        {r.error ? `⚠ ${r.error}` : `${formatDuration(r.durationSeconds)} · ${formatBytes(r.sizeBytes)}`}
                      </span>
                    </div>
                    <span className="mono replay-row-meta">
                      {formatDate(r.modified)} · {r.frames} frames
                    </span>
                  </button>
                  <div className="replay-row-actions">
                    <button className="ghost tiny" onClick={() => copyPath(r.path)} title="Copy path">
                      <Icon.Link size={12} />
                    </button>
                    <button className="ghost tiny" onClick={() => startRename(r)} title="Rename">
                      <Icon.Gear size={12} />
                    </button>
                    <button className="ghost tiny danger" onClick={() => startDelete(r)} title="Delete">
                      <Icon.Trash size={12} />
                    </button>
                  </div>
                </li>
              ))}
              {sorted.length === 0 && (
                <li className="replay-empty">
                  <Icon.Play size={20} />
                  <span>No Java replays found.</span>
                  <span className="muted">
                    Play a Fabric instance with Infinity Replay on, then come back to this page.
                  </span>
                </li>
              )}
            </ul>

            <div className="replay-panel-foot">
              <button className="ghost small" disabled={!hook.loaded} onClick={() => hook.loadLibrary()}>
                <Icon.Refresh size={12} /> Rescan library
              </button>
              <button className="ghost small" onClick={openFolder}>
                <Icon.Folder size={12} /> Open replay folder
              </button>
            </div>
          </section>

          {/* Playback */}
          <section className="replay-panel player-panel obs-panel">
            <div className="obs-head">
              <Icon.Play size={14} />
              <span>
                {hook.loaded ? hook.loaded.meta.id : 'Play a replay'}
              </span>
              {hook.loaded && <span className="muted">{hook.loaded.frames.length} {hook.loaded.frames.length === 1 ? 'frame' : 'frames'}</span>}
            </div>

            {!hook.loaded ? (
              <div className="replay-why-off obs-row">
                <span className="obs-label">No replay loaded</span>
                <span className="obs-value">
                  Select a replay from the library, or open the folder and drag a <code>.jsonl</code> file onto this page.
                </span>
              </div>
            ) : (
              <>
                {/* metadata */}
                <div className="replay-meta">
                  <div className="replay-meta-row">
                    <span className="obs-label">File</span>
                    <span className="mono" title={metaOf(hook.loaded!).path}>
                      {metaOf(hook.loaded!).path.split(/[\\/]/).pop()}
                    </span>
                    <button className="ghost tiny" onClick={() => copyPath(metaOf(hook.loaded!).path)}>
                      <Icon.Link size={12} /> Copy path
                    </button>
                  </div>
                  <div className="replay-meta-row">
                    <span className="obs-label">Started</span>
                    <span className="obs-value">{formatDate(metaOf(hook.loaded!).started)}</span>
                  </div>
                  <div className="replay-meta-row">
                    <span className="obs-label">Duration</span>
                    <span className="obs-value">{formatDuration(metaOf(hook.loaded!).durationSeconds)}</span>
                  </div>
                  <div className="replay-meta-row">
                    <span className="obs-label">Ticks</span>
                    <span className="obs-value">{metaOf(hook.loaded!).ticks}</span>
                  </div>
                  <div className="replay-meta-row">
                    <span className="obs-label">Dimension</span>
                    <span className="obs-value">{metaOf(hook.loaded!).dim}</span>
                  </div>
                  <div className="replay-meta-row">
                    <span className="obs-label">Size</span>
                    <span className="obs-value">{formatBytes(metaOf(hook.loaded!).sizeBytes)}</span>
                  </div>
                  {metaOf(hook.loaded!).error && (
                    <div className="replay-error">
                      <Icon.Close size={12} /> {metaOf(hook.loaded!).error}
                    </div>
                  )}
                </div>

                {/* preview stage */}
                <div className="replay-stage">
                  <div className="replay-stage-body">
                    <canvas
                      ref={canvasRef}
                      width={320}
                      height={240}
                      className="replay-minimap"
                      aria-label="Replay path minimap"
                    />
                    <div className="replay-stage-frame">
                      <div className="replay-frame-grid">
                        <div className="replay-frame-cell">
                          <label>Tick</label>
                          <span className="mono">{currentFrame ? currentFrame.tick : '—'}</span>
                        </div>
                        <div className="replay-frame-cell">
                          <label>Time</label>
                          <span className="mono">{currentFrame ? currentFrame.time : '—'}s</span>
                        </div>
                        <div className="replay-frame-cell">
                          <label>X</label>
                          <span className="mono">{currentFrame ? currentFrame.x.toFixed(1) : '—'}</span>
                        </div>
                        <div className="replay-frame-cell">
                          <label>Y</label>
                          <span className="mono">{currentFrame ? currentFrame.y.toFixed(1) : '—'}</span>
                        </div>
                        <div className="replay-frame-cell">
                          <label>Z</label>
                          <span className="mono">{currentFrame ? currentFrame.z.toFixed(1) : '—'}</span>
                        </div>
                        <div className="replay-frame-cell">
                          <label>Yaw</label>
                          <span className="mono">{currentFrame ? currentFrame.yaw.toFixed(1) : '—'}°</span>
                        </div>
                        <div className="replay-frame-cell">
                          <label>Pitch</label>
                          <span className="mono">{currentFrame ? currentFrame.pitch.toFixed(1) : '—'}°</span>
                        </div>
                        <div className="replay-frame-cell">
                          <label>Sprint</label>
                          <span className="mono">{currentFrame ? (currentFrame.sprint ? 'on' : 'off') : '—'}</span>
                        </div>
                        <div className="replay-frame-cell">
                          <label>Ground</label>
                          <span className="mono">{currentFrame ? (currentFrame.ground ? 'on' : 'off') : '—'}</span>
                        </div>
                        <div className="replay-frame-cell">
                          <label>Dim</label>
                          <span className="mono">{currentFrame ? currentFrame.dim : '—'}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="replay-stage-bar">
                    <span className="replay-stage-name">{metaOf(hook.loaded!).id}</span>
                    <span className="replay-stage-sub">
                      {hook.playing ? (hook.paused ? 'Paused' : 'Playing') : 'Stopped'}
                    </span>
                    <span className="replay-menu-spacer" />
                    <span className={`replay-chip ${hook.playing && !hook.paused ? 'rec' : ''}`}>
                      {hook.playing && !hook.paused ? 'Playing' : hook.paused ? 'Paused' : 'Stopped'}
                    </span>
                  </div>
                </div>

                {/* timeline / seek */}
                <div className="replay-controls">
                  <div
                    ref={timelineRef}
                    className="replay-timeline"
                    onClick={timelineClick}
                    onKeyDown={timelineKeyDown}
                    tabIndex={0}
                    role="slider"
                    aria-label="Replay timeline"
                    aria-valuemin={0}
                    aria-valuemax={hook.loaded ? hook.loaded.meta.ticks : 0}
                    aria-valuenow={hook.currentTick}
                  >
                    <div className="replay-timeline-track">
                      <div
                        className="replay-timeline-fill"
                        style={{ width: `${Math.min(100, percent)}%` }}
                      />
                      <div
                        className="replay-timeline-thumb"
                        style={{ left: `calc(${Math.min(100, percent)}% - 5px)` }}
                      />
                    </div>
                    <div className="replay-timeline-ticks">
                      {Array.from({ length: Math.min(10, hook.loaded ? Math.ceil(hook.loaded.meta.ticks / 10) : 0) }).map((_, i) => (
                        <span key={i} className="replay-tick" style={{ left: `${(i / Math.min(10, hook.loaded ? Math.ceil(hook.loaded.meta.ticks / 10) : 1)) * 100}%` }} />
                      ))}
                    </div>
                  </div>

                  <div className="replay-transport">
                    <button
                      className={`replay-btn ${hasFrames ? 'primary' : 'ghost'}`}
                      disabled={!hasFrames}
                      onClick={() => hook.setPlaying(!hook.playing)}
                    >
                      {hook.playing ? <Icon.Close size={14} /> : <Icon.Play size={14} />}
                      {hook.playing ? 'Pause' : 'Play'}
                    </button>
                    <button
                      className="replay-btn"
                      disabled={!hasFrames || !hook.playing}
                      onClick={() => hook.togglePause()}
                    >
                      {hook.paused ? <Icon.Play size={14} /> : <Icon.Close size={14} />}
                      {hook.paused ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      className="replay-btn"
                      disabled={!hasFrames}
                      onClick={() => hook.seekTick(0)}
                    >
                      <Icon.Chevron size={14} /> Start
                    </button>
                    <button
                      className="replay-btn"
                      disabled={!hasFrames}
                      onClick={() => hook.seekTick(meta ? meta.ticks - 1 : 0)}
                    >
                      <Icon.Chevron size={14} /> End
                    </button>
                    <button
                      className={`replay-btn ${hasFrames ? 'ghost' : 'ghost secondary'}`}
                      onClick={() => hook.setLoop(!hook.loop)}
                    >
                      <Icon.Refresh size={13} /> {hook.loop ? 'Loop on' : 'Loop off'}
                    </button>
                  </div>

                  <div className="replay-controls-row">
                    <label className="replay-field">
                      <span>Speed</span>
                      <select
                        value={hook.playbackSpeed}
                        onChange={(e) => hook.setPlaybackSpeed(Number(e.target.value))}
                        disabled={!hasFrames}
                      >
                        <option value={0.25}>0.25×</option>
                        <option value={0.5}>0.5×</option>
                        <option value={1}>1×</option>
                        <option value={2}>2×</option>
                        <option value={4}>4×</option>
                      </select>
                    </label>
                    <label className="replay-field">
                      <span>Volume</span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={hook.volume}
                        onChange={(e) => hook.setVolume(Number(e.target.value))}
                        disabled={!hasFrames}
                        title="Volume (reserved for future audio; no audio in this trace today)"
                      />
                      <span className="mono">{Math.round(hook.volume * 100)}%</span>
                    </label>
                    <label className="replay-field">
                      <span>Frame</span>
                      <input
                        type="number"
                        min={0}
                        max={meta ? meta.ticks - 1 : 0}
                        value={hook.currentTick}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) hook.seekTick(v);
                        }}
                        disabled={!hasFrames}
                      />
                    </label>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>

        {/* confirmation modals */}
        {confirmDelete && (
          <div className="replay-modal-backdrop">
            <div className="replay-modal">
              <h3>Delete replay?</h3>
              <p>
                This will permanently delete <strong>{confirmDelete.id}</strong> ({formatBytes(confirmDelete.sizeBytes)}).
              </p>
              <div className="replay-modal-actions">
                <button className="ghost" onClick={cancelDelete}>Cancel</button>
                <button className="danger" onClick={confirmDeleteAction}>Delete</button>
              </div>
            </div>
          </div>
        )}

        {confirmRename && (
          <div className="replay-modal-backdrop">
            <div className="replay-modal">
              <h3>Rename replay?</h3>
              <p>New name for <strong>{confirmRename.id}</strong>. The file must keep the <code>replay-…jsonl</code> form.</p>
              <input
                className="replay-input"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') confirmRenameAction();
                  if (e.key === 'Escape') cancelRename();
                }}
              />
              <div className="replay-modal-actions">
                <button className="ghost" onClick={cancelRename}>Cancel</button>
                <button className="primary" onClick={confirmRenameAction}>Rename</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
