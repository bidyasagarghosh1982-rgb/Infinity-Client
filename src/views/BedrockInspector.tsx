import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import type { BedrockInspectionResult, BedrockPackReport } from '../lib/types';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';

export function BedrockInspectorView() {
  const { notify } = useApp();
  const [profile, setProfile] = useState<string | null>(null);
  const [result, setResult] = useState<BedrockInspectionResult | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setResult(await call<BedrockInspectionResult>('bedrock:inspect', profile)); }
    catch (e) { notify('error', (e as Error).message); }
    finally { setLoading(false); }
  }, [profile, notify]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Bedrock Add-on Inspector</h1>
          <p>Installed Bedrock packs, their manifests and dependencies. Missing dependencies are flagged so a broken pack is obvious before you launch.</p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" onClick={load} disabled={loading}>{loading ? 'Reading…' : 'Refresh'}</button>
        </div>
      </div>
      {loading && <Spinner />}
      {result && (
        <>
          <div className="tool-stats">
            <div className="tool-stat"><span>Packs</span><strong>{result.packs.length}</strong><small>installed</small></div>
            <div className="tool-stat"><span>Installed UUIDs</span><strong>{result.installedUuids.length}</strong><small>modules + packs</small></div>
            <div className="tool-stat"><span>Missing deps</span><strong>{result.missingCount}</strong><small>unresolved</small></div>
          </div>
          {result.missingCount > 0 && <div className="banner warn">{result.missingCount} dependency reference{result.missingCount === 1 ? '' : 's'} could not be resolved against installed packs.</div>}
          <div className="inspect-list">
            {result.packs.map((p: BedrockPackReport) => (
              <div key={p.targetPath} className="tool-panel">
                <div className="inspect-head">
                  <strong>{p.name}</strong>
                  <span className="muted">{p.kind} · {p.version || 'no version'}</span>
                  {p.missingCount > 0 && <span className="badge bad">{p.missingCount} missing</span>}
                </div>
                <div className="kv"><span>UUID</span><code>{p.uuid || '—'}</code></div>
                {p.minEngine && <div className="kv"><span>Min engine</span><span>{p.minEngine}</span></div>}
                {p.modules.length > 0 && <div className="kv"><span>Modules</span><span>{p.modules.join(', ')}</span></div>}
                {p.dependencies.length > 0 && (
                  <div className="deps">
                    <span className="muted small">Dependencies</span>
                    {p.dependencies.map((d, i) => (
                      <div key={i} className={`dep ${d.missing ? 'missing' : 'ok'}`}>
                        <code>{d.uuid || d.moduleName}</code>
                        {d.version && <span className="muted"> v{d.version}</span>}
                        {d.missing && <span className="badge bad">missing</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {!loading && result.packs.length === 0 && <div className="banner">No Bedrock packs installed for this profile.</div>}
          </div>
        </>
      )}
    </div>
  );
}
