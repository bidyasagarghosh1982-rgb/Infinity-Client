import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

interface Settings {
  mouseSensitivity: number;
  scrollSensitivity: number;
  toggleSprint: boolean;
  tooltipDelayMs: number;
  doubleClickMs: number;
  invertMouse: boolean;
}

interface Profile {
  id: string;
  name: string;
  settings: Settings;
}

interface Store {
  current: Settings;
  profiles: Profile[];
}

interface Conflict {
  key: string;
  actions: string[];
}

interface Report {
  found: boolean;
  file: string;
  total: number;
  conflicts: Conflict[];
}

/** Controls Studio: sensitivity profiles and a real keybind conflict scan of options.txt. */
export function ControlsView() {
  const { state, notify } = useApp();
  const [store, setStore] = useState<Store | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [profileName, setProfileName] = useState('');
  const [instanceId, setInstanceId] = useState<string>('');
  const [report, setReport] = useState<Report | null>(null);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await call<Store>('studio:controls-get');
      setStore(next);
      setDraft(next.current);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!instanceId && state.instances.length > 0) setInstanceId(state.instances[0].id);
  }, [instanceId, state.instances]);

  const patch = (next: Partial<Settings>) => setDraft((prev) => (prev ? { ...prev, ...next } : prev));

  const save = useCallback(async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const next = await call<Store>('studio:controls-save', draft);
      setStore(next);
      setDraft(next.current);
      notify('success', 'Controls saved');
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }, [draft, notify]);

  const profile = useCallback(
    async (action: 'save' | 'apply' | 'delete', payload: { name?: string; id?: string }) => {
      try {
        const next = await call<Store>('studio:controls-profile', action, payload);
        setStore(next);
        setDraft(next.current);
        if (action === 'save') setProfileName('');
      } catch (err) {
        notify('error', (err as Error).message);
      }
    },
    [notify]
  );

  const scan = useCallback(async () => {
    if (!instanceId) return;
    setScanning(true);
    try {
      setReport(await call<Report>('studio:conflicts', instanceId));
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setScanning(false);
    }
  }, [instanceId, notify]);

  const reset = useCallback(async () => {
    try {
      const next = await call<Store>('studio:reset', 'controls');
      setStore(next);
      setDraft(next.current);
      notify('success', 'Controls reset to defaults');
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [notify]);

  if (!draft) {
    return (
      <div className="page">
        <div className="page-head"><div><h1>Controls Studio</h1><p>Loading…</p></div></div>
      </div>
    );
  }

  return (
    <div className="page controls-studio">
      <div className="page-head">
        <div>
          <h1>Controls Studio</h1>
          <p>Sensitivity profiles and a real keybind conflict scan. The client mod applies the values on the next launch.</p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" onClick={reset}>Restore defaults</button>
          <button className="primary" onClick={save} disabled={saving}>
            <Icon.Check size={14} /> {saving ? 'Saving…' : 'Save controls'}
          </button>
        </div>
      </div>

      <div className="studio-grid">
        <section className="panel">
          <div className="panel-head"><h3>Mouse and scroll</h3></div>
          <div className="appearance-row">
            <span>Mouse sensitivity</span>
            <div className="appearance-range">
              <input type="range" min={0} max={200} value={draft.mouseSensitivity} onChange={(e) => patch({ mouseSensitivity: Number(e.target.value) })} />
              <b>{draft.mouseSensitivity}%</b>
            </div>
          </div>
          <div className="appearance-row">
            <span>Scroll sensitivity</span>
            <div className="appearance-range">
              <input type="range" min={0} max={200} value={draft.scrollSensitivity} onChange={(e) => patch({ scrollSensitivity: Number(e.target.value) })} />
              <b>{draft.scrollSensitivity}%</b>
            </div>
          </div>
          <div className="appearance-row">
            <span>Double-click window</span>
            <div className="appearance-range">
              <input type="range" min={150} max={500} step={10} value={draft.doubleClickMs} onChange={(e) => patch({ doubleClickMs: Number(e.target.value) })} />
              <b>{draft.doubleClickMs}ms</b>
            </div>
          </div>
          <label className="toggle">
            <input type="checkbox" checked={draft.invertMouse} onChange={(e) => patch({ invertMouse: e.target.checked })} />
            <div>
              <strong>Invert mouse</strong>
              <span>Flip the vertical look direction.</span>
            </div>
          </label>
        </section>

        <section className="panel">
          <div className="panel-head"><h3>Movement and tooltips</h3></div>
          <label className="toggle">
            <input type="checkbox" checked={draft.toggleSprint} onChange={(e) => patch({ toggleSprint: e.target.checked })} />
            <div>
              <strong>Toggle sprint</strong>
              <span>Sprint stays on until you press the key again.</span>
            </div>
          </label>
          <div className="appearance-row">
            <span>Tooltip delay</span>
            <div className="appearance-range">
              <input type="range" min={0} max={1000} step={50} value={draft.tooltipDelayMs} onChange={(e) => patch({ tooltipDelayMs: Number(e.target.value) })} />
              <b>{draft.tooltipDelayMs}ms</b>
            </div>
          </div>
          <p className="muted">
            The client mod applies mouse sensitivity, scroll sensitivity, invert mouse and toggle sprint on the next
            launch. Tooltip delay and the double-click window are saved only, because vanilla has no option for them.
            The launcher never edits Minecraft's own options.txt.
          </p>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head"><h3>Profiles</h3><span className="muted">{store?.profiles.length ?? 0} saved</span></div>
        <div className="perf-save">
          <input value={profileName} onChange={(e) => setProfileName(e.target.value)} placeholder="Profile name (PvP, Survival…)" aria-label="Profile name" />
          <button className="primary" onClick={() => profile('save', { name: profileName || 'Profile' })}>
            <Icon.Plus size={14} /> Save profile
          </button>
        </div>
        {store && store.profiles.length > 0 ? (
          <div className="preset-list">
            {store.profiles.map((entry) => (
              <div className="preset-row" key={entry.id}>
                <span>{entry.name}</span>
                <span className="muted">
                  {entry.settings.mouseSensitivity}% mouse · {entry.settings.scrollSensitivity}% scroll
                  {entry.settings.toggleSprint ? ' · toggle sprint' : ''}
                </span>
                <button className="ghost small" onClick={() => profile('apply', { id: entry.id })}>Apply</button>
                <button className="icon-btn" title="Delete profile" onClick={() => profile('delete', { id: entry.id })}>
                  <Icon.Trash size={13} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No profiles yet. Set your values, then save them under a name.</p>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Keybind conflicts</h3><span className="muted">Reads the instance's options.txt</span></div>
        <div className="perf-save">
          <select value={instanceId} onChange={(e) => setInstanceId(e.target.value)} aria-label="Instance">
            {state.instances.length === 0 && <option value="">No instances</option>}
            {state.instances.map((instance) => (
              <option key={instance.id} value={instance.id}>{instance.name}</option>
            ))}
          </select>
          <button className="primary" onClick={scan} disabled={!instanceId || scanning}>
            <Icon.Search size={14} /> {scanning ? 'Scanning…' : 'Scan keybinds'}
          </button>
        </div>
        {report && (
          report.found ? (
            <div className="conflict-report">
              <p className="muted">{report.total} keybinds read from <code>{report.file}</code></p>
              {report.conflicts.length === 0 ? (
                <p className="ok">No key is bound to more than one action.</p>
              ) : (
                <div className="perf-table">
                  <div className="perf-thead"><span>Key</span><span>Actions</span></div>
                  {report.conflicts.map((conflict) => (
                    <div className="perf-row" key={conflict.key}>
                      <span><code>{conflict.key}</code></span>
                      <span>{conflict.actions.join(', ')}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="muted">No options.txt found for this instance yet. Launch it once, then scan again.</p>
          )
        )}
      </section>
    </div>
  );
}
