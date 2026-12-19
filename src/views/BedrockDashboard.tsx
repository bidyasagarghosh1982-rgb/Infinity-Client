import { useEffect, useState, useCallback } from 'react';
import { useApp } from '../lib/app-context';
import { call, isDesktop, platform } from '../lib/api';
import { Icon } from '../components/Icons';
import { BedrockStatus } from '../components/BedrockStatus';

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

interface BedrockClientStatusInfo {
  client: { id: string; name: string; tagline: string; blurb: string; features: string[] };
  status: string;
  statusLabel: string;
  installed: boolean;
  version: string | null;
  installType: string;
  versionSource: string;
  dataPath: string | null;
  worldsPath: string | null;
  worldCount: number;
  note: string;
  trialNote: string;
  launch: { aumid: string | null; executablePath: string | null; protocol: boolean };
  telemetry: OverlayInfo;
  warnings: string[];
  notes: string[];
}

function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = total % 60;
  const minutes = Math.floor(total / 60);
  const hours = Math.floor(minutes / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(minutes % 60)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

function size(bytes?: number): string {
  if (!bytes) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** A real card where we have a backend today. */
function RealCard({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="bedrock-card bedrock-card-real">
      <div className="bedrock-card-head">
        <span className="bedrock-card-icon">{icon}</span>
        <div>
          <h3>{title}</h3>
          <span className="pill ok">Live</span>
        </div>
      </div>
      <div className="bedrock-card-body">{children}</div>
    </div>
  );
}

/** What the running build reports about the offhand. Never assumed — the main process answers. */
interface HandStatus {
  running: boolean;
  supported: boolean;
  slotSupported: boolean;
  keybind: string | null;
  reason: string;
  detail: string;
}

/** Every live Bedrock module, in the order the workspace lists them. */
const WORKSPACE_MODULES: Array<{ id: string; label: string }> = [
  { id: 'worlds', label: 'Worlds' },
  { id: 'backups', label: 'Backups' },
  { id: 'packs', label: 'Add-ons & Packs' },
  { id: 'appearance', label: 'Appearance & HUD' },
  { id: 'textures', label: 'Textures' },
  { id: 'animations', label: 'Animations' },
  { id: 'performance', label: 'Performance' },
  { id: 'profiles', label: 'Profiles' },
  { id: 'diagnostics', label: 'Diagnostics' },
  { id: 'settings', label: 'Settings' }
];

export function BedrockDashboardView() {
  const { run, notify, setPage } = useApp();
  const [info, setInfo] = useState<BedrockClientStatusInfo | null>(null);
  const [session, setSession] = useState<OverlaySnapshot | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [hand, setHand] = useState<HandStatus | null>(null);

  const refresh = useCallback(async () => {
    try {
      const i = await call<BedrockClientStatusInfo>('bedrockclient:info', { force: false });
      setInfo(i);
    } catch {
      setInfo(null);
    }
    try {
      const s = await call<OverlaySnapshot>('bedrock:overlay-state');
      setSession(s);
    } catch {
      setSession(null);
    }
    try {
      setHand(await call<HandStatus>('bedrock:offhand-status'));
    } catch {
      setHand(null);
    }
  }, []);

  useEffect(() => {
    refresh();
    const id = window.setInterval(refresh, 1000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const act = async (label: string, fn: () => Promise<unknown>) => {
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

  const running = !!session?.open;

  const openModule = (id: string) => {
    sessionStorage.setItem('infinity.bedrock.tab', id);
    setPage('bedrockworkspace');
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Infinity Bedrock Client</h1>
          <p className="muted">
            A Bedrock client profile inside Infinity Launcher. It detects your installed copy and opens a dashboard;
            it does not modify the game. Bedrock is a separate engine from Java Edition — it does not load Java mods.
          </p>
        </div>
        <span className={`pill ${info?.installed ? 'ok' : 'warn'}`}>
          {info?.statusLabel || 'Checking…'}
        </span>
      </div>

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} />
          <span>{error}</span>
        </div>
      )}

      <div className="bedrock-grid">
        {/* Quick Launch */}
        <RealCard icon={<Icon.Play size={22} />} title="Quick Launch">
          <div className="bedrock-row">
            <span className="bedrock-label">Installed copy</span>
            <span>{info?.installType || '—'}</span>
          </div>
          <div className="bedrock-row">
            <span className="bedrock-label">Version</span>
            <span className="mono">{info?.version || 'not reported'}</span>
          </div>
          <div className="bedrock-row">
            <span className="bedrock-label">Status</span>
            <span className={`pill ${info?.installed ? 'ok' : 'warn'}`}>{info?.statusLabel || '—'}</span>
          </div>
          <div className="bedrock-actions">
            <button
              className="primary"
              disabled={busy || !info?.installed}
              onClick={() => act('Launching Bedrock', () => call('bedrockclient:launch'))}
            >
              <Icon.Play size={15} /> Launch Bedrock
            </button>
          </div>
          {info?.installed && (
            <p className="hint">
              Launches the detected copy — Store install, free trial, preview or standalone — the same way the Start menu does.
            </p>
          )}
          {info?.launch?.aumid && (
            <p className="small-text muted">AUMID: {info.launch.aumid}</p>
          )}
        </RealCard>

        {/* Left Hand / offhand */}
        <RealCard icon={<Icon.Cube size={22} />} title="Left Hand">
          <div className="hand-row">
            <div className="hand-slot">
              <span className="hand-name">Main hand</span>
              <span className="mono">—</span>
            </div>
            <div className="hand-slot">
              <span className="hand-name">Left / offhand</span>
              <span className="mono">—</span>
            </div>
          </div>
          <div className="bedrock-row">
            <span className="bedrock-label">Bedrock</span>
            <span className={`pill ${hand?.running ? 'ok' : ''}`}>{hand?.running ? 'Running' : 'Not running'}</span>
          </div>
          <div className="bedrock-row">
            <span className="bedrock-label">Offhand slot</span>
            <span className={`pill ${hand?.slotSupported ? 'ok' : 'warn'}`}>{hand?.slotSupported ? 'available' : 'not supported'}</span>
          </div>
          <div className="bedrock-row">
            <span className="bedrock-label">Swap keybind</span>
            <span className={`pill ${hand?.supported ? 'ok' : 'warn'}`}>
              {hand?.supported && hand.keybind
                ? hand.keybind
                : hand?.supported
                  ? 'none configured'
                  : 'none — no swap key in Bedrock'}
            </span>
          </div>
          <div className="bedrock-actions">
            <button
              className="ghost small"
              disabled={busy}
              onClick={() => setPage('settings')}
            >
              <Icon.Gear size={13} /> Configure in Settings
            </button>
          </div>
          <p className="hint">
            {hand?.detail || 'Checking what the running Bedrock build supports…'}
          </p>
        </RealCard>

        {/* Bedrock Installation */}
        <RealCard icon={<Icon.Cube size={22} />} title="Bedrock Installation">
          <BedrockStatus />
          <div className="bedrock-row">
            <span className="bedrock-label">Data path</span>
            <span className="mono folder-path" title={info?.dataPath || ''}>{info?.dataPath || '—'}</span>
          </div>
          <div className="bedrock-row">
            <span className="bedrock-label">Worlds folder</span>
            <span className="mono folder-path" title={info?.worldsPath || ''}>{info?.worldsPath || '—'}</span>
          </div>
          <div className="bedrock-row">
            <span className="bedrock-label">Worlds</span>
            <span>{info?.worldCount ?? 0}</span>
          </div>
          <div className="bedrock-actions">
            <button className="ghost small" disabled={busy} onClick={async () => {
              const r = await call<{ ok: boolean; path: string | null; error: string | null }>('bedrock:open-folder').catch(() => null);
              if (r?.ok) notify('info', `Opened ${r.path}`);
              else notify('error', r?.error || 'Could not open the worlds folder');
            }}>
              <Icon.Folder size={13} /> Open worlds folder
            </button>
          </div>
          {info && info.notes.length > 0 && (
            <p className="hint">{info.notes.join('\n')}</p>
          )}
          {info && info.warnings.length > 0 && (
            <div className="inline-error">
              <Icon.Close size={13} />
              <span>{info.warnings.join(' · ')}</span>
            </div>
          )}
        </RealCard>

        {/* Current session / Create Studio HUD */}
        <RealCard icon={<Icon.Bolt size={22} />} title="Session & HUD">
          <div className="bedrock-row">
            <span className="bedrock-label">HUD</span>
            <span className={`pill ${session?.open ? 'ok' : 'warn'}`}>{session?.open ? 'On' : 'Off'}</span>
          </div>
          <div className="bedrock-row">
            <span className="bedrock-label">Play time</span>
            <span className="mono">{clock(session?.playtimeMs || 0)}</span>
          </div>
          <div className="bedrock-row">
            <span className="bedrock-label">Recording</span>
            <span className={`pill ${session?.recording ? 'ok' : ''}`}>{session?.recording ? 'Recording' : 'Idle'}</span>
          </div>
          <div className="bedrock-actions">
            {running ? (
              <button className="ghost small" disabled={busy} onClick={() => act('Stop HUD', () => call('bedrock:overlay-stop'))}>
                <Icon.Close size={13} /> Stop HUD
              </button>
            ) : (
              <button className="primary small" disabled={busy || !info?.telemetry?.available} onClick={() => act('Start HUD', () => call('bedrock:overlay-start', 'Bedrock session'))}>
                <Icon.Play size={13} /> Start HUD
              </button>
            )}
          </div>
          <p className="hint">
            The native HUD is a click-through overlay over the game. Session time and recording time are stored on this PC — nothing is read out of the game.
          </p>
          {!info?.telemetry?.available && (
            <p className="small-text muted">Native HUD not built. Build <code>native\infinity-overlay\build.bat</code>.</p>
          )}
        </RealCard>

        {/* Add-ons & resource packs panel (real, wired in Studio today) */}
        <RealCard icon={<Icon.Cube size={22} />} title="Add-ons & Resource Packs">
          <div className="bedrock-row">
            <span className="bedrock-label">Bedrock installed</span>
            <span className={`pill ${info?.installed ? 'ok' : 'warn'}`}>{info?.installed ? 'Yes' : 'No'}</span>
          </div>
          <div className="bedrock-actions">
            <button className="ghost small" disabled={busy} onClick={() => setPage('studio')}>
              <Icon.Folder size={13} /> Open in Studio
            </button>
          </div>
          <p className="hint">
            Bedrock uses add-ons and resource packs placed into the real com.mojang folders — not Java mods. Open the Studio tab to import and place packs.
          </p>
        </RealCard>

        {/* World Manager — real today: worlds folder + count */}
        <RealCard icon={<Icon.Folder size={22} />} title="World Manager">
          <div className="bedrock-row">
            <span className="bedrock-label">Worlds</span>
            <span>{info?.worldCount ?? 0}</span>
          </div>
          <div className="bedrock-row">
            <span className="bedrock-label">Worlds folder</span>
            <span className="mono folder-path" title={info?.worldsPath || ''}>{info?.worldsPath || '—'}</span>
          </div>
          <div className="bedrock-actions">
            <button className="ghost small" disabled={busy} onClick={async () => {
              const r = await call<{ ok: boolean; path: string | null; error: string | null }>('bedrock:open-folder').catch(() => null);
              if (r?.ok) notify('info', `Opened ${r.path}`);
              else notify('error', r?.error || 'Could not open the worlds folder');
            }}>
              <Icon.Folder size={13} /> Open worlds folder
            </button>
          </div>
          <p className="hint">Back up, restore and clean up worlds in the Workspace card below.</p>
        </RealCard>

        {/* Workspace: every module opens a panel that works on the real com.mojang folders. */}
        <RealCard icon={<Icon.Folder size={22} />} title="Workspace">
          <div className="bedrock-actions" style={{ flexWrap: 'wrap' }}>
            {WORKSPACE_MODULES.map((entry) => (
              <button key={entry.id} className="ghost small" onClick={() => openModule(entry.id)}>
                {entry.label}
              </button>
            ))}
          </div>
          <p className="hint">
            Worlds, backups, packs, textures, animations, performance options, profiles and a
            diagnostic report — all read and written where Bedrock actually keeps them.
          </p>
        </RealCard>
      </div>

      <div className="bedrock-nav">
        <div className="bedrock-nav-head">
          <Icon.Cube size={14} />
          <span>Infinity Bedrock Client — navigation</span>
        </div>
        <div className="bedrock-nav-grid">
          <button className="bedrock-nav-item real" onClick={() => setPage('bedrock')}>
            Dashboard
          </button>
          {WORKSPACE_MODULES.map((entry) => (
            <button key={entry.id} className="bedrock-nav-item real" onClick={() => openModule(entry.id)}>
              {entry.label}
            </button>
          ))}
        </div>
        <p className="small-text muted">
          Every module above is live. Add-ons opens the import page; the rest open the matching
          panel of the Bedrock workspace.
        </p>
      </div>
    </div>
  );
}
