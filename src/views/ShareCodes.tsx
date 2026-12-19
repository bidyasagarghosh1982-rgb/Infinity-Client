import { useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import type { Instance, ShareManifest, ImportResult } from '../lib/types';
import { Icon } from '../components/Icons';

export function ShareCodesView() {
  const { state, notify } = useApp();
  const [instanceId, setInstanceId] = useState(state.instances[0]?.id ?? '');
  const [code, setCode] = useState('');
  const [manifest, setManifest] = useState<ShareManifest | null>(null);
  const [importCode, setImportCode] = useState('');
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  const exportInstance = async () => {
    try {
      const r = await call<{ manifest: ShareManifest; code: string }>('share:export', instanceId);
      setManifest(r.manifest);
      setCode(r.code);
      notify('success', 'Share code generated.');
    } catch (e) { notify('error', (e as Error).message); }
  };

  const copy = async () => {
    try { await navigator.clipboard?.writeText(code); notify('success', 'Copied to clipboard.'); }
    catch { notify('error', 'Could not copy.'); }
  };

  const importInstance = async () => {
    if (!importCode.trim()) { notify('error', 'Paste a share code first.'); return; }
    setImporting(true);
    setResult(null);
    try {
      const r = await call<ImportResult>('share:import', importCode.trim());
      setResult(r);
      notify('success', `Imported ${r.instanceName}.`);
    } catch (e) { notify('error', (e as Error).message); }
    finally { setImporting(false); }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Instance Share Codes</h1>
          <p>Export an instance as a share code — settings, mod list with SHA-1 hashes. The recipient's launcher resolves each mod from Modrinth and downloads it.</p>
        </div>
      </div>
      <div className="tool-panel">
        <h3>Export</h3>
        <div className="tool-row">
          <label>Instance</label>
          <select className="tool-select" value={instanceId} onChange={(e) => setInstanceId(e.target.value)}>
            {state.instances.map((i: Instance) => <option key={i.id} value={i.id}>{i.name} · {i.mcVersion}</option>)}
          </select>
        </div>
        <div className="tool-actions">
          <button onClick={exportInstance}>Generate share code</button>
          {code && <button className="ghost" onClick={copy}>Copy code</button>}
        </div>
        {manifest && (
          <>
            <div className="kv"><span>Mods</span><span>{manifest.mods.length} with hashes</span></div>
            <div className="kv"><span>Resource packs</span><span>{manifest.resourcepacks.length}</span></div>
            <div className="kv"><span>Shader packs</span><span>{manifest.shaderpacks.length}</span></div>
            <textarea className="tool-input" rows={4} readOnly value={code} />
          </>
        )}
      </div>
      <div className="tool-panel">
        <h3>Import</h3>
        <div className="tool-row">
          <label>Share code</label>
          <textarea className="tool-input" rows={4} value={importCode} onChange={(e) => setImportCode(e.target.value)} placeholder="Paste a share code here…" />
        </div>
        <div className="tool-actions">
          <button onClick={importInstance} disabled={importing}>{importing ? 'Importing…' : 'Import instance'}</button>
        </div>
        {result && (
          <div className="banner ok">
            Created <strong>{result.instanceName}</strong>: {result.resolved} mod{result.resolved === 1 ? '' : 's'} resolved, {result.missing.length} missing.
            {result.missing.length > 0 && <div className="muted small">Missing: {result.missing.join(', ')}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
