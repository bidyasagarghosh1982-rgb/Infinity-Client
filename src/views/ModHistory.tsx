import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call, relativeTime } from '../lib/api';
import type { ModDelta, ModHistory } from '../lib/types';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';

function DeltaGroup({ label, names, tone }: { label: string; names: string[]; tone: string }) {
  if (!names.length) return null;
  return (
    <div className="history-group">
      <span className={`history-group-label ${tone}`}>
        {label} {names.length}
      </span>
      <div className="mod-chip-list tight">
        {names.slice(0, 10).map((name) => (
          <span key={name} className="mod-chip mono">
            {name}
          </span>
        ))}
        {names.length > 10 && <span className="mod-chip">+{names.length - 10} more</span>}
      </div>
    </div>
  );
}

export function ModHistoryView() {
  const { state, notify } = useApp();
  const [instanceId, setInstanceId] = useState(state.instances[0]?.id || '');
  const [history, setHistory] = useState<ModHistory | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const read = useCallback(async () => {
    if (!instanceId) {
      setHistory(null);
      return;
    }
    setError('');
    try {
      setHistory(await call<ModHistory | null>('history:read', instanceId));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [instanceId]);

  useEffect(() => {
    void read();
  }, [read]);

  const check = async () => {
    if (!instanceId) return;
    setBusy(true);
    try {
      const next = await call<ModHistory>('history:scan', instanceId);
      const latest = next.deltas[0];
      const changes = latest ? latest.added.length + latest.removed.length + latest.updated.length : 0;
      setHistory(next);
      notify(changes ? 'success' : 'info', changes ? `${changes} change${changes === 1 ? '' : 's'} recorded` : 'No changes since the last check');
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const instance = state.instances.find((entry) => entry.id === instanceId);
  const deltas = (history?.deltas || []).filter((delta: ModDelta) => delta.added.length || delta.removed.length || delta.updated.length);
  const baseline = history && deltas.length === 0;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Mod Change History</h1>
          <p className="muted">
            Installed, removed and updated mods, recorded per instance. Each check compares the folder
            with the last snapshot — no background watcher, no writes into the instance.
          </p>
        </div>
        <button className="primary" disabled={busy || !instanceId} onClick={() => void check()}>
          {busy ? <Spinner size={14} /> : <Icon.Refresh size={14} />} Check for changes
        </button>
      </div>

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} /> {error}
        </div>
      )}

      <section className="panel tool-panel">
        <div className="panel-head">
          <h3>
            <Icon.Archive size={15} /> Instance
          </h3>
          <span className="muted">
            {history ? `${history.entries.length} mods at last check · ${relativeTime(history.updatedAt)}` : 'never checked'}
          </span>
        </div>
        {state.instances.length === 0 ? (
          <div className="big-empty">
            <Icon.Layers size={26} />
            <strong>No instances</strong>
            <p>History is kept per instance, so there is nothing to track yet.</p>
          </div>
        ) : (
          <label className="tool-select">
            <span>Which instance</span>
            <select value={instanceId} onChange={(event) => setInstanceId(event.target.value)}>
              {state.instances.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name} · {entry.mcVersion}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>

      {!history && instanceId && (
        <div className="big-empty wide">
          <Icon.Refresh size={28} />
          <strong>No snapshot yet for {instance?.name}</strong>
          <p>Press “Check for changes” once to record the current mods as the baseline.</p>
        </div>
      )}

      {history && baseline && (
        <div className="banner ok">
          <Icon.Check size={16} />
          <div>
            <strong>Baseline recorded</strong>
            <span>
              {history.entries.length} mods captured {relativeTime(history.updatedAt)}. The next check will
              list anything that changed after this point.
            </span>
          </div>
        </div>
      )}

      {deltas.map((delta) => (
        <section key={delta.at} className="panel tool-panel history-entry">
          <div className="panel-head">
            <h3>{new Date(delta.at).toLocaleString()}</h3>
            <span className="muted">
              {delta.added.length + delta.removed.length + delta.updated.length} change
              {delta.added.length + delta.removed.length + delta.updated.length === 1 ? '' : 's'}
            </span>
          </div>
          <DeltaGroup label="Added" names={delta.added} tone="ok" />
          <DeltaGroup label="Removed" names={delta.removed} tone="bad" />
          <DeltaGroup label="Updated" names={delta.updated} tone="warn" />
        </section>
      ))}

      <p className="health-disclaimer">
        Snapshots live in the launcher data folder (<span className="mono">mod-history.json</span>), not in
        the instance. A rename counts as removed + added: that is how Safe Launch toggling looks in the
        timeline.
      </p>
    </div>
  );
}
