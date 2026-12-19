import { useCallback, useEffect, useRef, useState } from 'react';
import { call, isDesktop } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

interface Sample {
  at: string;
  cpuPercent: number;
  cores: number;
  ramTotalMb: number;
  ramFreeMb: number;
  ramUsedMb: number;
  ramUsedPct: number;
  launcherCpuPercent: number;
  launcherMemMb: number;
  launcherProcesses: number;
  uptimeSec: number;
}

interface Snapshot {
  id: string;
  at: string;
  label: string;
  cpuAvg: number;
  cpuPeak: number;
  ramUsedPctAvg: number;
  ramUsedMbAvg: number;
  launcherCpuAvg: number;
  launcherMemMbAvg: number;
  cores: number;
  ramTotalMb: number;
  seconds: number;
}

interface BootRun {
  at: string;
  appReadyMs: number | null;
  windowShownMs: number | null;
  rendererReadyMs: number | null;
  uiReadyMs: number | null;
  lowMemory: boolean;
}

interface MeasureResult {
  seconds: number;
  cpuAvg: number;
  cpuPeak: number;
  ramUsedPctAvg: number;
  ramUsedMbAvg: number;
  launcherCpuAvg: number;
  launcherMemMbAvg: number;
  cores: number;
  ramTotalMb: number;
}

const WINDOW = 120;
const MEASURE_SECONDS = 10;

function timeOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function drawChart(canvas: HTMLCanvasElement | null, samples: Sample[]) {
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth || 640;
  const height = canvas.clientHeight || 150;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const styles = getComputedStyle(document.documentElement);
  const accent = styles.getPropertyValue('--accent').trim() || '#8b5cf6';
  const accent2 = styles.getPropertyValue('--accent-2').trim() || '#22d3ee';
  const grid = styles.getPropertyValue('--border').trim() || 'rgba(255,255,255,0.12)';

  // 0/25/50/75/100 % guide lines.
  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  for (let pct = 0; pct <= 100; pct += 25) {
    const y = height - (pct / 100) * (height - 8) - 4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  if (samples.length < 2) return;

  const line = (pick: (s: Sample) => number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    samples.forEach((sample, index) => {
      const x = (index / (WINDOW - 1)) * width;
      const y = height - (Math.min(100, Math.max(0, pick(sample))) / 100) * (height - 8) - 4;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  };
  line((s) => s.cpuPercent, accent);
  line((s) => s.ramUsedPct, accent2);
}

/** Performance Lab: live measured CPU/RAM, launcher boot timings and saved comparisons. */
export function PerformanceView() {
  const { setPage, notify } = useApp();
  const [samples, setSamples] = useState<Sample[]>([]);
  const [latest, setLatest] = useState<Sample | null>(null);
  const [boots, setBoots] = useState<BootRun[]>([]);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [measuring, setMeasuring] = useState(false);
  const [result, setResult] = useState<MeasureResult | null>(null);
  const [label, setLabel] = useState('');
  const [budget, setBudget] = useState<any>(null);
  const [sys, setSys] = useState<any>(null);
  const [java, setJava] = useState<any>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadStatic = useCallback(async () => {
    try {
      const [sys, j, b, s] = await Promise.all([
        call<any>('system:info').catch(() => null),
        call<any>('java:check').catch(() => null),
        call<BootRun[]>('perf:boots').catch(() => []),
        call<Snapshot[]>('perf:snapshots').catch(() => [])
      ]);
      setBudget(sys?.memory || null);
      setSys(sys);
      setJava(j);
      setBoots(Array.isArray(b) ? b : []);
      setSnapshots(Array.isArray(s) ? s : []);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [notify]);

  useEffect(() => {
    loadStatic();
  }, [loadStatic]);

  // One real sample each second while this page is open.
  useEffect(() => {
    if (!isDesktop) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const sample = await call<Sample>('perf:sample');
        if (cancelled || !sample || typeof sample.cpuPercent !== 'number') return;
        setLatest(sample);
        setSamples((prev) => [...prev, sample].slice(-WINDOW));
      } catch {
        // The monitor is read-only: a failed sample just leaves the last one on screen.
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    drawChart(canvasRef.current, samples);
  }, [samples]);

  const measure = useCallback(async () => {
    if (!isDesktop) return;
    setMeasuring(true);
    setResult(null);
    const run: Sample[] = [];
    const started = Date.now();
    try {
      while (Date.now() - started < MEASURE_SECONDS * 1000) {
        const sample = await call<Sample>('perf:sample');
        if (sample && typeof sample.cpuPercent === 'number') run.push(sample);
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      const count = Math.max(1, run.length);
      const sum = (pick: (s: Sample) => number) => run.reduce((acc, s) => acc + pick(s), 0);
      setResult({
        seconds: Math.round((Date.now() - started) / 1000),
        cpuAvg: Math.round((sum((s) => s.cpuPercent) / count) * 10) / 10,
        cpuPeak: Math.round(Math.max(0, ...run.map((s) => s.cpuPercent)) * 10) / 10,
        ramUsedPctAvg: Math.round((sum((s) => s.ramUsedPct) / count) * 10) / 10,
        ramUsedMbAvg: Math.round(sum((s) => s.ramUsedMb) / count),
        launcherCpuAvg: Math.round((sum((s) => s.launcherCpuPercent) / count) * 10) / 10,
        launcherMemMbAvg: Math.round(sum((s) => s.launcherMemMb) / count),
        cores: run[run.length - 1]?.cores || 0,
        ramTotalMb: run[run.length - 1]?.ramTotalMb || 0
      });
      setLabel(`Lab run ${new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setMeasuring(false);
    }
  }, [notify]);

  const saveResult = useCallback(async () => {
    if (!result) return;
    try {
      const list = await call<Snapshot[]>('perf:save-snapshot', { ...result, label: label || 'Measurement' });
      setSnapshots(Array.isArray(list) ? list : []);
      setResult(null);
      notify('success', 'Measurement saved');
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [result, label, notify]);

  const removeSnapshot = useCallback(
    async (id: string) => {
      try {
        const list = await call<Snapshot[]>('perf:delete-snapshot', id);
        setSnapshots(Array.isArray(list) ? list : []);
      } catch (err) {
        notify('error', (err as Error).message);
      }
    },
    [notify]
  );

  // Launcher memory over the samples on screen. This is a trend, not a leak verdict: it only
  // reports what the samples show while this page is open.
  const memTrend = samples.length
    ? {
        min: Math.min(...samples.map((s) => s.launcherMemMb)),
        max: Math.max(...samples.map((s) => s.launcherMemMb)),
        last: samples[samples.length - 1].launcherMemMb,
        rising: samples.length >= 30 && samples[samples.length - 1].launcherMemMb - samples[0].launcherMemMb > 40
      }
    : null;

  // Start-up summary from the timing lines main.ts writes. A real average of real starts.
  const bootReady = boots.map((run) => run.appReadyMs).filter((v): v is number => typeof v === 'number');
  const bootSummary = bootReady.length
    ? {
        avg: Math.round(bootReady.reduce((a, b) => a + b, 0) / bootReady.length),
        slowest: Math.max(...bootReady),
        count: bootReady.length
      }
    : null;

  const readyToWindow = (run: BootRun) =>
    run.windowShownMs !== null && run.appReadyMs !== null ? Math.max(0, run.windowShownMs - run.appReadyMs) : null;

  return (
    <div className="page performance">
      <div className="page-head">
        <div>
          <h1>Performance Lab</h1>
          <p>Measured on this PC: CPU, memory, launcher footprint and start-up time. No FPS promises.</p>
        </div>
        <div className="page-head-actions">
          <button className="primary" onClick={measure} disabled={measuring || !isDesktop}>
            <Icon.Bolt size={14} /> {measuring ? `Measuring ${MEASURE_SECONDS}s…` : `Measure ${MEASURE_SECONDS}s`}
          </button>
          <button className="ghost" onClick={() => setPage('optimizer')}>
            PC Optimizer
          </button>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h3>Live monitor</h3>
          <span className="muted">1 sample each second · last {WINDOW} s</span>
        </div>
        <div className="perf-live">
          <canvas ref={canvasRef} className="perf-chart" aria-label="CPU and memory chart" />
          <div className="perf-legend">
            <span><i style={{ background: 'var(--accent)' }} /> CPU {latest ? `${latest.cpuPercent}%` : '—'}</span>
            <span><i style={{ background: 'var(--accent-2)' }} /> RAM {latest ? `${latest.ramUsedPct}%` : '—'}</span>
          </div>
          <div className="diag-grid">
            <div><span className="muted">CPU</span><strong>{latest ? `${latest.cpuPercent}%` : '—'}</strong></div>
            <div><span className="muted">RAM used</span><strong>{latest ? `${(latest.ramUsedMb / 1024).toFixed(1)} / ${(latest.ramTotalMb / 1024).toFixed(1)} GB` : '—'}</strong></div>
            <div><span className="muted">Launcher CPU</span><strong>{latest ? `${latest.launcherCpuPercent}%` : '—'}</strong></div>
            <div><span className="muted">Launcher RAM</span><strong>{latest ? `${latest.launcherMemMb} MB` : '—'}</strong></div>
            <div><span className="muted">Launcher processes</span><strong>{latest?.launcherProcesses ?? '—'}</strong></div>
            <div><span className="muted">Cores</span><strong>{latest?.cores ?? '—'}</strong></div>
            <div>
              <span className="muted">GPU</span>
              <strong title={sys?.gpu?.description || ''}>
                {sys?.gpu?.description ? String(sys.gpu.description).slice(0, 42) : '—'}
              </strong>
            </div>
            <div>
              <span className="muted">Hardware acceleration</span>
              <strong>{sys?.gpu ? (sys.gpu.hasAcceleration ? 'On' : 'Off (software)') : '—'}</strong>
            </div>
          </div>
          {memTrend && (
            <p className="muted small">
              Launcher memory over the last {samples.length} samples: {memTrend.min}–{memTrend.max} MB, now{' '}
              {memTrend.last} MB. {memTrend.rising ? 'It is rising while this page is open.' : 'It is stable.'}
            </p>
          )}
          {!isDesktop && <p className="muted">Live numbers need the desktop app. The browser preview cannot read them.</p>}
        </div>
      </section>

      {result && (
        <section className="panel perf-result">
          <div className="panel-head">
            <h3>Measurement result</h3>
            <span className="muted">{result.seconds}s · {result.cores} cores · {(result.ramTotalMb / 1024).toFixed(1)} GB RAM</span>
          </div>
          <div className="diag-grid">
            <div><span className="muted">CPU average</span><strong>{result.cpuAvg}%</strong></div>
            <div><span className="muted">CPU peak</span><strong>{result.cpuPeak}%</strong></div>
            <div><span className="muted">RAM average</span><strong>{result.ramUsedPctAvg}% ({(result.ramUsedMbAvg / 1024).toFixed(1)} GB)</strong></div>
            <div><span className="muted">Launcher CPU average</span><strong>{result.launcherCpuAvg}%</strong></div>
            <div><span className="muted">Launcher RAM average</span><strong>{result.launcherMemMbAvg} MB</strong></div>
          </div>
          <div className="perf-save">
            <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Name this measurement" aria-label="Measurement name" />
            <button className="primary" onClick={saveResult}>
              <Icon.Check size={14} /> Save to history
            </button>
            <button className="ghost" onClick={() => setResult(null)}>
              Discard
            </button>
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <h3>Start-up timings</h3>
          <span className="muted">
            {bootSummary
              ? `Average ready ${bootSummary.avg} ms over ${bootSummary.count} starts · slowest ${bootSummary.slowest} ms`
              : 'Written by the launcher at each start'}
          </span>
        </div>
        {boots.length === 0 ? (
          <p className="muted">No timing log yet. Start the launcher once more, then return here.</p>
        ) : (
          <div className="perf-table">
            <div className="perf-thead">
              <span>Start</span><span>App ready</span><span>Window shown</span><span>Renderer</span><span>UI ready</span><span>Mode</span>
            </div>
            {boots.map((run) => (
              <div className="perf-row" key={`${run.at}-${run.appReadyMs}`}>
                <span>{timeOf(run.at)}</span>
                <span>{run.appReadyMs !== null ? `${run.appReadyMs} ms` : '—'}</span>
                <span>{run.windowShownMs !== null ? `${run.windowShownMs} ms` : '—'}</span>
                <span>{run.rendererReadyMs !== null ? `${run.rendererReadyMs} ms` : '—'}</span>
                <span>{run.uiReadyMs !== null ? `${run.uiReadyMs} ms` : '—'}</span>
                <span>{run.lowMemory ? 'Low memory' : 'Normal'}</span>
              </div>
            ))}
            <p className="muted perf-footnote">
              App ready → window shown is the real wait before you see anything. Renderer and UI ready follow it.
            </p>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Measurement history</h3>
          <span className="muted">{snapshots.length} saved</span>
        </div>
        {snapshots.length === 0 ? (
          <p className="muted">No saved measurements. Use Measure {MEASURE_SECONDS}s, then Save to history.</p>
        ) : (
          <div className="perf-table perf-history">
            <div className="perf-thead">
              <span>Label</span><span>When</span><span>CPU avg / peak</span><span>RAM avg</span><span>Launcher</span><span>Change</span><span />
            </div>
            {snapshots.map((entry, index) => {
              const older = snapshots[index + 1];
              const cpuDelta = older ? Math.round((entry.cpuAvg - older.cpuAvg) * 10) / 10 : null;
              const ramDelta = older ? Math.round((entry.ramUsedPctAvg - older.ramUsedPctAvg) * 10) / 10 : null;
              return (
                <div className="perf-row" key={entry.id}>
                  <span title={entry.label}>{entry.label}</span>
                  <span>{timeOf(entry.at)}</span>
                  <span>{entry.cpuAvg}% / {entry.cpuPeak}%</span>
                  <span>{entry.ramUsedPctAvg}% ({(entry.ramUsedMbAvg / 1024).toFixed(1)} GB)</span>
                  <span>{entry.launcherCpuAvg}% · {entry.launcherMemMbAvg} MB</span>
                  <span className={cpuDelta === null ? 'muted' : cpuDelta <= 0 ? 'ok' : 'warn'}>
                    {cpuDelta === null ? 'first' : `${cpuDelta > 0 ? '+' : ''}${cpuDelta}% CPU, ${ramDelta! > 0 ? '+' : ''}${ramDelta}% RAM`}
                  </span>
                  <button className="icon-btn" title="Delete" onClick={() => removeSnapshot(entry.id)}>
                    <Icon.Close size={13} />
                  </button>
                </div>
              );
            })}
            <p className="muted perf-footnote">
              Change compares each run with the older one below it. A lower number is less load, not a proven FPS gain.
            </p>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Memory budget</h3></div>
        {budget ? (
          <div className="diag-grid">
            <div><span className="muted">Installed</span><strong>{(budget.totalMb / 1024).toFixed(1)} GB</strong></div>
            <div><span className="muted">Free</span><strong>{(budget.freeMb / 1024).toFixed(1)} GB</strong></div>
            <div><span className="muted">Max heap</span><strong>{budget.maxMb} MB</strong></div>
            <div><span className="muted">Recommended</span><strong>{budget.recommendedMb} MB</strong></div>
            <div><span className="muted">Reserve</span><strong>{budget.reserveMb} MB</strong></div>
          </div>
        ) : (
          <p className="muted">Loading… (memory budget is computed in the desktop app)</p>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Java</h3></div>
        {java ? (
          <div className="diag-grid">
            <div><span className="muted">Status</span><strong className={java.ok ? 'ok' : 'err'}>{java.ok ? 'OK' : 'Missing'}</strong></div>
            <div><span className="muted">Major</span><strong>{java.major}</strong></div>
            <div><span className="muted">Path</span><strong>{java.path}</strong></div>
          </div>
        ) : (
          <p className="muted">Loading…</p>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>What these numbers mean</h3></div>
        <ul className="bullet-list">
          <li>CPU and memory are read from Windows. Launcher figures come from Chromium's own process metrics.</li>
          <li>Start-up timings come from the launcher's real log, not from a model or an estimate.</li>
          <li>In-game FPS and frame time are not visible to the launcher. The Infinity client HUD shows them inside Minecraft.</li>
          <li>Saving a measurement records load, not a promise. A lower load can still mean the same FPS.</li>
          <li>Use Sodium/Lithium/Ferrite and a sensible render distance for real gains, then measure again.</li>
        </ul>
      </section>
    </div>
  );
}
