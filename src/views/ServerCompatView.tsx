import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';

interface CompatCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

interface CompatReport {
  id: string;
  name: string;
  checkedAt: number;
  motd: string;
  address: string;
  checks: CompatCheck[];
  summary: string;
}

const EMPTY: CompatReport = {
  id: '',
  name: '',
  checkedAt: 0,
  motd: '',
  address: '',
  checks: [],
  summary: ''
};

function timeAgo(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

export function ServerCompatView() {
  const { state, notify, busy } = useApp();
  const [report, setReport] = useState<CompatReport>(EMPTY);
  const [checking, setChecking] = useState(false);

  const selectServer = useCallback(async (id: string) => {
    setChecking(true);
    try {
      const next = await call<CompatReport>('server-compat:report', { id });
      if (next) setReport(next);
      else notify('error', 'That server is not in the list');
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setChecking(false);
    }
  }, [notify]);

  useEffect(() => {
    const first = state.servers.find((s) => s.id === report.id) ?? state.servers[0];
    if (first) selectServer(first.id);
  }, [state.servers, report.id, selectServer]);

  const checkedAt = report.checkedAt ? timeAgo(report.checkedAt) : '';
  const passed = report.checks.filter((c) => c.ok).length;
  const total = report.checks.length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Server Compatibility Check</h1>
          <p className="muted">
            Reads the server entries this launcher already knows about and compares them against
            the current Java instance, the active account and the local network. Live server
            verification runs in the desktop app; this panel surfaces the checks that can be made
            from launcher state alone.
          </p>
        </div>
        {state.servers.length === 0 && (
          <span className="pill warn">No servers yet</span>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <h3><Icon.Server size={15} /> Servers on this launcher</h3>
          <span className="muted">{state.servers.length} server{state.servers.length === 1 ? '' : 's'}</span>
        </div>
        <div className="server-pick">
          {state.servers.length === 0 ? (
            <p className="muted">No servers yet. Create one from Servers to check it here.</p>
          ) : (
            <div className="server-pick-grid">
              {state.servers.map((server) => (
                <button
                  key={server.id}
                  className={`server-pick-row ${report.id === server.id ? 'active' : ''}`}
                  disabled={checking}
                  onClick={() => selectServer(server.id)}
                >
                  <div className="server-pick-main">
                    <strong>{server.name}</strong>
                    <span className="muted">{server.software || '—'} · {server.mcVersion}</span>
                  </div>
                  <div className="server-pick-meta">
                    <span>{server.address}</span>
                    <span className="muted">{server.onlineMode ? 'online-mode' : 'offline-mode'}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {report.id && (
        <>
          <section className="panel">
            <div className="panel-head">
              <h3><Icon.Radar size={15} /> {report.name}</h3>
              <span className="muted">Checked {checkedAt}</span>
            </div>
            <div className="compat-hero">
              <div className="compat-summary">
                <span className={`compat-pill ${passed === total ? 'ok' : 'warn'}`}>
                  {passed === total ? 'Looks compatible' : `${total - passed} check(s) to review`}
                </span>
                <p>{report.summary}</p>
              </div>
              <div className="compat-facts">
                <div className="dash-tile">
                  <span>Address</span>
                  <strong>{report.address}</strong>
                </div>
                <div className="dash-tile">
                  <span>MOTD</span>
                  <strong>{report.motd || '—'}</strong>
                </div>
                <div className="dash-tile">
                  <span>Checks</span>
                  <strong>{passed}/{total}</strong>
                </div>
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h3>Compatibility checks</h3></div>
            <div className="compat-list">
              {report.checks.map((check) => (
                <div key={check.id} className={`compat-row ${check.ok ? 'ok' : 'warn'}`}>
                  <div className="compat-icon">
                    {check.ok ? <Icon.Check size={16} /> : <Icon.Warning size={16} />}
                  </div>
                  <div className="compat-body">
                    <strong>{check.label}</strong>
                    <span>{check.detail}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h3>What this panel can and cannot do</h3></div>
            <div className="compat-notes">
              <p>
                This check is honest about its limits. It compares the server entry against launcher
                state — the active Java instance, the signed-in account and the port the server was
                given — and it does not open a socket to the server.
              </p>
              <p>
                Real reachability, version negotiation and Mojang auth are verified by the desktop
                app when it launches or joins. The rows above are the checks that are useful before
                you start the game.
              </p>
            </div>
          </section>
        </>
      )}

      {report.id === '' && state.servers.length > 0 && (
        <div className="loading-block">
          <Icon.Radar size={16} />
          <span>Picking the first server…</span>
        </div>
      )}
    </div>
  );
}
