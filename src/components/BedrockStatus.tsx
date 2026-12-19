import { useCallback, useEffect, useState } from 'react';
import { call, callAll } from '../lib/api';
import { Icon } from './Icons';
import { BedrockVersions } from './BedrockVersions';

interface BedrockInstall {
  kind: string;
  label: string;
  version?: string;
  installPath?: string;
  executablePath?: string;
}

interface BedrockInfo {
  found: boolean;
  installs: BedrockInstall[];
  version?: string;
  note: string;
  dataPath: string | null;
  trialNote: string;
}

type VersionSource = 'package' | 'file' | 'unknown';

interface ProbeInstall {
  kind: string;
  label: string;
  packageFamilyName?: string;
  installPath?: string;
  executablePath?: string;
  dataPath?: string;
  version: string | null;
  versionSource: VersionSource;
  aumids?: string[];
}

interface ProbeDataRoot {
  path: string;
  source: string;
  sourceLabel: string;
  exists: boolean;
  hasWorlds: boolean;
  worldCount: number;
  lastModified: number | null;
  selected: boolean;
  reason: string;
}

interface BedrockProbe {
  platform: string;
  checkedAt: number;
  found: boolean;
  installs: ProbeInstall[];
  primary: ProbeInstall | null;
  version: string | null;
  versionSource: VersionSource;
  dataRoots: ProbeDataRoot[];
  searched: Array<{ path: string; source: string; sourceLabel: string; exists: boolean }>;
  selectedDataRoot: string | null;
  selectedReason: string;
  worldsPath: string | null;
  worldsPathExists: boolean;
  worldCount: number;
  warnings: string[];
  notes: string[];
  launch: { aumid: string | null; executablePath: string | null; protocol: boolean };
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

interface WorldsFolderResult {
  ok: boolean;
  path: string | null;
  worldsPath: string | null;
  worldCount: number;
  error: string | null;
}

const KIND_LABEL: Record<string, string> = {
  store: 'Microsoft Store',
  standalone: 'Minecraft for Windows',
  beta: 'Preview',
  education: 'Education'
};

const VERSION_SOURCE_LABEL: Record<string, string> = {
  package: 'Package manifest',
  file: 'Executable file version',
  unknown: 'Not reported'
};

function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = total % 60;
  const minutes = Math.floor(total / 60);
  const hours = Math.floor(minutes / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(minutes % 60)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

/**
 * Detects every Minecraft Bedrock copy on the PC (Store build, free trial,
 * preview, standalone) and opens whichever one is installed. It launches the
 * game exactly as the Start menu does — nothing is patched.
 */
export function BedrockStatus({ onLaunched }: { onLaunched?: () => void } = {}) {
  const [info, setInfo] = useState<BedrockInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState('');
  const [session, setSession] = useState<OverlaySnapshot | null>(null);
  const [probe, setProbe] = useState<BedrockProbe | null>(null);
  const [openingFolder, setOpeningFolder] = useState(false);
  const [folderNote, setFolderNote] = useState('');

  const load = useCallback(async (force = false) => {
    setLoading(true);
    setError('');
    setFolderNote('');
    try {
      setInfo(await call<BedrockInfo>('bedrock:info', { force }));
      // The probe is read-only. It reuses the detection cache the info call just refreshed.
      const probed = await call<BedrockProbe>('bedrock:probe', { force: false }).catch(() => null);
      if (probed) setProbe(probed);
      // Optional authority check for the worlds folder: if it happens to report a path,
      // it must match the probe. We do not use it to overwrite or second-guess the probe.
      try {
        const worlds = await call<{ worldsPath: string | null }>('bedrock:worlds-path');
        if (worlds?.worldsPath && probed?.worldsPath && worlds.worldsPath !== probed.worldsPath) {
          console.warn('bedrock:worlds-path disagrees with bedrock:probe worlds path');
        }
      } catch {
        /* worlds-path is best-effort; failures must not break the probe display */
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      setSession(await call<OverlaySnapshot>('bedrock:overlay-state'));
    } catch {
      /* the HUD is optional */
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    refreshSession();
    const id = window.setInterval(refreshSession, 1000);
    return () => window.clearInterval(id);
  }, [refreshSession]);

  const play = async () => {
    setLaunching(true);
    setError('');
    try {
      const result = await call<{ success: boolean; error?: string }>('bedrock:play');
      if (!result?.success) {
        setError(result?.error || 'Bedrock did not start');
      } else {
        await refreshSession();
        onLaunched?.();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLaunching(false);
    }
  };

  /**
   * Opens the com.mojang folder that contains minecraftWorlds. The main side
   * resolves and validates the folder, so a failure comes back as a readable
   * reason rather than an exception.
   */
  const openWorldsFolder = async () => {
    setOpeningFolder(true);
    setError('');
    setFolderNote('');
    try {
      const result = await call<WorldsFolderResult>('bedrock:open-folder');
      if (!result?.ok) {
        setError(result?.error || 'Windows could not open the Bedrock worlds folder.');
      } else {
        setFolderNote(
          `Opened ${result.path} (${result.worldCount} world${result.worldCount === 1 ? '' : 's'})`
        );
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setOpeningFolder(false);
    }
  };

  const toggleHud = async () => {
    try {
      setSession(
        session?.open
          ? await call<OverlaySnapshot>('bedrock:overlay-stop')
          : await call<OverlaySnapshot>('bedrock:overlay-start', 'Bedrock session')
      );
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggleRecording = async () => {
    try {
      setSession(await call<OverlaySnapshot>('bedrock:record-toggle'));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="bedrock-status">
      <div className="bedrock-status-head">
        <strong>Installed copies</strong>
        <button className="ghost small" onClick={() => load(true)} disabled={loading}>
          <Icon.Refresh size={13} /> {loading ? 'Checking…' : 'Rescan'}
        </button>
      </div>

      {loading && info === null ? (
        <p className="muted small-text">Looking for Minecraft Bedrock, the trial and Minecraft for Windows…</p>
      ) : info && info.installs.length > 0 ? (
        <ul className="kv bedrock-list">
          {info.installs.map((install) => (
            <li key={install.label + (install.installPath || '')}>
              <span>
                {install.label}
                {install.version ? ` · ${install.version}` : ''}
              </span>
              <span className="chip soft">{KIND_LABEL[install.kind] || install.kind}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small-text">
          Nothing found. Install Minecraft from the Microsoft Store, or grab the free trial, then rescan.
        </p>
      )}

      {!probe && info?.dataPath && (
        <p className="muted small-text">
          Data folder: <span className="mono">{info.dataPath}</span>
        </p>
      )}

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} />
          <span>{error}</span>
        </div>
      )}

      <div className="bedrock-actions">
        <button className="primary small" onClick={play} disabled={launching || !info?.found}>
          <Icon.Play size={13} /> {launching ? 'Opening…' : 'Launch Bedrock'}
        </button>
        <button className="ghost small" onClick={() => call('bedrock:open-store')}>
          <Icon.Link size={13} /> Microsoft Store
        </button>
        {info?.found && (
          <button
            className="ghost small"
            onClick={openWorldsFolder}
            disabled={openingFolder}
            title={probe?.worldsPath || info.dataPath || 'Bedrock data folder not resolved yet'}
          >
            <Icon.Folder size={13} /> {openingFolder ? 'Opening…' : 'Worlds folder'}
          </button>
        )}
      </div>

      {folderNote && <p className="hint">{folderNote}</p>}

      <BedrockVersions onLaunched={onLaunched} />

      {probe && (
        <div className="bedrock-studio bedrock-compat">
          <div className="bedrock-status-head">
            <strong>Compatibility</strong>
            <span className="chip soft">Read-only</span>
          </div>
          <ul className="kv">
            <li>
              <span>Detected version</span>
              <strong className={probe.version ? 'good' : 'bad'}>{probe.version ?? 'Not reported'}</strong>
            </li>
            <li>
              <span>Version source</span>
              <span>{VERSION_SOURCE_LABEL[probe.versionSource] || probe.versionSource}</span>
            </li>
            <li>
              <span>Data root</span>
              <strong className="mono compat-path" title={probe.selectedDataRoot || ''}>
                {probe.selectedDataRoot || 'Not found'}
              </strong>
            </li>
            <li>
              <span>Selected because</span>
              <span className="compat-reason">{probe.selectedReason}</span>
            </li>
            <li>
              <span>Worlds folder</span>
              <strong className="mono compat-path" title={probe.worldsPath || ''}>
                {probe.worldsPath || 'Not found'}
                {probe.worldsPath && !probe.worldsPathExists ? ' (missing)' : ''}
              </strong>
            </li>
            <li>
              <span>World folders</span>
              <strong>{probe.worldCount}</strong>
            </li>
            <li>
              <span>Selected by</span>
              <span>{probe.launch.protocol ? 'minecraft:// fallback' : probe.launch.executablePath ? 'executable' : probe.launch.aumid || 'launch target'}</span>
            </li>
          </ul>

          {probe.worldsPath && (
            <button
              className="ghost small"
              onClick={openWorldsFolder}
              disabled={openingFolder}
              title={probe.worldsPath}
            >
              <Icon.Folder size={12} /> Open worlds folder
            </button>
          )}

          <div className="bedrock-status-head">
            <strong>Detected data roots</strong>
            <span className="muted">{probe.dataRoots.length} existing</span>
          </div>
          {probe.dataRoots.length > 0 ? (
            <ul className="kv bedrock-list">
              {probe.dataRoots.map((root) => (
                <li key={root.path}>
                  <span className="mono compat-path" title={root.path}>
                    {root.path}
                  </span>
                  <span className="chip soft">
                    {root.selected ? 'Selected' : `${root.worldCount} world${root.worldCount === 1 ? '' : 's'}`}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small-text">No existing com.mojang data root was found.</p>
          )}

          {probe.warnings.length > 0 && (
            <ul className="compat-warnings">
              {probe.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
          <p className="hint">
            Checked {probe.searched.length} locations; {probe.dataRoots.length} exist. This panel only reads paths and
            versions.
          </p>
        </div>
      )}

      <div className="bedrock-studio">
        <div className="bedrock-status-head">
          <strong>Record Studio</strong>
          <span className="chip soft">{session?.open ? 'HUD on' : 'HUD off'}</span>
        </div>
        <div className="bedrock-actions">
          <button className="ghost small" onClick={toggleHud}>
            <Icon.Layers size={13} /> {session?.open ? 'Hide HUD' : 'Show HUD'}
          </button>
          <button
            className={session?.recording ? 'primary small' : 'ghost small'}
            onClick={toggleRecording}
            disabled={!session?.open}
            title={session?.open ? 'Toggle recording (Alt+F3)' : 'Start the HUD first'}
          >
            {session?.recording ? `Stop ${clock(session.recordingMs)}` : 'Record'}
          </button>
        </div>
        <p className="hint">
          {session?.open
            ? `${session.instanceName || 'Bedrock session'} · ${clock(session.playtimeMs)} · ${
                session.hotkey || 'Alt+Shift'
              } hides the HUD, Alt+F3 starts and stops recording.`
            : 'The HUD sits over the game: session time and the Record Studio timer, click-through and always on top.'}
        </p>
      </div>

      {info?.trialNote && <p className="hint">{info.trialNote}</p>}
    </div>
  );
}
