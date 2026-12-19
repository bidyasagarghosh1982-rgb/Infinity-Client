import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import type { WorldSummary, Instance } from '../lib/types';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';

interface Row { instance: string; world: WorldSummary }

export function WorldStatsView() {
  const { state } = useApp();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const out: Row[] = [];
    for (const inst of state.instances) {
      try {
        const list = await call<WorldSummary[]>('worlds:list', inst.id);
        for (const w of list) out.push({ instance: inst.name, world: w });
      } catch { /* ignore */ }
    }
    setRows(out);
    setLoading(false);
  }, [state.instances]);

  useEffect(() => { void load(); }, [load]);

  const totals = rows.reduce((acc, r) => ({
    worlds: acc.worlds + 1,
    playTicks: acc.playTicks + r.world.stats.playTicks,
    deaths: acc.deaths + r.world.stats.deaths,
    mined: acc.mined + r.world.stats.blocksMined,
    size: acc.size + r.world.sizeBytes,
    players: acc.players + r.world.stats.players
  }), { worlds: 0, playTicks: 0, deaths: 0, mined: 0, size: 0, players: 0 });

  const sorted = [...rows].sort((a, b) => b.world.stats.playTicks - a.world.stats.playTicks);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>World Statistics</h1>
          <p>Play time, deaths and blocks mined across every world in every instance. Read from each world's stats files — no game launch needed.</p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" onClick={load} disabled={loading}>{loading ? 'Reading…' : 'Refresh'}</button>
        </div>
      </div>
      {loading && <Spinner />}
      <div className="tool-stats">
        <div className="tool-stat"><span>Worlds</span><strong>{totals.worlds}</strong><small>saved worlds</small></div>
        <div className="tool-stat"><span>Play time</span><strong>{(totals.playTicks / 20 / 3600).toFixed(1)} h</strong><small>total across worlds</small></div>
        <div className="tool-stat"><span>Deaths</span><strong>{totals.deaths.toLocaleString()}</strong><small>total</small></div>
        <div className="tool-stat"><span>Blocks mined</span><strong>{totals.mined.toLocaleString()}</strong><small>total</small></div>
        <div className="tool-stat"><span>Size</span><strong>{(totals.size / 1024 / 1024 / 1024).toFixed(2)} GB</strong><small>on disk</small></div>
        <div className="tool-stat"><span>Players tracked</span><strong>{totals.players}</strong><small>unique stat files</small></div>
      </div>
      <div className="tool-panel">
        <div className="table">
          <div className="table-head"><span>World</span><span>Instance</span><span>Play time</span><span>Deaths</span><span>Blocks mined</span><span>Size</span></div>
          {sorted.map((r) => (
            <div key={r.instance + r.world.name} className="table-row">
              <span>{r.world.levelName || r.world.name}</span>
              <span className="muted">{r.instance}</span>
              <span>{(r.world.stats.playTicks / 20 / 3600).toFixed(1)} h</span>
              <span>{r.world.stats.deaths}</span>
              <span>{r.world.stats.blocksMined.toLocaleString()}</span>
              <span>{(r.world.sizeBytes / 1024 / 1024).toFixed(0)} MB</span>
            </div>
          ))}
          {!loading && sorted.length === 0 && <div className="banner">No worlds found in any instance.</div>}
        </div>
      </div>
    </div>
  );
}
