import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

interface Counts {
  settings: number;
  profiles: number;
  instances: number;
}

interface SettingsPreview {
  themeMode?: string;
  accent?: string;
  guiScale?: number;
  musicVisualizer?: string;
}

/** Setup Backup: move the launcher look, studios, profiles and instance names to another PC. */
export function SetupBackupView() {
  const { state, refresh, notify } = useApp();
  const [exported, setExported] = useState('');
  const [counts, setCounts] = useState<Counts | null>(null);
  const [importText, setImportText] = useState('');
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState(false);
  const [lastRestore, setLastRestore] = useState<string[]>([]);

  const settings = state.settings as unknown as SettingsPreview;

  const loadCounts = useCallback(async () => {
    try {
      const result = await call<{ json: string; counts: Counts }>('setup:export');
      setCounts(result.counts);
    } catch {
      setCounts(null);
    }
  }, []);

  useEffect(() => {
    loadCounts();
  }, [loadCounts]);

  const exportSetup = async () => {
    setBusy(true);
    try {
      const result = await call<{ json: string; counts: Counts }>('setup:export');
      setExported(result.json);
      setCounts(result.counts);
      notify('success', 'Setup backup is ready to copy');
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(exported);
      notify('success', 'Copied to the clipboard');
    } catch {
      notify('error', 'Could not use the clipboard. Select the text and copy it.');
    }
  };

  const saveFile = async () => {
    try {
      await call('setup:save-file');
      notify('success', 'Backup file saved');
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const restore = async () => {
    if (!importText.trim()) {
      notify('error', 'Paste a setup backup first');
      return;
    }
    setBusy(true);
    try {
      const result = await call<{ ok: boolean; restored: string[]; profilesAdded: number; error?: string }>(
        'setup:import',
        importText,
        mode
      );
      if (!result.ok) {
        notify('error', result.error || 'Restore failed');
        return;
      }
      setLastRestore(result.restored);
      setImportText('');
      await refresh();
      await loadCounts();
      notify('success', `Restored: ${result.restored.join(', ') || 'nothing'}`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async () => {
    try {
      const text = await call<string | null>('setup:open-file');
      if (text) {
        setImportText(text);
        notify('info', 'Backup file loaded. Choose a mode, then restore.');
      }
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  return (
    <div className="page setup-backup">
      <div className="page-head">
        <div>
          <h1>Setup Backup</h1>
          <p>Move your launcher look, studios, Smart Profiles and instance names to another PC in one file.</p>
        </div>
        <span className="pill">{busy ? 'Working…' : 'Ready'}</span>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h3>
            <Icon.Archive size={15} /> What this backup holds
          </h3>
        </div>
        <ul className="setup-facts">
          <li>
            <span>Launcher settings</span>
            <b>{counts ? `${counts.settings} values` : '—'}</b>
          </li>
          <li>
            <span>Crosshair, controls and emote wheel</span>
            <b>Current studio values</b>
          </li>
          <li>
            <span>Smart Profiles</span>
            <b>{counts ? `${counts.profiles} saved` : '—'}</b>
          </li>
          <li>
            <span>Instances</span>
            <b>{counts ? `${counts.instances} names and versions` : '—'}</b>
          </li>
        </ul>
        <p className="muted">
          Provider API keys, your game folder, the Java path and world files stay on this PC. Instance entries are a
          list only; mods and worlds are not copied.
        </p>
        <p className="muted">
          Current look: {settings.themeMode || 'dark'} · {settings.accent || 'violet'} · UI {settings.guiScale ?? 110}%.
        </p>
        <div className="profile-actions">
          <button className="primary" onClick={exportSetup} disabled={busy}>
            <Icon.Download size={14} /> Create backup
          </button>
          {exported && (
            <>
              <button className="ghost" onClick={copy}>
                <Icon.Share size={14} /> Copy JSON
              </button>
              <button className="ghost" onClick={saveFile}>
                Save as file…
              </button>
            </>
          )}
        </div>
        {exported && <textarea readOnly value={exported} rows={8} aria-label="Setup backup JSON" />}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Restore a backup</h3>
          <span className="muted">Paste the file text or load the file</span>
        </div>
        <div className="profile-form">
          <div className="segmented">
            <button className={mode === 'merge' ? 'active' : ''} onClick={() => setMode('merge')}>
              Merge
            </button>
            <button className={mode === 'replace' ? 'active' : ''} onClick={() => setMode('replace')}>
              Replace
            </button>
          </div>
          <p className="muted">
            {mode === 'merge'
              ? 'Merge keeps values that the backup does not contain. Profiles with the same name are skipped.'
              : 'Replace writes every value in the backup over the current setup.'}
          </p>
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={8}
            placeholder='{"format":"infinity-setup","version":1,...}'
            aria-label="Setup backup to restore"
          />
          <div className="profile-actions">
            <button className="ghost" onClick={pickFile}>
              Load file…
            </button>
            <button className="primary" onClick={restore} disabled={busy}>
              <Icon.Refresh size={14} /> {busy ? 'Restoring…' : 'Restore setup'}
            </button>
          </div>
          {lastRestore.length > 0 && (
            <div className="setup-restored">
              <strong>Last restore</strong>
              <ul>
                {lastRestore.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
