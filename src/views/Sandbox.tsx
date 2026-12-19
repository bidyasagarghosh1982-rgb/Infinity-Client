import { useState } from 'react';
import { useApp } from '../lib/app-context';
import { call, relativeTime } from '../lib/api';
import type { Instance } from '../lib/types';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';

export function SandboxView() {
  const { state, notify, run, refresh, setPage } = useApp();
  const [sourceId, setSourceId] = useState(state.instances.find((entry) => !entry.sandboxOf)?.id || '');
  const [busy, setBusy] = useState(false);

  const sandboxes = state.instances.filter((entry) => entry.sandboxOf);
  const parents = state.instances.filter((entry) => !entry.sandboxOf);

  const create = async () => {
    if (!sourceId) {
      notify('error', 'Pick an instance to clone first');
      return;
    }
    setBusy(true);
    const created = await run<Instance>('Cloning into a sandbox', () => call('sandbox:create', sourceId));
    setBusy(false);
    if (created) {
      notify('success', `${created.name} is ready — change mods there, not in the original`);
      await refresh();
    }
  };

  const remove = async (sandbox: Instance) => {
    if (!confirm(`Delete the sandbox "${sandbox.name}"? The original instance is not touched.`)) return;
    const ok = await run('Deleting sandbox', () => call('instances:delete', sandbox.id));
    if (ok) {
      notify('success', 'Sandbox deleted');
      await refresh();
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Mod Sandbox</h1>
          <p className="muted">
            Clone an instance — mods and configs, not worlds or logs — and test changes in the copy. If
            the experiment fails, delete the sandbox and the original is exactly as it was.
          </p>
        </div>
      </div>

      <section className="panel tool-panel">
        <div className="panel-head">
          <h3>
            <Icon.Cube size={15} /> New sandbox
          </h3>
          <span className="muted">Copies mods, configs and resource pack settings</span>
        </div>
        {parents.length === 0 ? (
          <div className="big-empty">
            <Icon.Layers size={26} />
            <strong>No instance to clone</strong>
            <p>Create an instance first, then come back to branch it.</p>
            <button className="primary" onClick={() => setPage('instances')}>
              <Icon.Plus size={14} /> New instance
            </button>
          </div>
        ) : (
          <>
            <label className="tool-select">
              <span>Original instance</span>
              <select value={sourceId} onChange={(event) => setSourceId(event.target.value)}>
                {parents.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name} · {entry.mcVersion} · {entry.loader} · {entry.content?.mods ?? 0} mods
                  </option>
                ))}
              </select>
            </label>
            <div className="tool-actions">
              <button className="primary" disabled={busy} onClick={() => void create()}>
                {busy ? <Spinner size={14} /> : <Icon.Plus size={14} />} Clone into sandbox
              </button>
              <span className="muted small-text">
                Worlds, logs and crash reports are skipped so the copy stays small.
              </span>
            </div>
          </>
        )}
      </section>

      <section className="panel tool-panel">
        <div className="panel-head">
          <h3>
            <Icon.Grid size={15} /> Sandboxes
          </h3>
          <span className="muted">{sandboxes.length}</span>
        </div>
        {sandboxes.length === 0 ? (
          <p className="muted small-text">No sandboxes yet. Clone an instance above to branch it.</p>
        ) : (
          <div className="sandbox-list">
            {sandboxes.map((sandbox) => {
              const parent = state.instances.find((entry) => entry.id === sandbox.sandboxOf);
              return (
                <div key={sandbox.id} className="sandbox-row">
                  <span className="sandbox-icon">
                    <Icon.Cube size={18} />
                  </span>
                  <div className="sandbox-info">
                    <strong>{sandbox.name}</strong>
                    <span className="muted small-text">
                      from {parent?.name || 'deleted instance'} · {sandbox.mcVersion} · {sandbox.loader} ·{' '}
                      {sandbox.content?.mods ?? 0} mods · made {relativeTime(sandbox.created)}
                    </span>
                  </div>
                  <button
                    className="ghost small"
                    onClick={() => call('instances:open-folder', sandbox.id).catch(() => {})}
                  >
                    <Icon.Folder size={13} /> Open folder
                  </button>
                  <button className="ghost small danger" onClick={() => void remove(sandbox)}>
                    <Icon.Trash size={13} /> Delete
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <p className="health-disclaimer">
        A sandbox is a normal instance with its own folder, so launching it, installing mods or breaking
        it never reaches the original. Deleting it removes only the copy on this PC.
      </p>
    </div>
  );
}
