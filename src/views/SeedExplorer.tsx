import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import type { SeedNote, Instance, WorldSummary } from '../lib/types';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';

export function SeedExplorerView() {
  const { state, notify } = useApp();
  const [seeds, setSeeds] = useState<SeedNote[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ seed: '', label: '', notes: '', tags: '', instanceId: state.instances[0]?.id ?? '' });
  const [worlds, setWorlds] = useState<WorldSummary[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try { setSeeds(await call<SeedNote[]>('seeds:list')); }
    catch (e) { notify('error', (e as Error).message); }
    finally { setLoading(false); }
  }, [notify]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!form.instanceId) return;
    call<WorldSummary[]>('worlds:list', form.instanceId).then(setWorlds).catch(() => setWorlds([]));
  }, [form.instanceId]);

  const save = async () => {
    if (!form.seed.trim()) { notify('error', 'Seed is required'); return; }
    try {
      await call('seeds:save', { seed: form.seed.trim(), label: form.label.trim() || form.seed.trim(), notes: form.notes, tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean), instanceId: form.instanceId });
      setForm({ seed: '', label: '', notes: '', tags: '', instanceId: form.instanceId });
      await load();
      notify('success', 'Seed saved');
    } catch (e) { notify('error', (e as Error).message); }
  };

  const remove = async (id: string) => {
    try { await call('seeds:delete', id); await load(); }
    catch (e) { notify('error', (e as Error).message); }
  };

  const importWorld = (w: WorldSummary) => {
    setForm((f) => ({ ...f, seed: w.seed, label: w.levelName || w.name, notes: `Imported from ${w.levelName || w.name} (${w.gameType}, ${w.difficulty})`, instanceId: form.instanceId }));
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Seed Explorer</h1>
          <p>A notebook for world seeds: label them, tag them, and keep notes. Seeds are stored in the launcher data folder, not in any instance.</p>
        </div>
      </div>
      <div className="tool-panel">
        <h3>New seed</h3>
        <div className="tool-row">
          <label>Instance (for import)</label>
          <select className="tool-select" value={form.instanceId} onChange={(e) => setForm({ ...form, instanceId: e.target.value })}>
            {state.instances.map((i: Instance) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        </div>
        {worlds.length > 0 && (
          <div className="tool-row">
            <label>Import from world</label>
            <select className="tool-select" onChange={(e) => { const w = worlds.find((x) => x.name === e.target.value); if (w) importWorld(w); }}>
              <option value="">— pick a world —</option>
              {worlds.map((w) => <option key={w.name} value={w.name}>{w.levelName || w.name} ({w.seed})</option>)}
            </select>
          </div>
        )}
        <div className="tool-row"><label>Seed</label><input className="tool-input" value={form.seed} onChange={(e) => setForm({ ...form, seed: e.target.value })} placeholder="123456789" /></div>
        <div className="tool-row"><label>Label</label><input className="tool-input" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="My survival world" /></div>
        <div className="tool-row"><label>Tags</label><input className="tool-input" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="survival, 1.21, hardcore" /></div>
        <div className="tool-row"><label>Notes</label><textarea className="tool-input" rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Spawn near a village, village seed, ..." /></div>
        <div className="tool-actions"><button onClick={save}>Save seed</button></div>
      </div>
      {loading && <Spinner />}
      <div className="seed-list">
        {seeds.map((s) => (
          <div key={s.id} className="tool-panel">
            <div className="seed-head">
              <strong>{s.label}</strong>
              <code>{s.seed}</code>
              <button className="ghost small" onClick={() => remove(s.id)}>Delete</button>
            </div>
            {s.tags.length > 0 && <div className="mod-chips">{s.tags.map((t) => <span key={t} className="mod-chip">{t}</span>)}</div>}
            {s.notes && <p className="muted seed-notes">{s.notes}</p>}
            <div className="muted small">{new Date(s.updatedAt).toLocaleString()}{s.worldName ? ` · from ${s.worldName}` : ''}</div>
          </div>
        ))}
        {!loading && seeds.length === 0 && <div className="banner">No saved seeds yet.</div>}
      </div>
    </div>
  );
}
