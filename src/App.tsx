import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { call, formatNumber, onEvent, relativeTime } from './lib/api';
import { AppContext, type AppContextValue, type LogLine, type Page } from './lib/app-context';
import { applyTheme } from './lib/theme';
import { applyPluginStyles, type LauncherPlugin } from './lib/launcherPlugins';
import type { AppState, Progress, ProjectType, Toast } from './lib/types';
import { Icon } from './components/Icons';
import { CommandPalette } from './components/CommandPalette';
import { MusicPlayerProvider } from './lib/music-player';
import { MiniPlayer } from './components/MiniPlayer';
// The shell is on screen from the first frame, so it loads with the main bundle instead of
// waiting for a second chunk request before the window can paint the launcher.
import { InfinityLauncherV2View } from './views/InfinityLauncherV2';

// Views are split into their own chunks: the first paint only needs the shell and the splash,
// which matters on a 4 GB / HDD machine where parsing one 285 kB bundle costs over a second.
const MusicView = lazy(() => import('./views/MusicView').then((m) => ({ default: m.MusicView })));
const BedrockClientView = lazy(() => import('./views/BedrockClientView').then((m) => ({ default: m.BedrockClientView })));
const ArcadeView = lazy(() => import('./views/Arcade').then((m) => ({ default: m.ArcadeView })));
const ClientHubView = lazy(() => import('./views/ClientHubView').then((m) => ({ default: m.ClientHubView })));
const InstancesView = lazy(() => import('./views/Instances').then((m) => ({ default: m.InstancesView })));
const HealthView = lazy(() => import('./views/Health').then((m) => ({ default: m.HealthView })));
const SafeLaunchView = lazy(() => import('./views/SafeLaunch').then((m) => ({ default: m.SafeLaunchView })));
const LauncherPluginsView = lazy(() => import('./views/LauncherPluginsView').then((m) => ({ default: m.LauncherPluginsView })));
const SandboxView = lazy(() => import('./views/Sandbox').then((m) => ({ default: m.SandboxView })));
const CompareView = lazy(() => import('./views/Compare').then((m) => ({ default: m.CompareView })));
const ModHistoryView = lazy(() => import('./views/ModHistory').then((m) => ({ default: m.ModHistoryView })));
const PackConflictsView = lazy(() => import('./views/PackConflicts').then((m) => ({ default: m.PackConflictsView })));
const WorldPreviewerView = lazy(() => import('./views/WorldPreviewer').then((m) => ({ default: m.WorldPreviewerView })));
const WorldStatsView = lazy(() => import('./views/WorldStats').then((m) => ({ default: m.WorldStatsView })));
const SeedExplorerView = lazy(() => import('./views/SeedExplorer').then((m) => ({ default: m.SeedExplorerView })));
const BedrockInspectorView = lazy(() => import('./views/BedrockInspector').then((m) => ({ default: m.BedrockInspectorView })));
const FileOpenerView = lazy(() => import('./views/FileOpener').then((m) => ({ default: m.FileOpenerView })));
const ShareCodesView = lazy(() => import('./views/ShareCodes').then((m) => ({ default: m.ShareCodesView })));
const BrowseView = lazy(() => import('./views/Browse').then((m) => ({ default: m.BrowseView })));
const SkinsView = lazy(() => import('./views/Skins').then((m) => ({ default: m.SkinsView })));
const CapesView = lazy(() => import('./views/Capes').then((m) => ({ default: m.CapesView })));
const ElytrasView = lazy(() => import('./views/Elytras').then((m) => ({ default: m.ElytrasView })));
const AccountsView = lazy(() => import('./views/Accounts').then((m) => ({ default: m.AccountsView })));
const SettingsView = lazy(() => import('./views/Settings').then((m) => ({ default: m.SettingsView })));
const EditionsView = lazy(() => import('./views/Editions').then((m) => ({ default: m.EditionsView })));
const ServersView = lazy(() => import('./views/Servers').then((m) => ({ default: m.ServersView })));
const ClientsView = lazy(() => import('./views/Clients').then((m) => ({ default: m.ClientsView })));
const OptimizerView = lazy(() => import('./views/Optimizer').then((m) => ({ default: m.OptimizerView })));
const StudioView = lazy(() => import('./views/Studio').then((m) => ({ default: m.StudioView })));
const AIStudioView = lazy(() => import('./views/AIStudio').then((m) => ({ default: m.AIStudioView })));
const BedrockDashboardView = lazy(() => import('./views/BedrockDashboard').then((m) => ({ default: m.BedrockDashboardView })));
const BedrockAddOnsView = lazy(() => import('./views/BedrockAddOns').then((m) => ({ default: m.BedrockAddOnsView })));
const BedrockWorkspaceView = lazy(() => import('./views/BedrockWorkspace').then((m) => ({ default: m.BedrockWorkspaceView })));
const ServerCompatView = lazy(() => import('./views/ServerCompatView').then((m) => ({ default: m.ServerCompatView })));
const RecordingMonitorView = lazy(() => import('./views/RecordingMonitorView').then((m) => ({ default: m.RecordingMonitorView })));
const SkinCapeView = lazy(() => import('./views/SkinCapeView').then((m) => ({ default: m.SkinCapeView })));
const ReplayView = lazy(() => import('./views/ReplayView').then((m) => ({ default: m.ReplayView })));
const PacksView = lazy(() => import('./views/PacksView').then((m) => ({ default: m.PacksView })));
const BackupsView = lazy(() => import('./views/BackupsView').then((m) => ({ default: m.BackupsView })));
const DiagnosticsView = lazy(() => import('./views/DiagnosticsView').then((m) => ({ default: m.DiagnosticsView })));
const ThemesView = lazy(() => import('./views/ThemesView').then((m) => ({ default: m.ThemesView })));
const CrosshairView = lazy(() => import('./views/CrosshairView').then((m) => ({ default: m.CrosshairView })));
const ControlsView = lazy(() => import('./views/ControlsView').then((m) => ({ default: m.ControlsView })));
const EmotesView = lazy(() => import('./views/EmotesView').then((m) => ({ default: m.EmotesView })));
const AnimationsView = lazy(() => import('./views/AnimationsView').then((m) => ({ default: m.AnimationsView })));
const VisualPresetsView = lazy(() => import('./views/VisualPresetsView').then((m) => ({ default: m.VisualPresetsView })));
const ModUpdatesView = lazy(() => import('./views/ModUpdatesView').then((m) => ({ default: m.ModUpdatesView })));
const FsrView = lazy(() => import('./views/FsrView').then((m) => ({ default: m.FsrView })));
const ProfilesView = lazy(() => import('./views/ProfilesView').then((m) => ({ default: m.ProfilesView })));
const SetupBackupView = lazy(() => import('./views/SetupBackupView').then((m) => ({ default: m.SetupBackupView })));
const CosmeticsView = lazy(() => import('./views/CosmeticsView').then((m) => ({ default: m.CosmeticsView })));
const SocialView = lazy(() => import('./views/SocialView').then((m) => ({ default: m.SocialView })));
const CommunityView = lazy(() => import('./views/CommunityView').then((m) => ({ default: m.CommunityView })));
const ServerBrowserView = lazy(() => import('./views/ServerBrowserView').then((m) => ({ default: m.ServerBrowserView })));
const InstanceToolsView = lazy(() => import('./views/InstanceToolsView').then((m) => ({ default: m.InstanceToolsView })));
const PerformanceView = lazy(() => import('./views/PerformanceView').then((m) => ({ default: m.PerformanceView })));
const NewsView = lazy(() => import('./views/NewsView').then((m) => ({ default: m.NewsView })));

/** Sidebar entries that are really the Browse view pre-set to one content type. */
const BROWSE_PAGES: Partial<Record<Page, ProjectType>> = {
  mods: 'mod',
  resourcepacks: 'resourcepack',
  shaders: 'shader',
  modpacks: 'modpack',
  plugins: 'plugin',
  datapacks: 'datapack'
};

const KIND_LABEL: Record<string, string> = {
  mod: 'Mod',
  resourcepack: 'Resource pack',
  shader: 'Shader',
  modpack: 'Modpack',
  perf: 'Performance mod',
  import: 'Imported file'
};

function cleanError(message: string): string {
  return message
    .replace(/^Error invoking remote method '[^']+':\s*/, '')
    .replace(/^Error:\s*/, '')
    .trim();
}

function fileSize(bytes?: number): string {
  if (!bytes) return '';
  if (bytes > 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [page, setPage] = useState<Page>('home');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  // Launcher plugins are data only; their safe theme values are applied once at start.
  useEffect(() => {
    call<LauncherPlugin[]>('launcherplugins:list').then(applyPluginStyles).catch(() => {});
  }, []);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchNonce, setSearchNonce] = useState(0);
  const [online, setOnline] = useState<boolean | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const refresh = useCallback(async () => {
    const next = await call<AppState>('state:get');
    // Replace: state:get is the single source of truth in both the app and the preview, so a merge
    // here would let a stale listing overwrite an entry the main process already removed.
    setState(next);
  }, []);

  useEffect(() => {
    refresh().catch((err) => console.error(err));
  }, [refresh]);

  // The inline splash in index.html is visible from the first frame. Drop it as soon as the
  // launcher state is in — and immediately in the browser preview, where the app is all there is.
  useEffect(() => {
    if (!state) return;
    const splash = document.getElementById('boot-native');
    if (!splash) return;
    const dismiss = () => {
      splash.classList.add('leaving');
      window.setTimeout(() => {
        splash.remove();
        (window as any).infinity?.invoke('app:ui-ready').catch(() => {});
      }, 100);
    };
    // The browser preview has no main process; the renderer is the only view there, so do not
    // leave the full-screen boot splash covering it.
    if (!(window as any).infinity) {
      dismiss();
      return;
    }
    const timer = window.setTimeout(dismiss, 0);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Apply the saved appearance as soon as state arrives.
  useEffect(() => {
    if (state) applyTheme(state.settings);
  }, [
    state?.settings.accent,
    state?.settings.background,
    state?.settings.performanceMode,
    state?.settings.guiScale,
    state?.settings.iconScale,
    state?.settings.themeMode,
    state?.settings.uiTransparency,
    state?.settings.cornerRadius,
    state?.settings.uiSpacing,
    state?.settings.fontFamily,
    state?.settings.fontScale,
    state?.settings.buttonShape,
    state?.settings.animationIntensity,
    state?.settings.cursorStyle,
    state?.settings.compactMode,
    state?.settings.notificationStyle
  ]);

  // Remember the last page when the setting is on; the key is written either way so turning the
  // setting on later still has a page to restore.
  const restoredTab = useRef(false);
  useEffect(() => {
    if (!state || restoredTab.current) return;
    restoredTab.current = true;
    if (!state.settings.rememberTab) return;
    const saved = localStorage.getItem('infinity.lastPage');
    if (saved && saved !== 'home' && saved !== 'infinityv2') setPage(saved as Page);
  }, [state]);

  useEffect(() => {
    // Do not write the first render's 'home' before the restore has run, or the saved page is lost.
    if (!restoredTab.current) return;
    try {
      localStorage.setItem('infinity.lastPage', page);
    } catch {
      // Storage can be unavailable; remembering the page is a convenience, not a requirement.
    }
  }, [page]);

  // Interface sounds: one short, quiet click for buttons and rail items, only when opted in.
  const soundCtx = useRef<AudioContext | null>(null);
  useEffect(() => {
    if (!state?.settings.uiSounds) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest('button, .rail-item, .nav-item')) return;
      try {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext;
        if (!Ctx) return;
        if (!soundCtx.current) soundCtx.current = new Ctx();
        const ctx = soundCtx.current;
        if (ctx.state === 'suspended') void ctx.resume();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = 620;
        gain.gain.setValueAtTime(0.0001, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.05, ctx.currentTime + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.07);
        osc.connect(gain).connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.08);
      } catch {
        // Audio is optional: a refused AudioContext must never break a click.
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [state?.settings.uiSounds]);

  // Offline is a normal state for this launcher, not an error: show it once and keep the local
  // features (instances, worlds, Record Studio, launching) untouched.
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const status = await call<{ online: boolean; forced: boolean }>('net:status');
        if (!cancelled) setOnline(status?.online !== false);
      } catch {
        if (!cancelled) setOnline(false);
      }
    };
    check();
    const timer = window.setInterval(check, 20000);
    const offline = () => setOnline(false);
    const onlineAgain = () => check();
    window.addEventListener('offline', offline);
    window.addEventListener('online', onlineAgain);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', onlineAgain);
    };
  }, []);

  const notify = useCallback((kind: Toast['kind'], message: string) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), kind === 'error' ? 9000 : 4500);
  }, []);

  useEffect(() => {
    return onEvent(({ type, payload }) => {
      if (type === 'progress') setProgress(payload as Progress);
      else if (type === 'log') {
        setLogs((prev) => [...prev.slice(-400), payload as LogLine]);
      } else if (type === 'game:state') {
        refresh().catch(() => {});
        if (payload?.running === null && payload?.exitCode != null) {
          setLogs((prev) => [...prev.slice(-400), { scope: 'game', line: `Game exited with code ${payload.exitCode}` }]);
        }
      } else if (type === 'state:changed') {
        refresh().catch(() => {});
      }
    });
  }, [refresh]);

  useEffect(() => {
    if (!downloadsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDownloadsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [downloadsOpen]);

  // Ctrl+K opens the command palette from anywhere, as the old rail shortcut did.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const run = useCallback(
    async <T,>(label: string, fn: () => Promise<T>): Promise<T | undefined> => {
      setBusy(label);
      try {
        const result = await fn();
        await refresh().catch(() => {});
        return result;
      } catch (err) {
        notify('error', cleanError((err as Error).message));
        return undefined;
      } finally {
        setBusy(null);
        setProgress(null);
      }
    },
    [notify, refresh]
  );

  const value = useMemo<AppContextValue | null>(
    () => (state ? { state, page, setPage, refresh, notify, run, busy } : null),
    [state, page, refresh, notify, run, busy]
  );

  const handleSearch = useCallback((query: string) => {
    setSearchQuery(query);
    setSearchNonce((n) => n + 1);
    setPage('browse');
  }, []);

  const revealDownload = useCallback(
    async (id: string) => {
      const ok = await call<boolean>('downloads:reveal', id).catch(() => false);
      if (!ok) notify('error', 'That file is no longer on disk');
    },
    [notify]
  );

  const clearDownloads = useCallback(async () => {
    await run('Clearing download history', () => call('downloads:clear'));
  }, [run]);

  if (!value) return null;

  const downloads = state!.downloads || [];

  const content = (
    <Suspense fallback={<div className="page"><p className="muted">Loading…</p></div>}>
      {page === 'news' && <NewsView />}
      {page === 'instances' && <InstancesView />}
      {page === 'clienthub' && <ClientHubView />}
      {page === 'clients' && <ClientsView />}
      {page === 'bedrock' && <BedrockDashboardView />}
      {page === 'bedrockaddons' && <BedrockAddOnsView />}
      {page === 'bedrockworkspace' && <BedrockWorkspaceView />}
      {page === 'music' && <MusicView />}
      {page === 'bedrockclient' && <BedrockClientView />}
      {page === 'servercompat' && <ServerCompatView />}
      {page === 'recordingmonitor' && <RecordingMonitorView />}
      {page === 'skincape' && <SkinCapeView />}
      {page === 'arcade' && <ArcadeView />}
      {page === 'optimizer' && <OptimizerView />}
      {page === 'studio' && <StudioView />}
      {page === 'replay' && <ReplayView />}
      {page === 'health' && <HealthView />}
      {page === 'safelaunch' && <SafeLaunchView />}
      {page === 'launcherplugins' && <LauncherPluginsView />}
      {page === 'sandbox' && <SandboxView />}
      {page === 'compare' && <CompareView />}
      {page === 'modhistory' && <ModHistoryView />}
      {page === 'packconflicts' && <PackConflictsView />}
      {page === 'worldpreviewer' && <WorldPreviewerView />}
      {page === 'worldstats' && <WorldStatsView />}
      {page === 'seedexplorer' && <SeedExplorerView />}
      {page === 'bedrockinspector' && <BedrockInspectorView />}
      {page === 'fileopener' && <FileOpenerView />}
      {page === 'sharecodes' && <ShareCodesView />}
      {page === 'ai' && <AIStudioView />}
      {page === 'browse' && <BrowseView key={`browse-${searchNonce}`} initialQuery={searchQuery} />}
      {page === 'servers' && <ServersView />}
      {page === 'skins' && <SkinsView />}
      {page === 'capes' && <CapesView />}
      {page === 'elytras' && <ElytrasView />}
      {page === 'accounts' && <AccountsView />}
      {page === 'editions' && <EditionsView />}
      {page === 'settings' && <SettingsView />}
      {page === 'packs' && <PacksView />}
      {page === 'backups' && <BackupsView />}
      {page === 'diagnostics' && <DiagnosticsView />}
      {page === 'themes' && <ThemesView />}
      {page === 'crosshair' && <CrosshairView />}
      {page === 'controls' && <ControlsView />}
      {page === 'emotes' && <EmotesView />}
      {page === 'animations' && <AnimationsView />}
      {page === 'visualpresets' && <VisualPresetsView />}
      {page === 'modupdates' && <ModUpdatesView />}
      {page === 'fsr' && <FsrView />}
      {page === 'profiles' && <ProfilesView />}
      {page === 'setupbackup' && <SetupBackupView />}
      {page === 'cosmetics' && <CosmeticsView />}
      {page === 'social' && <SocialView />}
      {page === 'community' && <CommunityView />}
      {page === 'serverbrowser' && <ServerBrowserView />}
      {page === 'instancetools' && <InstanceToolsView />}
      {page === 'performance' && <PerformanceView />}
      {BROWSE_PAGES[page] && <BrowseView key={page} initialType={BROWSE_PAGES[page]} />}
    </Suspense>
  );

  return (
    <AppContext.Provider value={value}>
      <MusicPlayerProvider>
        <div className="app v2-shell">
          <InfinityLauncherV2View
            progress={progress}
            onSearch={handleSearch}
            onOpenDownloads={() => setDownloadsOpen((v) => !v)}
            onOpenConsole={() => setConsoleOpen((v) => !v)}
            online={online}
          >
            {content}
          </InfinityLauncherV2View>

          {downloadsOpen && (
            <section className="downloads-panel">
              <div className="dl-head">
                <Icon.Download size={15} />
                <strong>Downloads</strong>
                <span className="muted">{downloads.length} saved</span>
                <div className="spacer" />
                {downloads.length > 0 && (
                  <button className="ghost small" onClick={clearDownloads}>
                    Clear
                  </button>
                )}
                <button className="icon-btn" onClick={() => setDownloadsOpen(false)} aria-label="Close">
                  <Icon.Close size={14} />
                </button>
              </div>
              <p className="dl-note">
                Everything you installed, kept in <code>state.json</code> — still here after a restart.
              </p>
              {downloads.length === 0 ? (
                <div className="dl-empty">
                  <Icon.Download size={22} />
                  <strong>No downloads yet</strong>
                  <span>Install a mod or launch a Fabric instance — its files show up here.</span>
                </div>
              ) : (
                <div className="dl-list">
                  {downloads.map((entry) => (
                    <div key={entry.id} className="dl-row">
                      <span className="dl-icon">
                        <Icon.Cube size={14} />
                      </span>
                      <div className="dl-main">
                        <strong title={entry.fileName}>{entry.title}</strong>
                        <span>{entry.fileName}</span>
                        <span className="dl-meta">
                          {KIND_LABEL[entry.kind] || entry.kind}
                          {entry.instanceName ? ` · ${entry.instanceName}` : ''}
                          {entry.size ? ` · ${fileSize(entry.size)}` : ''}
                          {` · ${relativeTime(entry.at)}`}
                        </span>
                      </div>
                      <button className="icon-btn" title="Show in folder" onClick={() => revealDownload(entry.id)}>
                        <Icon.Folder size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {consoleOpen && (
            <section className="console">
              <div className="console-head">
                <Icon.Terminal size={14} />
                <strong>Console</strong>
                <span className="muted">{logs.length} lines</span>
                <div className="spacer" />
                <button className="ghost small" onClick={() => setLogs([])}>
                  Clear
                </button>
                <button className="icon-btn" onClick={() => setConsoleOpen(false)}>
                  <Icon.Close size={14} />
                </button>
              </div>
              <div className="console-body">
                {logs.length === 0 && <span className="muted">Nothing here yet — launch an instance to see its log.</span>}
                {logs.map((l, i) => (
                  <div key={i} className={`console-line ${l.stream === 'stderr' ? 'err' : ''}`}>
                    <span className="scope">{l.scope}</span>
                    {l.line}
                  </div>
                ))}
              </div>
            </section>
          )}

          {busy && (!progress || progress.total === 0) && (
            <div className="statusbar">
              <div className="spinner" />
              <span>{busy}</span>
            </div>
          )}

          <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
          <div className="toasts">
            {toasts.map((t) => (
              <div key={t.id} className={`toast ${t.kind}`}>
                {t.kind === 'error' ? <Icon.Close size={14} /> : <Icon.Check size={14} />}
                <span>{t.message}</span>
              </div>
            ))}
          </div>
        </div>
        <MiniPlayer />
      </MusicPlayerProvider>
    </AppContext.Provider>
  );
}
