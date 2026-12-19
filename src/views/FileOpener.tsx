import { useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import type { Instance } from '../lib/types';
import { Icon } from '../components/Icons';

interface Picked { path: string; kind: string; ext: string; size: number; description: string }

export function FileOpenerView() {
  const { state, notify } = useApp();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [instanceId, setInstanceId] = useState(state.instances[0]?.id ?? '');
  const [result, setResult] = useState<string>('');

  const pick = async () => {
    try {
      const p = await call<Picked | null>('files:pick');
      setPicked(p);
      setResult('');
    } catch (e) { notify('error', (e as Error).message); }
  };

  const dispatch = async () => {
    if (!picked || !instanceId) return;
    try {
      const r = await call<{ ok: boolean; dest?: string; error?: string }>('files:dispatch', picked.path, instanceId, picked.kind);
      if (r.ok) { setResult(`Copied to ${r.dest}`); notify('success', 'File copied into the instance.'); }
      else { setResult(r.error || 'Could not copy.'); notify('error', r.error || 'Failed'); }
    } catch (e) { notify('error', (e as Error).message); }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Minecraft File Opener</h1>
          <p>Pick a file Infinity understands and send it into an instance. Mods and resource packs are copied into the right folder; other types point you to their dedicated page.</p>
        </div>
      </div>
      <div className="tool-panel">
        <div className="tool-actions">
          <button onClick={pick}>Choose file…</button>
        </div>
        {picked && (
          <>
            <div className="kv"><span>File</span><code>{picked.path}</code></div>
            <div className="kv"><span>Type</span><span>{picked.kind} ({picked.ext})</span></div>
            <div className="kv"><span>Size</span><span>{(picked.size / 1024).toFixed(0)} KB</span></div>
            <div className="kv"><span>What Infinity does</span><span>{picked.description}</span></div>
            {(picked.kind === 'mod' || picked.kind === 'resourcepack') && (
              <>
                <div className="tool-row">
                  <label>Target instance</label>
                  <select className="tool-select" value={instanceId} onChange={(e) => setInstanceId(e.target.value)}>
                    {state.instances.map((i: Instance) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                </div>
                <div className="tool-actions">
                  <button onClick={dispatch}>Copy into instance</button>
                </div>
              </>
            )}
            {result && <div className="banner ok">{result}</div>}
          </>
        )}
      </div>
      <div className="tool-panel">
        <h3>Supported types</h3>
        <ul className="supported-list">
          <li><strong>.jar</strong> — Java mod → mods/</li>
          <li><strong>.zip</strong> — resource pack → resourcepacks/</li>
          <li><strong>.mcpack / .mcaddon</strong> — Bedrock add-on → Bedrock Add-ons / Inspector</li>
          <li><strong>.png</strong> — skin → Skins</li>
          <li><strong>.mcworld</strong> — world → Worlds</li>
          <li><strong>.mrpack</strong> — modpack → Modpacks</li>
        </ul>
      </div>
    </div>
  );
}
