import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

interface JavaInfo { ok: boolean; path: string; major: number; raw: string }
interface Runtime { kind: string; label: string; available: boolean; command: string; version: string }

export function DiagnosticsView() {
  const { notify } = useApp();
  const [system, setSystem] = useState<any>(null);
  const [java, setJava] = useState<JavaInfo | null>(null);
  const [runtimes, setRuntimes] = useState<Runtime[]>([]);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const [sys, j, rt] = await Promise.all([
        call<any>('system:info').catch(() => null),
        call<JavaInfo>('java:check').catch(() => null),
        call<Runtime[]>('runtimes:check').catch(() => [])
      ]);
      setSystem(sys);
      setJava(j);
      setRuntimes(rt || []);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }, [notify]);

  useEffect(() => { refresh(); }, [refresh]);

  return (
    <div className="page diagnostics">
      <div className="page-head">
        <div>
          <h1>Diagnostics</h1>
          <p>System, Java and runtime health. Read-only checks; nothing is changed.</p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" onClick={refresh} disabled={busy}>
            <Icon.Refresh size={14} /> {busy ? 'Checking…' : 'Re-check'}
          </button>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head"><h3>System</h3></div>
        {system ? (
          <div className="diag-grid">
            <div><span className="muted">Platform</span><strong>{system.platform} / {system.arch}</strong></div>
            <div><span className="muted">Release</span><strong>{system.release}</strong></div>
            <div><span className="muted">CPU</span><strong>{system.cpuModel} ({system.cpuCores} cores)</strong></div>
            <div><span className="muted">RAM</span><strong>{system.memory?.totalGb} GB total · {system.memory?.freeGb} GB free</strong></div>
            <div><span className="muted">GPU</span><strong>{system.gpu?.description}</strong></div>
            <div><span className="muted">LAN IP</span><strong>{system.lanIp}</strong></div>
            <div><span className="muted">Bedrock</span><strong>{system.bedrock?.installed ? 'Installed' : 'Not found'}</strong></div>
          </div>
        ) : (
          <p className="muted">Loading…</p>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Java</h3></div>
        {java ? (
          <div className="diag-grid">
            <div><span className="muted">Status</span><strong className={java.ok ? 'ok' : 'err'}>{java.ok ? 'OK' : 'Missing'}</strong></div>
            <div><span className="muted">Path</span><strong>{java.path}</strong></div>
            <div><span className="muted">Major</span><strong>{java.major}</strong></div>
            <div><span className="muted">Raw</span><strong>{java.raw}</strong></div>
          </div>
        ) : (
          <p className="muted">Loading…</p>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Runtimes</h3></div>
        {runtimes.length === 0 ? (
          <p className="muted">No runtime data.</p>
        ) : (
          <div className="diag-grid">
            {runtimes.map((r) => (
              <div key={r.kind}>
                <span className="muted">{r.label}</span>
                <strong className={r.available ? 'ok' : 'err'}>
                  {r.available ? `${r.version} (${r.command})` : 'Not available'}
                </strong>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}