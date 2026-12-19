import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import type { PackReport, Instance } from '../lib/types';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';

export function PackConflictsView() {
  const { state, notify } = useApp();
  const [instanceId, setInstanceId] = useState(state.instances[0]?.id ?? '');
  const [report, setReport] = useState<PackReport | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!instanceId) return;
    setLoading(true);
    try { setReport(await call<PackReport>('packs:analyze', instanceId)); }
    catch (e) { notify('error', (e as Error).message); }
    finally { setLoading(false); }
  }, [instanceId, notify]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="page pack-page">
      <div className="page-head">
        <div>
          <h1>Pack Conflict Visualizer</h1>
          <p>Resource packs that override the same asset path. The top pack wins, so a conflict means one pack is silently hiding the other's texture, sound or model.</p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" onClick={load} disabled={loading}>{loading ? 'Scanning…' : 'Rescan'}</button>
        </div>
      </div>
      <div className="tool-panel">
        <div className="tool-row">
          <label>Instance</label>
          <select className="tool-select" value={instanceId} onChange={(e) => setInstanceId(e.target.value)}>
            {state.instances.map((i: Instance) => <option key={i.id} value={i.id}>{i.name} · {i.mcVersion}</option>)}
          </select>
        </div>
      </div>
      {loading && <Spinner />}
      {report && (
        <>
          <div className="tool-stats">
            <div className="tool-stat"><span>Packs scanned</span><strong>{report.packsScanned}</strong><small>.zip files in resourcepacks/</small></div>
            <div className="tool-stat"><span>Shared paths</span><strong>{report.sharedPaths}</strong><small>asset paths claimed by 2+ packs</small></div>
            <div className="tool-stat"><span>Conflict pairs</span><strong>{report.conflicts.length}</strong><small>packs that overlap</small></div>
            <div className="tool-stat"><span>Skipped</span><strong>{report.skipped.length}</strong><small>folders / unreadable files</small></div>
          </div>
          {report.conflicts.length === 0 ? (
            <div className="banner ok">No overlapping asset paths between your resource packs.</div>
          ) : (
            <div className="conflict-list">
              {report.conflicts.map((c, i) => (
                <div key={i} className="tool-panel">
                  <div className="conflict-head">
                    <strong>{c.a}</strong>
                    <span className="muted">vs</span>
                    <strong>{c.b}</strong>
                    <span className="conflict-count">{c.shared} shared path{c.shared === 1 ? '' : 's'}</span>
                  </div>
                  <ul className="conflict-samples">
                    {c.samples.map((s) => <li key={s}><code>{s}</code></li>)}
                  </ul>
                </div>
              ))}
            </div>
          )}
          {report.packs.length > 0 && (
            <div className="tool-panel">
              <h3>Packs</h3>
              <div className="table">
                <div className="table-head"><span>Pack</span><span>Entries</span><span>Namespaces</span><span>Size</span></div>
                {report.packs.map((p) => (
                  <div key={p.file} className="table-row">
                    <span>{p.file}</span>
                    <span>{p.entries}</span>
                    <span>{p.namespaces.join(', ') || '—'}</span>
                    <span>{(p.size / 1024).toFixed(0)} KB</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
