import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

interface Backup { id: string; instanceId: string; instanceName: string; path: string; sizeBytes: number; createdAt: number }

export function BackupsView() {
  const { state, notify, refresh } = useApp();
  const [backups, setBackups] = useState<Backup[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await call<Backup[]>('backups:list');
      setBackups(list || []);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [notify]);

  useEffect(() => { load(); }, [load]);

  const create = useCallback(async (instanceId: string) => {
    setBusy(instanceId);
    try {
      await call('backups:create', instanceId);
      notify('success', 'Backup created');
      await load();
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(null);
    }
  }, [load, notify]);

  const remove = useCallback(async (id: string) => {
    setBusy(id);
    try {
      await call('backups:delete', id);
      notify('success', 'Backup deleted');
      await load();
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(null);
    }
  }, [load, notify]);

  const mb = (b: number) => (b / 1048576).toFixed(1);

  return (
    <div className="page backups">
      <div className="page-head">
        <div>
          <h1>Backups</h1>
          <p>Zip snapshots of instance folders. Stored in &lt;gameDir&gt;/backups.</p>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head"><h3>Create backup</h3></div>
        {state.instances.length === 0 ? (
          <p className="muted">No instances to back up.</p>
        ) : (
          <div className="backup-create">
            {state.instances.map((inst) => (
              <button
                key={inst.id}
                className="ghost"
                disabled={!!busy}
                onClick={() => create(inst.id)}
              >
                {busy === inst.id ? 'Backing up…' : `Backup ${inst.name}`}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Saved backups ({backups.length})</h3></div>
        {backups.length === 0 ? (
          <p className="muted">No backups yet.</p>
        ) : (
          <ul className="backup-list">
            {backups.map((b) => (
              <li key={b.id}>
                <div>
                  <strong>{b.instanceName || b.instanceId}</strong>
                  <span className="muted">{b.id} · {mb(b.sizeBytes)} MB · {new Date(b.createdAt).toLocaleString()}</span>
                </div>
                <button className="ghost small" disabled={!!busy} onClick={() => remove(b.id)}>
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}