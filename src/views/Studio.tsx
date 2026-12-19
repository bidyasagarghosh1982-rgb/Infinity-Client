import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBedrockTelemetry } from '../hooks/useBedrockTelemetry';
import { useBedrockAddOns } from '../hooks/useBedrockAddOns';
import { useBedrockPlugins } from '../hooks/useBedrockPlugins';
import { call, isDesktop, platform, relativeTime, type Bridge } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';
import { MusicPlayer } from '../components/MusicPlayer';
import { RecordingPlayer, type RecordingPlayback } from '../components/RecordingPlayer';
import { StudioRecorder, pickMimeType, type RecordingSettingsLike } from '../lib/studioRecorder';
import sceneBackdrop from '../assets/studio-scene.jpg';

interface OverlayInfo {
  available: boolean;
  path: string | null;
  sizeBytes?: number;
  builtAt?: number;
  running: boolean;
}

interface OverlaySnapshot {
  open: boolean;
  edition: string;
  instanceName: string;
  sessionStarted: number | null;
  recording: boolean;
  recordingStarted: number | null;
  hotkey: string;
  playtimeMs: number;
  recordingMs: number;
}

interface RecordingSession {
  id: string;
  started: number;
  seconds: number;
  recordingSeconds: number;
  events: number;
  label: string;
  journal: string;
  modified: number;
}

interface RecordingStats {
  lifetimeSeconds: number;
  lifetimeRecordingSeconds: number;
  sessionCount: number;
  sessions: RecordingSession[];
}

interface CaptureSource {
  id: string;
  name: string;
  kind: 'screen' | 'window';
  displayId: string | null;
  thumbnail: string | null;
  appIcon: string | null;
}

interface VideoEntry {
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

interface SavedVideo {
  ok: true;
  id: string;
  file: string;
  name: string;
  size: number;
  durationMs: number;
  width: number | null;
  height: number | null;
}

interface RecordingState {
  settings: RecordingSettingsLike & { directory: string };
  directory: string;
  freeBytes: number | null;
  recording: boolean;
}

interface Scene {
  id: string;
  label: string;
}

const SCENES_KEY = 'infinity.studio.scenes.v1';

const DEFAULT_SCENES: Scene[] = [
  { id: 'main', label: 'Main' },
  { id: 'gameplay', label: 'Gameplay' },
  { id: 'facecam', label: 'Facecam' },
  { id: 'starting-soon', label: 'Starting Soon' },
  { id: 'be-right-back', label: 'Be Right Back' },
  { id: 'ending', label: 'Ending' }
];

const SCENE_ICONS = [Icon.Layers, Icon.Play, Icon.User, Icon.Bolt, Icon.Cube, Icon.Close];

const DEFAULT_PREFS: RecordingSettingsLike & { directory: string } = {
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

function initialStudio(): { scenes: Scene[]; active: string } {
  try {
    const raw = localStorage.getItem(SCENES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.scenes) && parsed.scenes.length) {
        const scenes: Scene[] = parsed.scenes
          .filter((s: any) => s && typeof s.id === 'string' && typeof s.label === 'string')
          .map((s: any) => ({ id: s.id, label: s.label }));
        if (scenes.length) {
          const active = scenes.some((s) => s.id === parsed.active) ? parsed.active : scenes[0].id;
          return { scenes, active };
        }
      }
    }
  } catch {
    /* first run or storage disabled */
  }
  return { scenes: DEFAULT_SCENES, active: DEFAULT_SCENES[0].id };
}

function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = total % 60;
  const minutes = Math.floor(total / 60);
  const hours = Math.floor(minutes / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(minutes % 60)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

function extractTelemetryField(line: string, key: string): string {
  if (!line.startsWith('telemetry|')) return '—';
  const re = new RegExp(key + '=([^|]*)');
  const m = line.match(re);
  return m ? m[1] : '—';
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

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round(bytes)} B`;
}

function resolutionLabel(width: number | null, height: number | null): string {
  return width && height ? `${width}×${height}` : '—';
}

const EMPTY_STATE: RecordingStats = {
  lifetimeSeconds: 0,
  lifetimeRecordingSeconds: 0,
  sessionCount: 0,
  sessions: []
};

/**
 * Record Studio — an OBS-shaped workspace over real Chromium capture.
 *
 * Video comes from display capture of the source picked here; the main process writes every
 * encoded chunk to disk and only reports success after the file is closed and verified. The HUD,
 * scenes, telemetry and add-on panels are unchanged.
 */
export function StudioView() {
  const { setPage } = useApp();
  const [info, setInfo] = useState<OverlayInfo | null>(null);
  const [session, setSession] = useState<OverlaySnapshot | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState<RecordingStats>(EMPTY_STATE);
  const [folderPath, setFolderPath] = useState<string | null>(null);
  const [openingFolder, setOpeningFolder] = useState(false);
  const [folderNote, setFolderNote] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const [pendingSource, setPendingSource] = useState<string | null>(null);
  const [approvingPlugin, setApprovingPlugin] = useState(false);
  const sessionCount = stats.sessionCount || stats.sessions.length;

  const initial = useMemo(initialStudio, []);
  const [scenes, setScenes] = useState<Scene[]>(initial.scenes);
  const [activeId, setActiveId] = useState(initial.active);
  const [addingScene, setAddingScene] = useState(false);
  const [draftScene, setDraftScene] = useState('');
  const activeScene = scenes.find((s) => s.id === activeId) || scenes[0];

  // ---- video recording -----------------------------------------------------
  const recorderRef = useRef<StudioRecorder | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [recMode, setRecMode] = useState<'idle' | 'starting' | 'recording' | 'paused' | 'stopping'>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [levels, setLevels] = useState({ mic: 0, desktop: 0 });
  const [prefs, setPrefs] = useState<RecordingSettingsLike & { directory: string }>(DEFAULT_PREFS);
  const [videoDir, setVideoDir] = useState('');
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  const [sources, setSources] = useState<CaptureSource[]>([]);
  const [sourceId, setSourceId] = useState('');
  const [showSources, setShowSources] = useState(false);
  const [showRecSettings, setShowRecSettings] = useState(false);
  const [loadingSources, setLoadingSources] = useState(false);
  const [outputName, setOutputName] = useState('');
  const [bytesWritten, setBytesWritten] = useState(0);
  const [saved, setSaved] = useState<SavedVideo | null>(null);
  const [saveNote, setSaveNote] = useState('');
  const [screenshotPath, setScreenshotPath] = useState('');
  const [history, setHistory] = useState<VideoEntry[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [renaming, setRenaming] = useState<{ file: string; value: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [playback, setPlayback] = useState<RecordingPlayback | null>(null);

  /** Opens a saved recording in the Studio player, which streams it in-app instead of handing the
   *  file to another application. The file itself is only read. */
  const openRecording = useCallback(async (file: string) => {
    try {
      const next = await call<RecordingPlayback>('recording:play', file);
      if (!next || !next.ok) {
        setError(next?.error || 'Could not open that recording — it may have been moved or is still being written.');
        return;
      }
      setError('');
      setPlayback(next);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  const isRecording = recMode === 'recording' || recMode === 'paused';
  const recBusy = recMode === 'starting' || recMode === 'stopping';
  const selectedSource = sources.find((s) => s.id === sourceId) || null;
  const mime = useMemo(() => pickMimeType(), []);

  useEffect(() => {
    try {
      localStorage.setItem(SCENES_KEY, JSON.stringify({ scenes, active: activeScene.id }));
    } catch {
      /* storage disabled — the list still works for this session */
    }
  }, [scenes, activeScene.id]);

  const refresh = useCallback(async () => {
    const next = await Promise.all([
      call<OverlayInfo>('overlay:info').catch(() => null),
      call<OverlaySnapshot>('bedrock:overlay-state').catch(() => null),
      call<RecordingStats>('recording:stats').catch(() => EMPTY_STATE)
    ]);
    if (next[0]) setInfo(next[0]);
    if (next[1]) setSession(next[1]);
    if (next[2]) setStats(next[2]);
  }, []);

  useEffect(() => {
    refresh();
    const id = window.setInterval(refresh, 1000);
    return () => window.clearInterval(id);
  }, [refresh]);

  // Capture settings and the real recordings folder come from the main process.
  useEffect(() => {
    call<RecordingState>('recording:state')
      .then((value) => {
        if (!value) return;
        setPrefs({ ...DEFAULT_PREFS, ...value.settings });
        setVideoDir(value.directory);
        setFreeBytes(value.freeBytes);
        setFolderPath((current) => current || value.directory);
      })
      .catch(() => {});
    call<VideoEntry[]>('recording:history')
      .then((value) => setHistory(Array.isArray(value) ? value : []))
      .catch(() => {});
  }, []);

  const loadSources = useCallback(async () => {
    setLoadingSources(true);
    try {
      const list = await call<CaptureSource[]>('recording:sources');
      const items = Array.isArray(list) ? list : [];
      setSources(items);
      setSourceId((current) => (items.some((s) => s.id === current) ? current : items[0]?.id || ''));
      if (!items.length) setHistoryError('Windows exposed no capture sources. Check screen-recording permission and try again.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingSources(false);
    }
  }, []);

  useEffect(() => {
    loadSources();
  }, [loadSources]);

  const loadHistory = useCallback(async () => {
    try {
      const list = await call<VideoEntry[]>('recording:history');
      setHistory(Array.isArray(list) ? list : []);
      setHistoryError('');
    } catch (err) {
      setHistoryError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!media?.enumerateDevices) return;
    const read = () =>
      media
        .enumerateDevices()
        .then((devices) => setAudioDevices(devices.filter((d) => d.kind === 'audioinput')))
        .catch(() => {});
    read();
    media.addEventListener?.('devicechange', read);
    return () => media.removeEventListener?.('devicechange', read);
  }, []);

  const savePrefs = async (patch: Partial<RecordingSettingsLike & { directory: string }>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    recorderRef.current?.applyVolumes(next);
    try {
      const state = await call<RecordingState>('recording:save-settings', patch);
      if (state) {
        setPrefs({ ...DEFAULT_PREFS, ...state.settings });
        setVideoDir(state.directory);
        setFreeBytes(state.freeBytes);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const chooseFolder = async () => {
    try {
      const result = await call<{ ok: boolean; directory?: string }>('recording:choose-folder');
      if (result?.ok && result.directory) {
        setVideoDir(result.directory);
        setFolderPath(result.directory);
        setPrefs((current) => ({ ...current, directory: result.directory || '' }));
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const openRecordings = async () => {
    setOpeningFolder(true);
    setFolderNote('');
    try {
      const result = await call<{ path: string; opened: boolean; error?: string }>('recording:open-video-folder');
      setFolderPath(result?.path || null);
      setFolderNote(result?.opened ? `Opened ${result.path}` : result?.error || 'The recordings folder could not be opened.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setOpeningFolder(false);
    }
  };

  const startRecording = async () => {
    if (recBusy || isRecording) return;
    setError('');
    setSaveNote('');
    setScreenshotPath('');
    if (!sourceId) {
      setShowSources(true);
      setError('Choose a capture source before recording.');
      return;
    }
    setRecMode('starting');
    const recorder = new StudioRecorder((channel, ...args) => call(channel, ...args));
    try {
      await recorder.start({
        sourceId,
        sourceName: selectedSource?.name,
        scene: activeScene.label,
        settings: prefs
      });
      recorderRef.current = recorder;
      setElapsedMs(0);
      setBytesWritten(0);
      setOutputName(recorder.name);
      setRecMode('recording');
      if (recorder.micError) setError(recorder.micError);
    } catch (err) {
      recorderRef.current = null;
      setRecMode('idle');
      setError((err as Error).message);
    }
  };

  const stopRecording = async () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    setRecMode('stopping');
    try {
      const result = await recorder.stop();
      setSaved(result);
      setBytesWritten(result.size);
      setElapsedMs(result.durationMs);
      setOutputName(result.name);
      setSaveNote(`Saved ${formatBytes(result.size)} to ${result.file}`);
      setLevels({ mic: 0, desktop: 0 });
      await loadHistory();
    } catch (err) {
      setSaved(null);
      setError((err as Error).message);
      setElapsedMs(0);
    } finally {
      recorderRef.current = null;
      setRecMode('idle');
    }
  };

  const togglePause = () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (recorder.paused) {
      recorder.resume();
      setRecMode('recording');
    } else {
      recorder.pause();
      setRecMode('paused');
    }
  };

  const takeScreenshot = async () => {
    const recorder = recorderRef.current;
    if (!recorder) {
      setError('Start a capture first — a screenshot is taken from the live capture.');
      return;
    }
    try {
      const file = await recorder.screenshot(videoRef.current);
      setScreenshotPath(file);
      setSaveNote(`Screenshot saved to ${file}`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  // Live duration and real audio levels, only while a capture is open.
  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      const recorder = recorderRef.current;
      if (!recorder) return;
      setElapsedMs(recorder.elapsedMs());
      setLevels(recorder.levels());
      setBytesWritten(recorder.bytesWritten);
    }, 250);
    return () => window.clearInterval(id);
  }, [isRecording]);

  // The stage shows the actual captured frames while a recording is open.
  useEffect(() => {
    const video = videoRef.current;
    const recorder = recorderRef.current;
    if (!video) return;
    if (isRecording && recorder?.previewStream) {
      video.srcObject = recorder.previewStream;
      video.play().catch(() => {});
    } else {
      video.srcObject = null;
    }
  }, [isRecording, recMode]);

  // One stable bridge for the three hooks: a fresh object every render would restart their
  // polling loops on each paint.
  const bridge = useMemo<Bridge>(
    () => ({
      invoke: (channel: string, ...args: unknown[]) => call(channel, ...args),
      on: () => () => {},
      platform,
      isElectron: isDesktop
    }),
    []
  );
  const telemetryPanel = useBedrockTelemetry(bridge);
  const addonPanel = useBedrockAddOns(bridge);
  const pluginPanel = useBedrockPlugins(bridge);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleHud = () =>
    act(() =>
      session?.open ? call('bedrock:overlay-stop') : call('bedrock:overlay-start', activeScene.label)
    );

  const addScene = () => {
    const label = draftScene.trim();
    setDraftScene('');
    setAddingScene(false);
    if (!label) return;
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `scene-${Date.now()}`;
    if (scenes.some((s) => s.id === id)) {
      setActiveId(id);
      return;
    }
    setScenes([...scenes, { id, label }]);
    setActiveId(id);
  };

  const running = !!session?.open;
  const fps = telemetryPanel.telemetryValid ? extractTelemetryField(telemetryPanel.telemetry, 'fps') : '—';
  const hudActive = running;
  const activeSources = 2 + (hudActive ? 1 : 0) + (isRecording ? 1 : 0);

  return (
    <div className="page vs-page">
      <div className="vs-shell">
        <header className="vs-bar">
          <div className="vs-brandrow">
            <span className="vs-logo">
              <Icon.Play size={15} />
            </span>
            <div className="vs-brand">
              <h1>Infinity Studio</h1>
              <span>Record · Stream · Create</span>
            </div>
            <span className="vs-motto">Your story. In higher quality.</span>
            <span className={`vs-live ${isRecording ? 'rec' : running ? 'hud' : ''}`}>
              <i />
              {isRecording ? (recMode === 'paused' ? 'Paused' : 'Recording') : running ? 'HUD live' : 'Ready'}
            </span>
          </div>

          <nav className="vs-menu" aria-label="Studio actions">
            <button disabled={busy} onClick={toggleHud}>
              {running ? 'Stop HUD' : 'Start HUD'}
            </button>
            <button
              disabled={recBusy}
              onClick={() => (isRecording ? stopRecording() : startRecording())}
            >
              {isRecording ? 'Stop recording' : 'Record'}
            </button>
            <button disabled={recBusy || !isRecording} onClick={togglePause}>
              {recMode === 'paused' ? 'Resume' : 'Pause'}
            </button>
            <button disabled={!isRecording} onClick={takeScreenshot}>
              Screenshot
            </button>
            <button onClick={() => setShowSources(true)}>Sources</button>
            <button disabled={openingFolder} onClick={openRecordings}>
              Recordings
            </button>
            <button className={showRecSettings ? 'on' : ''} onClick={() => setShowRecSettings(true)}>
              Settings
            </button>
            <button className={showHelp ? 'on' : ''} onClick={() => setShowHelp((v) => !v)}>
              Help
            </button>
            <span className="vs-menu-spacer" />
            <button className="vs-menu-icon" onClick={refresh} title="Refresh">
              <Icon.Refresh size={12} />
            </button>
          </nav>
        </header>

        {showHelp && (
          <div className="vs-help">
            <Icon.Bolt size={14} />
            <p>
              Recording captures the source you pick with real Chromium desktop capture and writes it to{' '}
              <code>{videoDir || prefs.directory || 'your Videos folder'}</code>. <strong>Right Shift</strong> hides the
              HUD, <strong>Alt+F3</strong> marks HUD recording on the session journal. Video, pause and resume are
              controlled here; a take only appears in history once its file is finalized and verified.
              {!info?.available && ' Build the overlay with native\\infinity-overlay\\build.bat first.'}
            </p>
          </div>
        )}

        {error && (
          <div className="inline-error">
            <Icon.Close size={14} />
            <span>{error}</span>
          </div>
        )}

        {saved && (
          <div className="vs-save-banner">
            <Icon.Check size={14} className="good" />
            <span>
              <strong>{saved.name}</strong> saved · {formatBytes(saved.size)} · {clock(saved.durationMs)} ·{' '}
              {resolutionLabel(saved.width, saved.height)}
            </span>
            <button className="ghost small" onClick={() => openRecording(saved.file)}>
              Play
            </button>
            <button className="ghost small" onClick={() => call('recording:reveal', saved.file).catch(() => {})}>
              Show in folder
            </button>
            <span className="mono vs-save-path" title={saved.file}>
              {saved.file}
            </span>
          </div>
        )}

        <div className="vs-grid">
          <aside className="vs-panel vs-scenes">
            <div className="vs-panel-head">
              <Icon.Layers size={13} />
              <span>Scenes</span>
              <button className="vs-mini" onClick={() => setAddingScene(true)} title="Add scene">
                <Icon.Plus size={12} />
              </button>
            </div>
            <div className="vs-scene-list">
              {scenes.map((scene, index) => {
                const SceneIcon = SCENE_ICONS[index % SCENE_ICONS.length];
                return (
                  <button
                    key={scene.id}
                    className={`vs-scene ${scene.id === activeScene.id ? 'active' : ''}`}
                    onClick={() => setActiveId(scene.id)}
                  >
                    <span className="vs-scene-icon">
                      <SceneIcon size={14} />
                    </span>
                    <span className="vs-scene-label">{scene.label}</span>
                    {running && scene.id === activeScene.id && <span className="vs-scene-live">LIVE</span>}
                  </button>
                );
              })}
              {addingScene && (
                <input
                  className="vs-scene-input"
                  autoFocus
                  placeholder="Scene name"
                  value={draftScene}
                  onChange={(e) => setDraftScene(e.target.value)}
                  onBlur={addScene}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addScene();
                    if (e.key === 'Escape') {
                      setAddingScene(false);
                      setDraftScene('');
                    }
                  }}
                />
              )}
            </div>
            <p className="vs-note">A scene names the session and the recording file.</p>
          </aside>

          <section className="vs-stage">
            <div className="vs-stage-body">
              {isRecording ? (
                <video ref={videoRef} className="vs-preview-video" muted autoPlay playsInline />
              ) : (
                <div className="vs-stage-art" style={{ backgroundImage: `url(${sceneBackdrop})` }} />
              )}
              <div className="vs-stage-scrim" />
              <div className={`vs-hud ${running ? 'live' : ''}`}>
                <div className="vs-hud-row">
                  <div className="vs-hud-title">
                    <span className="vs-hud-kicker">Infinity Studio</span>
                    <strong>{activeScene.label}</strong>
                    <span className="vs-hud-tag">Same world. Bigger goals.</span>
                  </div>
                  <div className="vs-hud-rec">
                    <span className={isRecording ? 'on' : ''}>
                      <i />
                      {isRecording ? (recMode === 'paused' ? 'PAUSED' : 'REC') : 'IDLE'}
                    </span>
                    <em className="mono">{clock(isRecording ? elapsedMs : 0)}</em>
                  </div>
                </div>
                <div className="vs-hud-row vs-hud-foot">
                  <span>
                    {isRecording
                      ? `Capturing ${selectedSource?.name || 'source'}`
                      : running
                        ? session?.instanceName || 'Bedrock session'
                        : 'HUD off — preview only'}
                  </span>
                  <span className="mono">
                    play {clock(session?.playtimeMs || 0)} · {fps === '—' ? 'fps —' : `${fps} fps`}
                  </span>
                </div>
              </div>
            </div>
            <div className="vs-stage-bar">
              <span className="vs-stage-name">{activeScene.label}</span>
              <span className="vs-stage-sub">{isRecording ? 'Capture preview' : 'Preview'}</span>
              <span className="vs-menu-spacer" />
              <span className={`vs-chip ${running ? 'ok' : ''}`}>{running ? 'HUD on' : 'HUD off'}</span>
              <span className={`vs-chip ${isRecording ? 'rec' : ''}`}>
                {recMode === 'paused' ? 'Paused' : isRecording ? 'Recording' : 'Not recording'}
              </span>
            </div>
          </section>

          <aside className="vs-panel vs-controls">
            <div className="vs-panel-head">
              <Icon.Gear size={13} />
              <span>Controls</span>
              <span className="vs-panel-sub mono">{mime ? (mime.includes('mp4') ? 'MP4' : 'WebM') : 'no codec'}</span>
            </div>
            <div className="vs-controls-body">
              <button
                className={`vs-ctl ${isRecording ? 'danger' : 'primary'}`}
                disabled={recBusy}
                onClick={() => (isRecording ? stopRecording() : startRecording())}
              >
                {recBusy ? <Icon.Refresh size={13} /> : isRecording ? <Icon.Close size={13} /> : <Icon.Play size={13} />}
                {recMode === 'starting'
                  ? 'Starting…'
                  : recMode === 'stopping'
                    ? 'Finalizing…'
                    : isRecording
                      ? 'Stop recording'
                      : 'Start recording'}
              </button>
              <button className="vs-ctl" disabled={recBusy || !isRecording} onClick={togglePause}>
                <span className="vs-ctl-tile">
                  <Icon.Play size={12} />
                </span>
                {recMode === 'paused' ? 'Resume recording' : 'Pause recording'}
              </button>
              <button className="vs-ctl" disabled={!isRecording} onClick={takeScreenshot}>
                <span className="vs-ctl-tile">
                  <Icon.Eye size={12} />
                </span>
                Screenshot
              </button>
              <button className="vs-ctl" disabled={recBusy} onClick={() => setShowSources(true)}>
                <span className="vs-ctl-tile">
                  <Icon.Layers size={12} />
                </span>
                Select capture source
              </button>
              <button className="vs-ctl" disabled={openingFolder} onClick={openRecordings}>
                <span className="vs-ctl-tile">
                  <Icon.Folder size={12} />
                </span>
                Open recordings folder
              </button>
              <button className="vs-ctl" onClick={() => setShowRecSettings(true)}>
                <span className="vs-ctl-tile">
                  <Icon.Gear size={12} />
                </span>
                Recording settings
              </button>
            </div>
            <div className="vs-panel-foot">
              <div className="vs-field">
                <label>Source</label>
                <span className="vs-field-value" title={selectedSource?.name || ''}>
                  {selectedSource?.name || (loadingSources ? 'scanning…' : 'none')}
                </span>
              </div>
              <div className="vs-field">
                <label>Output</label>
                <span className="vs-field-value mono" title={outputName}>
                  {isRecording ? outputName : mime ? `${mime.includes('mp4') ? 'MP4' : 'WebM'} · auto-named` : '—'}
                </span>
              </div>
              <div className="vs-field">
                <label>Save</label>
                <span className="vs-field-value">
                  {recMode === 'stopping'
                    ? 'finalizing…'
                    : saved
                      ? 'verified'
                      : isRecording
                        ? `written · ${formatBytes(bytesWritten)}`
                        : 'idle'}
                </span>
              </div>
            </div>
          </aside>
        </div>

        <div className="vs-dock">
          <section className="vs-panel vs-sources">
            <div className="vs-panel-head">
              <Icon.Layers size={13} />
              <span>Sources</span>
              <span className="vs-panel-sub">{activeSources} active</span>
            </div>
            <div className="vs-source-list">
              <div className={`vs-source ${running ? '' : 'off'}`}>
                <span className="vs-source-icon">
                  <Icon.Layers size={13} />
                </span>
                <span className="vs-source-text">
                  <strong>Native HUD</strong>
                  <small>{info?.available ? 'infinity-overlay.exe' : 'Electron HUD · native build missing'}</small>
                </span>
                <button
                  className={`vs-icon-toggle ${running ? 'on' : ''}`}
                  disabled={busy}
                  onClick={toggleHud}
                  title={running ? 'Stop the HUD' : 'Start the HUD'}
                >
                  <Icon.Eye size={13} />
                </button>
              </div>
              <div className={`vs-source ${telemetryPanel.telemetryValid ? '' : 'off'}`}>
                <span className="vs-source-icon">
                  <Icon.Bolt size={13} />
                </span>
                <span className="vs-source-text">
                  <strong>Telemetry overlay</strong>
                  <small>{telemetryPanel.telemetryStatus || 'estimating'}</small>
                </span>
                <button
                  className={`vs-icon-toggle ${telemetryPanel.telemetryValid ? 'on' : ''}`}
                  disabled={busy || !info?.available}
                  onClick={() => (telemetryPanel.telemetryValid ? telemetryPanel.stop() : telemetryPanel.start())}
                  title={telemetryPanel.telemetryValid ? 'Stop telemetry' : 'Start telemetry'}
                >
                  <Icon.Eye size={13} />
                </button>
              </div>
              <div className={`vs-source ${isRecording ? '' : 'off'}`}>
                <span className="vs-source-icon">
                  <Icon.Play size={12} />
                </span>
                <span className="vs-source-text">
                  <strong>Display capture</strong>
                  <small>{isRecording ? selectedSource?.name || 'capturing' : selectedSource?.name || 'pick a source'}</small>
                </span>
                <button className="vs-icon-toggle" onClick={() => setShowSources(true)} title="Select capture source">
                  <Icon.Gear size={12} />
                </button>
              </div>
              <div className={`vs-source ${running ? '' : 'off'}`}>
                <span className="vs-source-icon">
                  <Icon.Cube size={13} />
                </span>
                <span className="vs-source-text">
                  <strong>Game session</strong>
                  <small>{running ? session?.instanceName || 'Bedrock session' : 'not running'}</small>
                </span>
                <span className="vs-source-lock">
                  <Icon.Lock size={11} />
                </span>
              </div>
            </div>
          </section>

          <section className="vs-panel vs-mixer">
            <div className="vs-panel-head">
              <Icon.Volume size={13} />
              <span>Audio mixer</span>
              <span className="vs-panel-sub">
                {prefs.muted ? 'muted' : isRecording ? 'live' : 'no signal'}
              </span>
            </div>
            <div className="vs-mixer-list">
              <div className="vs-channel">
                <div className="vs-channel-head">
                  <span>Desktop audio</span>
                  <span className="mono">{isRecording && levels.desktop > 0.002 ? `${Math.round(levels.desktop * 100)}%` : '−∞ dB'}</span>
                </div>
                <div className="vs-channel-row">
                  <span className={`vs-meter ${isRecording ? 'on' : ''}`}>
                    <i style={{ transform: `scaleX(${isRecording ? Math.max(0.015, levels.desktop) : 0.015})` }} />
                  </span>
                  <button
                    className={`vs-mini-toggle ${prefs.desktopAudio ? 'on' : ''}`}
                    onClick={() => savePrefs({ desktopAudio: !prefs.desktopAudio })}
                    title="Capture desktop audio"
                  >
                    <Icon.Volume size={12} />
                  </button>
                  <input
                    className="vs-range"
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={prefs.desktopVolume}
                    onChange={(e) => savePrefs({ desktopVolume: Number(e.target.value) })}
                    title="Desktop volume"
                  />
                </div>
              </div>
              <div className="vs-channel">
                <div className="vs-channel-head">
                  <span>Mic / Aux</span>
                  <span className="mono">{isRecording && levels.mic > 0.002 ? `${Math.round(levels.mic * 100)}%` : '−∞ dB'}</span>
                </div>
                <div className="vs-channel-row">
                  <span className={`vs-meter ${isRecording && prefs.mic ? 'on' : ''}`}>
                    <i style={{ transform: `scaleX(${isRecording && prefs.mic ? Math.max(0.015, levels.mic) : 0.015})` }} />
                  </span>
                  <button
                    className={`vs-mini-toggle ${prefs.mic ? 'on' : ''}`}
                    onClick={() => savePrefs({ mic: !prefs.mic })}
                    title="Record the microphone"
                  >
                    <Icon.Mic size={12} />
                  </button>
                  <input
                    className="vs-range"
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={prefs.micVolume}
                    onChange={(e) => savePrefs({ micVolume: Number(e.target.value) })}
                    title="Microphone volume"
                  />
                </div>
                {prefs.mic && (
                  <select
                    className="vs-input vs-mic-select"
                    value={prefs.micDeviceId}
                    onChange={(e) => savePrefs({ micDeviceId: e.target.value })}
                  >
                    <option value="">Default microphone</option>
                    {audioDevices.map((device, index) => (
                      <option key={device.deviceId || index} value={device.deviceId}>
                        {device.label || `Microphone ${index + 1}`}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="vs-mixer-foot">
                <button className={`vs-ctl small ${prefs.muted ? 'on' : ''}`} onClick={() => savePrefs({ muted: !prefs.muted })}>
                  {prefs.muted ? 'Unmute all' : 'Mute all'}
                </button>
                <span className="vs-note-inline">
                  {prefs.desktopAudio
                    ? platform === 'win32'
                      ? 'Desktop audio uses Windows loopback.'
                      : 'Desktop audio is Windows-only; the microphone is used instead.'
                    : 'Desktop audio is off.'}
                </span>
              </div>
            </div>
            <p className="vs-note">
              Meters show real signal from the live capture. When nothing is recording there is no audio path, so the
              meters stay at zero.
            </p>
          </section>

          <section className="vs-panel vs-stats">
            <div className="vs-panel-head">
              <Icon.Bolt size={13} />
              <span>Stats</span>
            </div>
            <div className="vs-stats-body">
              <div className="vs-stat">
                <span>HUD</span>
                <strong className={running ? 'good' : ''}>{running ? 'On' : 'Off'}</strong>
              </div>
              <div className="vs-stat">
                <span>Recording</span>
                <strong className={isRecording ? 'good' : ''}>
                  {recMode === 'paused' ? 'Paused' : isRecording ? 'On' : 'Off'}
                </strong>
              </div>
              <div className="vs-stat">
                <span>Duration</span>
                <strong className="mono">{clock(isRecording ? elapsedMs : saved ? saved.durationMs : 0)}</strong>
              </div>
              <div className="vs-stat">
                <span>Resolution</span>
                <strong className="mono">
                  {resolutionLabel(
                    isRecording ? recorderRef.current?.width || null : saved?.width || null,
                    isRecording ? recorderRef.current?.height || null : saved?.height || null
                  )}
                </strong>
              </div>
              <div className="vs-stat">
                <span>FPS (est.)</span>
                <strong className="mono">{fps}</strong>
              </div>
              <div className="vs-stat">
                <span>Disk free</span>
                <strong className="mono">{freeBytes === null ? '—' : formatBytes(freeBytes)}</strong>
              </div>
              <div className="vs-stat">
                <span>Recorded (all time)</span>
                <strong className="mono">{formatDuration(stats.lifetimeRecordingSeconds)}</strong>
              </div>
            </div>
          </section>
        </div>

        <div className="vs-statusbar">
          <span>Infinity Studio 1.0.0</span>
          <span className="vs-status-sep">|</span>
          <span>Built for Creators ♥</span>
          <span className="vs-menu-spacer" />
          {saveNote && <span className="vs-status-note mono">{saveNote}</span>}
          <span className="vs-status-note">
            {history.length} {history.length === 1 ? 'video' : 'videos'} saved
          </span>
          <span className={`vs-live ${isRecording ? 'rec' : running ? 'hud' : ''}`}>
            <i />
            {isRecording ? (recMode === 'paused' ? 'Paused' : 'Recording') : running ? 'Live' : 'Ready'}
          </span>
        </div>

        <div className="vs-section-head">
          <h2>Session details</h2>
          <span className="muted">Journals, telemetry and native tooling</span>
        </div>

        <div className="studio-grid">
          {/* Recordings folder panel */}
          <section className="obs-panel folder-panel">
            <div className="obs-head">
              <Icon.Folder size={14} />
              <span>Recordings folder</span>
              <button className="ghost small" disabled={openingFolder} onClick={openRecordings}>
                <Icon.Refresh size={12} /> {openingFolder ? 'Opening…' : 'Open folder'}
              </button>
            </div>
            <div className="obs-row">
              <span className="obs-label">Path</span>
              <span className="mono folder-path" title={folderPath || videoDir}>
                {folderPath || videoDir || '—'}
              </span>
            </div>
            <div className="obs-row">
              <span className="obs-label">Free space</span>
              <span className="obs-value">{freeBytes === null ? '—' : formatBytes(freeBytes)}</span>
            </div>
            <div className="obs-row">
              <span className="obs-label">Saved videos</span>
              <span className="obs-value">{history.length}</span>
            </div>
            <div className="obs-row">
              <span className="obs-label">HUD sessions</span>
              <span className="obs-value">{sessionCount}</span>
            </div>
            <div className="obs-row">
              <span className="obs-label">Lifetime recorded</span>
              <span className="obs-value">{formatDuration(stats.lifetimeRecordingSeconds)}</span>
            </div>
            {folderNote && <p className="obs-note">{folderNote}</p>}
            <div className="obs-actions">
              <button className="ghost small" onClick={chooseFolder}>
                <Icon.Folder size={12} /> Change folder
              </button>
              <button className="ghost small" onClick={() => setShowRecSettings(true)}>
                <Icon.Gear size={12} /> Capture settings
              </button>
            </div>
          </section>

          {/* Bedrock telemetry panel */}
          <section className="obs-panel telemetry-panel">
            <div className="obs-head">
              <Icon.Bolt size={14} />
              <span>Bedrock telemetry</span>
              <span className="muted obs-sub">estimates from the launcher side</span>
            </div>
            <div className="obs-row">
              <span className="obs-label">Status</span>
              <span className={`pill ${telemetryPanel.telemetryValid ? 'ok' : ''}`}>
                {telemetryPanel.telemetryStatus || 'estimating'}
              </span>
            </div>
            <div className="obs-row">
              <span className="obs-label">Telemetry line</span>
              <span className="mono">{telemetryPanel.telemetry || '—'}</span>
            </div>
            <div className="obs-row">
              <span className="obs-label">FPS</span>
              <span className="obs-value">{fps}</span>
            </div>
            <div className="obs-row">
              <span className="obs-label">CPS</span>
              <span className="obs-value">
                {telemetryPanel.telemetryValid ? extractTelemetryField(telemetryPanel.telemetry, 'cps') : '—'}
              </span>
            </div>
            <div className="obs-row">
              <span className="obs-label">Keystrokes</span>
              <span className="obs-value">
                {telemetryPanel.telemetryValid ? extractTelemetryField(telemetryPanel.telemetry, 'keys') : '—'}
              </span>
            </div>
            <div className="obs-actions">
              <button className="ghost small" disabled={busy} onClick={() => telemetryPanel.openFolder()}>
                <Icon.Folder size={12} /> Open telemetry folder
              </button>
            </div>
            <p className="obs-hint">
              Telemetry is gathered by the overlay host watching the game window and the keyboard — it is an estimate,
              not an engine reading. The HUD paints the same line.
            </p>
          </section>

          {/* Bedrock add-ons / resource packs panel */}
          <section className="obs-panel addon-panel">
            <div className="obs-head">
              <Icon.Cube size={14} />
              <span>Bedrock add-ons &amp; resource packs</span>
              <span className="muted obs-sub">placed into the real com.mojang folder</span>
            </div>
            <div className="obs-row">
              <span className="obs-label">Bedrock installed</span>
              <span className={`pill ${addonPanel.info.installed ? 'ok' : 'warn'}`}>
                {addonPanel.info.installed ? 'Yes' : 'No'}
              </span>
            </div>
            {addonPanel.info.error && (
              <div className="inline-error">
                <Icon.Close size={14} />
                <span>{addonPanel.info.error}</span>
              </div>
            )}
            <div className="obs-row">
              <span className="obs-label">Selected file</span>
              <span className="mono">{addonPanel.classify?.reason ? addonPanel.classify.reason : '—'}</span>
            </div>
            {addonPanel.classify && (
              <div className="inline-error">
                {addonPanel.classify.isBedrock ? (
                  <>
                    <Icon.Check size={14} className="good" />
                    <span>
                      {addonPanel.classify.kind === 'incompatible' ? 'Incompatible with Bedrock' : 'Bedrock content'} —{' '}
                      {addonPanel.classify.reason}
                    </span>
                  </>
                ) : (
                  <>
                    <Icon.Close size={14} />
                    <span>{addonPanel.classify.reason}</span>
                  </>
                )}
              </div>
            )}
            <div className="obs-actions">
              <button
                className="ghost small"
                disabled={busy}
                onClick={async () => {
                  const s = await addonPanel.pick();
                  if (s) setPendingSource(s);
                }}
              >
                <Icon.Folder size={12} /> Choose add-on / pack
              </button>
              <button
                className="primary small"
                disabled={busy || !addonPanel.classify?.isBedrock || addonPanel.placing || !pendingSource}
                onClick={() =>
                  addonPanel.place({
                    type: addonPanel.classify?.kind === 'resource-pack' ? 'resource-pack' : 'add-on',
                    source: pendingSource!,
                    name: ''
                  })
                }
              >
                {addonPanel.placing
                  ? 'Placing…'
                  : addonPanel.placeResult?.alreadyExists
                    ? 'Already placed'
                    : 'Place in Bedrock'}
              </button>
            </div>
            {addonPanel.placeResult && (
              <div className={`obs-note mono ${addonPanel.placeResult.ok ? 'good' : 'bad'}`}>
                {addonPanel.placeResult.ok
                  ? addonPanel.placeResult.alreadyExists
                    ? 'Already in the Bedrock folder'
                    : 'Placed in Bedrock folder'
                  : addonPanel.placeResult.error}
                {addonPanel.placeResult.copiedTo && ` → ${addonPanel.placeResult.copiedTo}`}
              </div>
            )}
            {pendingSource && addonPanel.classify?.isBedrock && (
              <div className="obs-note">
                Placing <span className="mono">{pendingSource.split(/[\\/]/).pop()}</span> into the Bedrock folder.
              </div>
            )}
            <p className="obs-hint">
              Bedrock is a different platform from Java. It cannot use Java mods (.jar) — only add-ons and resource
              packs placed into the real com.mojang folders.
            </p>
          </section>

          {/* Bedrock native plugin status panel */}
          <section className="obs-panel plugin-panel">
            <div className="obs-head">
              <Icon.Cube size={14} />
              <span>Bedrock native plugin</span>
              <span className="muted obs-sub">launcher process only</span>
            </div>
            <div className="obs-row">
              <span className="obs-label">Approved plugin</span>
              <span className={`pill ${pluginPanel.status?.approved ? 'ok' : ''}`}>
                {pluginPanel.status?.approved ? 'Loaded' : 'None'}
              </span>
            </div>
            <div className="obs-row">
              <span className="obs-label">Name</span>
              <span className="mono">{pluginPanel.status?.name || '—'}</span>
            </div>
            <div className="obs-row">
              <span className="obs-label">Version</span>
              <span className="mono">{pluginPanel.status?.version || '—'}</span>
            </div>
            <div className="obs-row">
              <span className="obs-label">HUD contribution</span>
              <span>{pluginPanel.status?.capabilities?.hud ? 'yes' : 'no'}</span>
            </div>
            <div className="obs-row">
              <span className="obs-label">Telemetry contribution</span>
              <span>{pluginPanel.status?.capabilities?.telemetry ? 'yes' : 'no'}</span>
            </div>
            {pluginPanel.status?.lastError && (
              <div className="inline-error">
                <Icon.Close size={14} />
                <span>{pluginPanel.status.lastError}</span>
              </div>
            )}
            <div className="obs-actions">
              <button
                className="ghost small"
                disabled={busy || approvingPlugin}
                onClick={async () => {
                  setApprovingPlugin(true);
                  try {
                    await pluginPanel.dataDir();
                  } finally {
                    setApprovingPlugin(false);
                  }
                }}
              >
                <Icon.Folder size={12} /> Plugin data folder
              </button>
              <button
                className="ghost small"
                disabled={busy || !pluginPanel.status?.approved}
                onClick={() => pluginPanel.clear()}
              >
                <Icon.Close size={12} /> Clear plugin
              </button>
            </div>
            <p className="obs-hint">
              Native plugins load only into the launcher. They do not inject into Minecraft, patch the game executable
              or touch protected game binaries.
            </p>
          </section>

          {/* Recording history: finalized video files only */}
          <section className="obs-panel history-panel">
            <div className="obs-head">
              <Icon.Play size={14} />
              <span>Recording history — {history.length}</span>
              <button className="ghost small" onClick={loadHistory}>
                <Icon.Refresh size={12} /> Refresh
              </button>
            </div>

            {historyError && (
              <div className="inline-error">
                <Icon.Close size={14} />
                <span>{historyError}</span>
              </div>
            )}

            {history.length === 0 ? (
              <div className="obs-empty">
                <Icon.Play size={20} />
                <strong>No recordings yet</strong>
                <p>A recording appears here after its file is finalized and verified on disk.</p>
              </div>
            ) : (
              <div className="obs-history">
                {history.map((entry) => (
                  <article key={entry.id} className="obs-session vs-video">
                    {entry.thumbnail ? (
                      <img className="vs-video-thumb" src={entry.thumbnail} alt={`${entry.name} frame`} />
                    ) : (
                      <span className="vs-video-thumb empty">
                        <Icon.Play size={16} />
                      </span>
                    )}
                    <div className="vs-video-body">
                      <div className="obs-session-head">
                        <span className="obs-session-label" title={entry.name}>
                          {entry.name}
                        </span>
                        <span className="pill">{relativeTime(entry.created)}</span>
                      </div>
                      <div className="vs-video-meta">
                        <span>{new Date(entry.created).toLocaleString()}</span>
                        <span>{entry.durationMs ? clock(entry.durationMs) : 'duration unknown'}</span>
                        <span>{resolutionLabel(entry.width, entry.height)}</span>
                        <span>{formatBytes(entry.size)}</span>
                        <span>{entry.audio ? 'audio' : 'no audio'}</span>
                      </div>
                      <div className="vs-video-path mono" title={entry.file}>
                        {entry.file}
                      </div>
                      {renaming?.file === entry.file ? (
                        <div className="vs-video-rename">
                          <input
                            className="vs-input"
                            autoFocus
                            value={renaming.value}
                            onChange={(e) => setRenaming({ file: entry.file, value: e.target.value })}
                            onKeyDown={async (e) => {
                              if (e.key === 'Escape') setRenaming(null);
                              if (e.key === 'Enter') {
                                const result = await call<{ ok: boolean; error?: string }>(
                                  'recording:rename',
                                  entry.file,
                                  renaming.value
                                );
                                if (!result?.ok) setError(result?.error || 'Rename failed.');
                                setRenaming(null);
                                await loadHistory();
                              }
                            }}
                          />
                          <button className="ghost small" onClick={() => setRenaming(null)}>
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="obs-session-foot">
                          <div className="vs-video-actions">
                            <button className="ghost small" onClick={() => openRecording(entry.file)}>
                              <Icon.Play size={12} /> Play
                            </button>
                            <button className="ghost small" onClick={() => call('recording:reveal', entry.file).catch(() => {})}>
                              <Icon.Folder size={12} /> Folder
                            </button>
                            <button
                              className="ghost small"
                              onClick={() => setRenaming({ file: entry.file, value: entry.name })}
                            >
                              Rename
                            </button>
                            <button className="ghost small danger" onClick={() => setPendingDelete(entry.file)}>
                              Delete
                            </button>
                          </div>
                        </div>
                      )}
                      {pendingDelete === entry.file && (
                        <div className="vs-confirm">
                          <span>Move this recording to the Recycle Bin?</span>
                          <button
                            className="ghost small danger"
                            onClick={async () => {
                              const result = await call<{ ok: boolean; error?: string }>('recording:delete', entry.file);
                              if (!result?.ok) setError(result?.error || 'Delete failed.');
                              setPendingDelete(null);
                              await loadHistory();
                            }}
                          >
                            Delete
                          </button>
                          <button className="ghost small" onClick={() => setPendingDelete(null)}>
                            Keep
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        {screenshotPath && (
          <p className="hint mono">Last screenshot: {screenshotPath}</p>
        )}

        {!info?.available && (
          <p className="hint">
            Build the native overlay with <code>native\infinity-overlay\build.bat</code>, then reopen this tab. Until
            then a Bedrock launch falls back to the Electron HUD.
          </p>
        )}
      </div>

      {showSources && (
        <div className="vs-modal-backdrop" onClick={() => setShowSources(false)}>
          <div className="vs-modal" onClick={(e) => e.stopPropagation()}>
            <div className="vs-modal-head">
              <Icon.Layers size={14} />
              <span>Capture source</span>
              <button className="vs-mini" onClick={() => setShowSources(false)}>
                <Icon.Close size={12} />
              </button>
            </div>
            <div className="vs-modal-body">
              <p className="vs-note">
                Pick the display or window to record. Windows asks for screen-recording permission the first time.
              </p>
              <div className="vs-source-grid">
                {sources.map((source) => (
                  <button
                    key={source.id}
                    className={`vs-source-card ${source.id === sourceId ? 'picked' : ''}`}
                    onClick={() => {
                      setSourceId(source.id);
                      setShowSources(false);
                    }}
                  >
                    {source.thumbnail ? (
                      <img src={source.thumbnail} alt={source.name} />
                    ) : (
                      <span className="vs-source-card-empty">
                        <Icon.Layers size={18} />
                      </span>
                    )}
                    <span className="vs-source-card-name">
                      <strong>{source.name}</strong>
                      <small>{source.kind === 'screen' ? 'Display' : 'Window'}</small>
                    </span>
                  </button>
                ))}
                {!sources.length && (
                  <p className="obs-note">{loadingSources ? 'Looking for displays and windows…' : 'No sources found.'}</p>
                )}
              </div>
              <div className="vs-modal-actions">
                <button className="ghost small" onClick={loadSources} disabled={loadingSources}>
                  <Icon.Refresh size={12} /> {loadingSources ? 'Scanning…' : 'Rescan'}
                </button>
                <button className="ghost small" onClick={() => setShowSources(false)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showRecSettings && (
        <div className="vs-modal-backdrop" onClick={() => setShowRecSettings(false)}>
          <div className="vs-modal" onClick={(e) => e.stopPropagation()}>
            <div className="vs-modal-head">
              <Icon.Gear size={14} />
              <span>Recording settings</span>
              <button className="vs-mini" onClick={() => setShowRecSettings(false)}>
                <Icon.Close size={12} />
              </button>
            </div>
            <div className="vs-modal-body vs-settings-body">
              <label className="vs-setting">
                <span>Resolution</span>
                <select
                  className="vs-input"
                  value={prefs.resolution}
                  disabled={prefs.lowEnd}
                  onChange={(e) => savePrefs({ resolution: e.target.value as RecordingSettingsLike['resolution'] })}
                >
                  <option value="source">Match source</option>
                  <option value="1080p">1080p</option>
                  <option value="720p">720p</option>
                  <option value="480p">480p</option>
                </select>
              </label>
              <label className="vs-setting">
                <span>Frame rate</span>
                <select
                  className="vs-input"
                  value={prefs.fps}
                  onChange={(e) => savePrefs({ fps: Number(e.target.value) })}
                >
                  {[15, 24, 30, 60].map((value) => (
                    <option key={value} value={value}>
                      {value} fps
                    </option>
                  ))}
                </select>
              </label>
              <label className="vs-setting">
                <span>Bitrate preset</span>
                <select
                  className="vs-input"
                  value={prefs.quality}
                  disabled={prefs.lowEnd}
                  onChange={(e) => savePrefs({ quality: e.target.value as RecordingSettingsLike['quality'] })}
                >
                  <option value="low">Low — 2.5 Mbps</option>
                  <option value="balanced">Balanced — 5 Mbps</option>
                  <option value="high">High — 10 Mbps</option>
                </select>
              </label>
              <label className="vs-setting vs-setting-check">
                <span>
                  <strong>Low-End Recording Mode</strong>
                  <small>720p at 30 fps and 1.6 Mbps — for older machines.</small>
                </span>
                <input
                  type="checkbox"
                  checked={prefs.lowEnd}
                  onChange={(e) => savePrefs({ lowEnd: e.target.checked })}
                />
              </label>
              <label className="vs-setting vs-setting-check">
                <span>
                  <strong>Desktop audio</strong>
                  <small>Windows loopback: the sound the PC is playing.</small>
                </span>
                <input
                  type="checkbox"
                  checked={prefs.desktopAudio}
                  onChange={(e) => savePrefs({ desktopAudio: e.target.checked })}
                />
              </label>
              <label className="vs-setting vs-setting-check">
                <span>
                  <strong>Microphone</strong>
                  <small>Mixed into the recording with its own volume.</small>
                </span>
                <input type="checkbox" checked={prefs.mic} onChange={(e) => savePrefs({ mic: e.target.checked })} />
              </label>
              <label className="vs-setting">
                <span>Microphone device</span>
                <select
                  className="vs-input"
                  value={prefs.micDeviceId}
                  disabled={!prefs.mic}
                  onChange={(e) => savePrefs({ micDeviceId: e.target.value })}
                >
                  <option value="">Default microphone</option>
                  {audioDevices.map((device, index) => (
                    <option key={device.deviceId || index} value={device.deviceId}>
                      {device.label || `Microphone ${index + 1}`}
                    </option>
                  ))}
                </select>
              </label>
              <div className="vs-setting">
                <span>Output folder</span>
                <div className="vs-folder-row">
                  <span className="mono" title={videoDir}>
                    {videoDir || '—'}
                  </span>
                  <button className="ghost small" onClick={chooseFolder}>
                    Change…
                  </button>
                </div>
              </div>
              <p className="vs-note">
                Format: {mime || 'no supported codec'}. {freeBytes !== null ? `${formatBytes(freeBytes)} free.` : ''} A
                recording is only added to history once the file is closed and verified.
              </p>
              <div className="vs-modal-actions">
                <button className="ghost small" onClick={() => setShowRecSettings(false)}>
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <MusicPlayer />

      {playback && <RecordingPlayer playback={playback} onClose={() => setPlayback(null)} />}
    </div>
  );
}
