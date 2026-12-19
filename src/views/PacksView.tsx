import { useCallback, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

export function PacksView() {
  const { state, notify, refresh, run } = useApp();
  const [busyId, setBusyId] = useState<string | null>(null);

  const installPerf = useCallback(
    async (instanceId: string) => {
      setBusyId(instanceId);
      try {
        const res = await call<any>('instances:optimize', instanceId);
        notify('success', `Performance pack applied: ${(res?.installed || []).join(', ') || 'done'}`);
        await refresh();
      } catch (err) {
        notify('error', (err as Error).message);
      } finally {
        setBusyId(null);
      }
    },
    [notify, refresh]
  );

  return (
    <div className="page packs">
      <div className="page-head">
        <div>
          <h1>Infinity Packs</h1>
          <p>Modpacks and performance packs applied to your instances.</p>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head"><h3>Installed instances</h3></div>
        {state.instances.length === 0 ? (
          <p className="muted">No instances yet. Create one from Instances first.</p>
        ) : (
          <div className="pack-list">
            {state.instances.map((inst) => (
              <div key={inst.id} className="pack-row">
                <div className="pack-main">
                  <strong>{inst.name}</strong>
                  <span className="muted">
                    {inst.mcVersion} · {inst.loader}
                    {inst.content
                      ? ` · ${inst.content.mods || 0} mods, ${inst.content.resourcepacks || 0} packs, ${inst.content.shaderpacks || 0} shaders, ${inst.content.worlds || 0} worlds`
                      : ''}
                  </span>
                </div>
                <div className="pack-actions">
                  <button
                    className="ghost small"
                    disabled={!!busyId}
                    onClick={() => installPerf(inst.id)}
                  >
                    {busyId === inst.id ? 'Applying…' : 'Apply performance pack'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Modpack install</h3></div>
        <p className="muted">
          Use Browse → Modpacks to search Modrinth and install a full modpack into a new instance.
          The launcher reuses the existing Modrinth installer and content solver, including dependency
          resolution and conflict checks.
        </p>
      </section>
    </div>
  );
}