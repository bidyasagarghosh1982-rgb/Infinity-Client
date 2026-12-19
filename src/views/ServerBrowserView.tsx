import { useCallback, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

export function ServerBrowserView() {
  const { state, notify } = useApp();
  const [publicIp, setPublicIp] = useState<string | null>(null);
  const [portCheck, setPortCheck] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const checkIp = useCallback(async () => {
    setBusy(true);
    try {
      const r = await call<any>('servers:public-ip');
      setPublicIp(r?.ip || null);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }, [notify]);

  const checkPort = useCallback(async () => {
    setBusy(true);
    try {
      const r = await call<any>('servers:port-check', { port: 25565 });
      setPortCheck(r);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }, [notify]);

  return (
    <div className="page serverbrowser">
      <header className="sb-hero">
        <span className="sb-mark">
          {/* A pixel server tower, drawn to match the in-game icons. */}
          <svg viewBox="0 0 64 64" role="img" aria-label="Server">
            <g stroke="#7c5cff" strokeWidth="2.4" fill="#211b34">
              <rect x="12" y="6" width="40" height="15" rx="2.5" />
              <rect x="12" y="24.5" width="40" height="15" rx="2.5" />
              <rect x="12" y="43" width="40" height="15" rx="2.5" />
            </g>
            <g fill="#8b7bb8">
              <rect x="18" y="12" width="16" height="3" />
              <rect x="18" y="30.5" width="16" height="3" />
              <rect x="18" y="49" width="16" height="3" />
            </g>
            <g fill="#46d68a">
              <rect x="42" y="11.5" width="5" height="5" />
              <rect x="42" y="30" width="5" height="5" />
              <rect x="42" y="48.5" width="5" height="5" />
            </g>
          </svg>
        </span>
        <div>
          <small>Your servers</small>
          <h1>Server Browser</h1>
          <p>Your saved servers plus network reachability checks.</p>
        </div>
      </header>

      <section className="panel">
        <div className="panel-head"><h3>Saved servers ({state.servers.length})</h3></div>
        {state.servers.length === 0 ? (
          <p className="muted">No servers yet. Create one from Servers.</p>
        ) : (
          <ul className="server-list sb-list">
            {state.servers.map((s) => (
              <li key={s.id} className="sb-row">
                <span className={`sb-dot ${s.running ? 'on' : ''}`} />
                <span className="sb-row-main">
                  <strong>{s.name}</strong>
                  <span className="muted">
                    {s.mcVersion} · {s.software} · {s.address || `localhost:${s.port}`}
                  </span>
                </span>
                <span className={`sb-state ${s.running ? 'on' : ''}`}>
                  {s.running ? 'Running' : 'Stopped'}
                </span>
                <span className="sb-players">
                  {s.players ?? 0}/{s.maxPlayers}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Network</h3></div>
        <div className="page-head-actions" style={{ gap: 8 }}>
          <button className="ghost" onClick={checkIp} disabled={busy}>Get public IP</button>
          <button className="ghost" onClick={checkPort} disabled={busy}>Check port 25565</button>
        </div>
        {publicIp && <p>Public IP: <strong>{publicIp}</strong></p>}
        {portCheck && (
          <div className="diag-grid">
            <div><span className="muted">Local</span><strong>{portCheck.local}</strong></div>
            <div><span className="muted">LAN</span><strong>{portCheck.lan}</strong></div>
            <div><span className="muted">Internet</span><strong>{portCheck.internet}</strong></div>
            <div><span className="muted">Summary</span><strong>{portCheck.summary}</strong></div>
          </div>
        )}
      </section>

      <p className="muted small">
        A public server-listing service (live player counts, motd, ping) requires an external
        backend or a third-party API; this page only shows your own servers and local checks.
      </p>
    </div>
  );
}