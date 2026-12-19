import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import { Icon } from './Icons';
import { Spinner } from './Modal';

/**
 * Bedrock Version Manager.
 *
 * Windows owns the truth here: it reports one registered package per app family,
 * and every install goes through its deployment API. This panel lists what this
 * PC can actually launch (registered builds), what is downloaded but not
 * installed, and the Store channels Microsoft serves. Play is only offered for a
 * build Windows reports as registered.
 */

type System = 'uwp' | 'gdk';
type EntryState = 'installed' | 'downloaded' | 'available';

interface VersionEntry {
  id: string;
  name: string;
  label: string;
  version: string | null;
  channel: string;
  source: 'registered' | 'gdk-layout' | 'package-file';
  state: EntryState;
  systems: System[];
  registered: boolean;
  packageFamilyName: string | null;
  packageFullName: string | null;
  installPath: string | null;
  packageFile: string | null;
  gdkLayoutPath: string | null;
  aumid: string | null;
  installable: boolean;
  installMethod: 'appx-file' | 'gdk-register' | 'store';
  installHint: string;
  playable: boolean;
  playReason: string;
  replacesRegistered: boolean;
  notes: string[];
}

interface ChannelInfo {
  channel: 'release' | 'preview';
  label: string;
  productId: string;
  packageName: string;
  registeredVersion: string | null;
  registered: boolean;
  note: string;
}

interface Catalogue {
  platform: string;
  checkedAt: number;
  entries: VersionEntry[];
  channels: ChannelInfo[];
  families: Array<{ family: string; name: string; version: string | null; label: string; systems: System[] }>;
  versionsDir: string;
  dataRoot: string | null;
  worldCount: number;
  gameRunning: boolean;
  gameProcesses: string[];
  gamingServices: { installed: boolean; version: string | null };
  warnings: string[];
  notes: string[];
}

interface InstallOutcome {
  ok: boolean;
  kind: 'installed' | 'external' | 'refused' | 'failed';
  message: string;
  detail: string[];
  backupPath: string | null;
  registeredVersion: string | null;
  expectedVersion: string | null;
  verified: boolean;
}

interface BackupOutcome {
  ok: boolean;
  path: string | null;
  worldCount: number;
  bytes: number;
  message: string;
}

const SOURCE_LABEL: Record<VersionEntry['source'], string> = {
  registered: 'Registered',
  'gdk-layout': 'GDK layout',
  'package-file': 'Package file'
};

function cleanError(err: unknown): string {
  return (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, '');
}

function megabytes(bytes: number): string {
  if (!bytes) return '0 MB';
  return bytes > 1024 * 1024 * 1024
    ? `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
    : `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
}

export function BedrockVersions({ onLaunched }: { onLaunched?: () => void }) {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [steps, setSteps] = useState<string[]>([]);
  const [needsStop, setNeedsStop] = useState(false);

  const load = useCallback(async (force = false) => {
    setLoading(true);
    setError('');
    try {
      const next = await call<Catalogue | null>('bedrock:versions', { force });
      // A null/partial answer (unsupported host, older main process) used to throw on
      // next.entries and take the whole page down; show a readable error instead.
      if (!next || !Array.isArray(next.entries)) {
        setCatalogue(null);
        setSelectedId(null);
        setError('Bedrock version data could not be read. Reopen this page to try again.');
        return;
      }
      setCatalogue(next);
      setSelectedId((current) => {
        if (current && next.entries.some((entry) => entry.id === current)) return current;
        const installed = next.entries.find((entry) => entry.playable);
        return installed?.id ?? next.entries[0]?.id ?? null;
      });
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const selected = catalogue?.entries.find((entry) => entry.id === selectedId) || null;

  const runInstall = async (allowStop: boolean) => {
    if (!selected) return;
    setBusy('install');
    setError('');
    setNote('');
    setNeedsStop(false);
    try {
      const outcome = await call<InstallOutcome>('bedrock:versions-install', { id: selected.id, allowStop });
      setSteps(outcome.detail || []);
      if (outcome.kind === 'refused' && /running/i.test(outcome.message)) {
        setNeedsStop(true);
        setError(outcome.message);
      } else if (outcome.ok) {
        setNote(outcome.message);
      } else {
        setError(outcome.message);
      }
      await load(true);
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setBusy(null);
    }
  };

  const stopGame = async () => {
    setBusy('stop');
    setError('');
    try {
      const result = await call<{ stopped: boolean; message: string }>('bedrock:versions-stop-game');
      setNote(result.message);
      await load(true);
      if (result.stopped) setNeedsStop(false);
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setBusy(null);
    }
  };

  const play = async () => {
    if (!selected) return;
    setBusy('play');
    setError('');
    try {
      const result = await call<{ success: boolean; error?: string }>('bedrock:versions-launch', selected.id);
      if (!result?.success) setError(result?.error || 'Windows did not start that build.');
      else {
        setNote(`Launched ${selected.label} ${selected.version ?? ''}`.trim());
        onLaunched?.();
      }
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setBusy(null);
    }
  };

  const verify = async () => {
    if (!selected) return;
    setBusy('verify');
    setError('');
    try {
      const result = await call<{ verified: boolean; message: string }>('bedrock:versions-verify', selected.id);
      if (result.verified) setNote(result.message);
      else setError(result.message);
      await load(true);
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setBusy(null);
    }
  };

  const backup = async () => {
    setBusy('backup');
    setError('');
    try {
      const result = await call<BackupOutcome>('bedrock:versions-backup');
      if (result.ok) setNote(result.message);
      else setError(result.message);
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setBusy(null);
    }
  };

  const storeInstall = async (channel: 'release' | 'preview') => {
    setBusy(`store-${channel}`);
    setError('');
    setNeedsStop(false);
    try {
      const outcome = await call<InstallOutcome>('bedrock:versions-store-install', { channel, allowStop: false });
      setSteps(outcome.detail || []);
      if (outcome.kind === 'external') setNote(outcome.message);
      else if (outcome.kind === 'refused' && /running/i.test(outcome.message)) {
        setNeedsStop(true);
        setError(outcome.message);
      } else setError(outcome.message);
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setBusy(null);
    }
  };

  const importPackage = async () => {
    setBusy('import');
    setError('');
    try {
      const result = await call<{ ok: boolean; message: string }>('bedrock:versions-import');
      if (result.ok) setNote(result.message);
      else if (result.message !== 'No package was chosen.') setError(result.message);
      await load(true);
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setBusy(null);
    }
  };

  const openXbox = async () => {
    setBusy('xbox');
    setError('');
    try {
      const result = await call<{ ok: boolean; message: string }>('bedrock:versions-xbox');
      if (result.ok) setNote(result.message);
      else setError(result.message);
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="bedrock-studio bedrock-versions">
      <div className="bedrock-status-head">
        <strong>Version manager</strong>
        <span className="chip soft">
          {catalogue ? `${catalogue.families.length} registered` : 'checking'}
        </span>
        <button className="ghost small" onClick={() => load(true)} disabled={loading}>
          <Icon.Refresh size={13} /> {loading ? 'Checking…' : 'Rescan'}
        </button>
      </div>

      <p className="hint">
        Windows keeps one registered package per app family, so the list below is exactly what this PC can
        launch. Builds you have downloaded show as “downloaded” until Windows installs them.
      </p>

      {catalogue?.gameRunning && (
        <div className="inline-error">
          <Icon.Close size={14} />
          <span>
            Minecraft is running ({catalogue.gameProcesses.join(', ')}). Versions cannot change until it is
            closed.
          </span>
          <button className="ghost small" onClick={stopGame} disabled={busy !== null}>
            {busy === 'stop' ? <Spinner size={12} /> : <Icon.Close size={12} />} Close Minecraft
          </button>
        </div>
      )}

      {loading && !catalogue ? (
        <p className="muted small-text">
          <Spinner size={13} /> Reading the packages Windows has registered…
        </p>
      ) : catalogue && catalogue.entries.length > 0 ? (
        <ul className="kv bedrock-list">
          {catalogue.entries.map((entry) => (
            <li key={entry.id}>
              <button
                className={selectedId === entry.id ? 'primary small' : 'ghost small'}
                onClick={() => {
                  setSelectedId(entry.id);
                  setSteps([]);
                  setNeedsStop(false);
                }}
                title={entry.installPath || entry.packageFile || entry.gdkLayoutPath || entry.name}
              >
                {entry.label} {entry.version ?? ''}
              </button>
              <span className="chip soft">
                {entry.registered ? 'Installed' : entry.state === 'downloaded' ? 'Downloaded' : 'Available'}
              </span>
              <span className="chip soft">{entry.systems.map((system) => (system === 'uwp' ? 'UWP' : 'GDK')).join(' + ')}</span>
              <span className="chip soft">{SOURCE_LABEL[entry.source]}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small-text">
          Windows reports no Minecraft Bedrock package on this PC. Install it from the Microsoft Store, or add a
          package file below.
        </p>
      )}

      {selected && (
        <div className="bedrock-actions">
          <button
            className="primary small"
            onClick={play}
            disabled={!selected.playable || busy !== null}
            title={selected.playable ? 'Launch this build' : selected.playReason}
          >
            {busy === 'play' ? <Spinner size={12} /> : <Icon.Play size={13} />} Play {selected.version ?? ''}
          </button>
          {selected.installable && (
            <button className="ghost small" onClick={() => runInstall(false)} disabled={busy !== null}>
              {busy === 'install' ? <Spinner size={12} /> : <Icon.Download size={13} />}{' '}
              {selected.replacesRegistered ? 'Switch to this version' : 'Install this version'}
            </button>
          )}
          <button className="ghost small" onClick={verify} disabled={busy !== null}>
            {busy === 'verify' ? <Spinner size={12} /> : <Icon.Check size={13} />} Verify install
          </button>
          <button className="ghost small" onClick={backup} disabled={busy !== null}>
            {busy === 'backup' ? <Spinner size={12} /> : <Icon.Folder size={13} />} Back up worlds
          </button>
        </div>
      )}

      {selected && (
        <ul className="kv">
          <li>
            <span>Package</span>
            <strong className="mono compat-path">{selected.packageFullName || selected.packageFamilyName || selected.name}</strong>
          </li>
          <li>
            <span>Install method</span>
            <span>
              {selected.registered && !selected.installable
                ? 'Registered with Windows (already installed)'
                : selected.installMethod === 'appx-file'
                  ? 'Add-AppxPackage (Windows deployment)'
                  : selected.installMethod === 'gdk-register'
                    ? 'Add-AppxPackage -Register (GDK layout)'
                    : 'Microsoft Store'}
            </span>
          </li>
          <li>
            <span>Launch target</span>
            <strong className="mono compat-path">{selected.aumid || selected.installPath || 'not registered'}</strong>
          </li>
          {selected.installable && (
            <li>
              <span>Next step</span>
              <span className="compat-reason">{selected.installHint}</span>
            </li>
          )}
          {!selected.playable && selected.playReason && (
            <li>
              <span>Play disabled</span>
              <span className="compat-reason">{selected.playReason}</span>
            </li>
          )}
          {selected.notes.map((entry) => (
            <li key={entry}>
              <span>Note</span>
              <span className="compat-reason">{entry}</span>
            </li>
          ))}
        </ul>
      )}

      {needsStop && (
        <div className="bedrock-actions">
          <button className="primary small" onClick={() => runInstall(true)} disabled={busy !== null}>
            <Icon.Play size={12} /> Close Minecraft and retry
          </button>
          <span className="hint">Save your game first — closing Minecraft discards unsaved progress.</span>
        </div>
      )}

      {catalogue && (
        <>
          <div className="bedrock-status-head">
            <strong>Downloads</strong>
            <span className="muted">Microsoft Store and Gaming Services</span>
          </div>
          <ul className="kv bedrock-list">
            {catalogue.channels.map((channel) => (
              <li key={channel.channel}>
                <span>
                  {channel.label}
                  {channel.registeredVersion ? ` · ${channel.registeredVersion}` : ' · not installed'}
                </span>
                <button
                  className="ghost small"
                  onClick={() => storeInstall(channel.channel)}
                  disabled={busy !== null}
                  title={channel.note}
                >
                  {busy === `store-${channel.channel}` ? <Spinner size={12} /> : <Icon.Download size={12} />} Store
                </button>
                <button
                  className="ghost small"
                  onClick={() => call('bedrock:versions-open-store', channel.productId)}
                  title={channel.note}
                >
                  <Icon.Link size={12} /> Listing
                </button>
              </li>
            ))}
          </ul>
          <div className="bedrock-actions">
            <button className="ghost small" onClick={openXbox} disabled={busy !== null}>
              {busy === 'xbox' ? <Spinner size={12} /> : <Icon.Download size={13} />} Install via Xbox / Gaming
              Services
            </button>
            <button className="ghost small" onClick={importPackage} disabled={busy !== null}>
              {busy === 'import' ? <Spinner size={12} /> : <Icon.Plus size={13} />} Add package file
            </button>
            <button className="ghost small" onClick={() => call('bedrock:versions-open-folder')}>
              <Icon.Folder size={13} /> Versions folder
            </button>
          </div>
          <p className="hint">
            Gaming Services {catalogue.gamingServices.installed ? catalogue.gamingServices.version ?? 'installed' : 'not installed'}.
            Microsoft only serves the current build per channel; older builds install only from packages you archived
            yourself. Infinity never bypasses the Store licence check.
          </p>
          <p className="hint mono compat-path">
            {catalogue.versionsDir} · worlds: {catalogue.worldCount}
          </p>
        </>
      )}

      {catalogue && catalogue.warnings.length > 0 && (
        <ul className="compat-warnings">
          {catalogue.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} />
          <span>{error}</span>
        </div>
      )}

      {note && <p className="hint">{note}</p>}

      {steps.length > 0 && (
        <ul className="kv">
          {steps.map((step, index) => (
            <li key={`${index}-${step}`}>
              <span>{index + 1}</span>
              <span className="compat-reason">{step}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
