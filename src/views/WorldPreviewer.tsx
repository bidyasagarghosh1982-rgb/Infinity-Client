import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import type { WorldSummary, Instance } from '../lib/types';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';

export function WorldPreviewerView() {
  const { state, notify } = useApp();
  const [instanceId, setInstanceId] = useState(state.instances[0]?.id ?? '');
  const [worlds, setWorlds] = useState<WorldSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!instanceId) return;
    setLoading(true);
    try {
      const list = await call<WorldSummary[]>('worlds:list', instanceId);
      setWorlds(list);
      setSelected(list[0]?.name ?? null);
    } catch (e) { notify('error', (e as Error).message); }
    finally { setLoading(false); }
  }, [instanceId, notify]);

  useEffect(() => { void load(); }, [load]);

  const current = worlds.find((w) => w.name === selected) ?? null;

  return (
    <div className="page world-page">
      <div className="page-head">
        <div>
          <h1>World Previewer</h1>
          <p>Inspect a world's seed, difficulty, spawn, version and play time before you open it. Nothing is loaded into the game.</p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" onClick={load} disabled={loading}>{loading ? 'Reading…' : 'Refresh'}</button>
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
      <div className="world-layout">
        <div className="world-list">
          {worlds.map((w) => (
            <button key={w.name} className={`world-card ${selected === w.name ? 'selected' : ''}`} onClick={() => setSelected(w.name)}>
              {w.iconDataUrl ? <img className="world-icon" src={w.iconDataUrl} alt="" /> : <div className="world-icon placeholder"><Icon.Cube /></div>}
              <div className="world-card-body">
                <strong>{w.levelName || w.name}</strong>
                <span>{w.gameType} · {w.difficulty}{w.hardcore ? ' · Hardcore' : ''}</span>
                <span className="muted">{w.version || 'unknown version'} · {(w.sizeBytes / 1024 / 1024).toFixed(1)} MB</span>
              </div>
            </button>
          ))}
          {!loading && worlds.length === 0 && <div className="banner">No worlds in this instance's saves folder.</div>}
        </div>
        {current && (
          <div className="world-detail">
            <div className="tool-panel">
              <h3>{current.levelName || current.name}</h3>
              <div className="kv"><span>Seed</span><code>{current.seed || '—'}</code><button className="ghost small" onClick={() => navigator.clipboard?.writeText(current.seed)}>Copy</button></div>
              <div className="kv"><span>Difficulty</span><span>{current.difficulty}{current.hardcore ? ' (Hardcore)' : ''}</span></div>
              <div className="kv"><span>Game mode</span><span>{current.gameType}{current.cheats ? ' · cheats on' : ''}</span></div>
              <div className="kv"><span>Version</span><span>{current.version || '—'}</span></div>
              <div className="kv"><span>Day</span><span>{current.day}</span></div>
              <div className="kv"><span>Spawn</span><span>{current.spawn ? `${current.spawn.x}, ${current.spawn.y}, ${current.spawn.z}` : '—'}</span></div>
              <div className="kv"><span>Last played</span><span>{current.lastPlayed ? new Date(current.lastPlayed).toLocaleString() : 'never'}</span></div>
              <div className="kv"><span>Size</span><span>{(current.sizeBytes / 1024 / 1024).toFixed(1)} MB</span></div>
              <div className="kv"><span>Players</span><span>{current.stats.players}</span></div>
              <div className="kv"><span>Play time</span><span>{(current.stats.playTicks / 20 / 3600).toFixed(1)} h</span></div>
              <div className="kv"><span>Deaths</span><span>{current.stats.deaths}</span></div>
              <div className="kv"><span>Blocks mined</span><span>{current.stats.blocksMined.toLocaleString()}</span></div>
              <div className="tool-actions">
                <button className="ghost" onClick={() => call('worlds:open-folder', current.dir)}>Open folder</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
