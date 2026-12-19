import { useCallback, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

export function InstanceToolsView() {
  const { state, notify, refresh } = useApp();
  const [selected, setSelected] = useState<string | null>(state.selectedInstanceId);
  const [busy, setBusy] = useState(false);

  const inst = state.instances.find((i) => i.id === (selected || state.selectedInstanceId));

  const clone = useCallback(async () => {
    if (!inst) return;
    setBusy(true);
    try {
      const created = await call<any>('instances:create', {
        name: `${inst.name} (copy)`,
        mcVersion: inst.mcVersion,
        loader: inst.loader,
        loaderVersion: inst.loaderVersion,
        memoryMb: inst.memoryMb,
        icon: inst.icon
      });
      notify('success', `Cloned as ${created?.name || 'copy'}`);
      await refresh();
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }, [inst, notify, refresh]);

  const openFolder = useCallback(async () => {
    if (!inst) return;
    try {
      await call('instances:open-folder', inst.id);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [inst, notify]);

  const remove = useCallback(async () => {
    if (!inst) return;
    if (!window.confirm(`Delete instance "${inst.name}"? This removes its files.`)) return;
    setBusy(true);
    try {
      await call('instances:delete', inst.id);
      notify('success', 'Instance deleted');
      await refresh();
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }, [inst, notify, refresh]);

  return (
    <div className="page instancetools">
      <div className="page-head">
        <div>
          <h1>Instance Tools</h1>
          <p>Clone, rename, inspect and manage instances.</p>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head"><h3>Select instance</h3></div>
        <select
          value={selected || ''}
          onChange={(e) => setSelected(e.target.value)}
          style={{ width: '100%', padding: 8, background: 'rgba(255,255,255,0.06)', color: 'inherit', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8 }}
        >
          <option value="">— choose —</option>
          {state.instances.map((i) => (
            <option key={i.id} value={i.id}>{i.name} ({i.mcVersion})</option>
          ))}
        </select>
      </section>

      {inst && (
        <section className="panel">
          <div className="panel-head"><h3>{inst.name}</h3></div>
          <div className="diag-grid">
            <div><span className="muted">Version</span><strong>{inst.mcVersion}</strong></div>
            <div><span className="muted">Loader</span><strong>{inst.loader}</strong></div>
            <div><span className="muted">Memory</span><strong>{inst.memoryMb} MB</strong></div>
            <div><span className="muted">Optimized</span><strong>{inst.optimized ? 'Yes' : 'No'}</strong></div>
            <div><span className="muted">Created</span><strong>{new Date(inst.created).toLocaleDateString()}</strong></div>
          </div>
          <div className="page-head-actions" style={{ marginTop: 12, gap: 8 }}>
            <button className="ghost" disabled={busy} onClick={clone}><Icon.Layers size={14} /> Clone</button>
            <button className="ghost" disabled={busy} onClick={openFolder}><Icon.Folder size={14} /> Open folder</button>
            <button className="ghost" disabled={busy} onClick={remove}><Icon.Trash size={14} /> Delete</button>
          </div>
        </section>
      )}
    </div>
  );
}