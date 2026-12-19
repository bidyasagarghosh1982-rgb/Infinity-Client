import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

interface PowerPlan {
  guid: string;
  name: string;
}

interface OptimizerScan {
  cpu: string;
  cores: number;
  threads: number;
  ramTotalMb: number;
  ramFreeMb: number;
  gpu: string;
  os: string;
  powerPlan: PowerPlan;
  temp: { path: string; files: number; bytes: number };
  gameDirSizeMb: number;
  admin: boolean;
  scannedAt: number;
}

interface OptimizeAction {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

interface OptimizeResult {
  actions: OptimizeAction[];
  freedBytes: number;
  plan: PowerPlan;
  finishedAt: number;
}

const RECOMMENDATIONS: { key: string; title: string; body: string }[] = [
  {
    key: 'startup',
    title: 'Trim startup apps',
    body: 'Disable launchers and overlays you do not need. Frees RAM and CPU before the game starts.'
  },
  {
    key: 'graphics',
    title: 'Set Minecraft to High performance',
    body: 'Windows Settings → Display → Graphics: set javaw.exe to High performance, even on integrated graphics.'
  },
  {
    key: 'storage',
    title: 'Turn on Storage Sense',
    body: 'Automatically clears temp files and old Windows updates so the disk stays fast.'
  },
  {
    key: 'update',
    title: 'Install pending Windows updates',
    body: 'Intel HD 2500 drivers ship through Windows Update; newer builds fix stutter on 3rd-gen Core.'
  }
];

function mb(bytes: number): string {
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function gb(value: number): string {
  return `${(value / 1024).toFixed(1)} GB`;
}

const JAVA_PRESETS: { id: 'balanced' | 'lowend' | 'high'; label: string; note: string; args: string }[] = [
  {
    id: 'balanced',
    label: 'Balanced',
    note: 'G1 collector with a 50 ms pause target. A safe default for most PCs.',
    args: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=50'
  },
  {
    id: 'lowend',
    label: 'Low-end',
    note: 'Smaller G1 regions for a 4 GB machine with fewer cores.',
    args: '-XX:+UseG1GC -XX:MaxGCPauseMillis=50 -XX:G1HeapRegionSize=8M -XX:+DisableExplicitGC'
  },
  {
    id: 'high',
    label: 'High memory',
    note: 'More young-generation space for 8 GB and up. Use it only with 6 GB heap or more.',
    args: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=40 -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1ReservePercent=20'
  }
];

export function OptimizerView() {
  const { state, notify } = useApp();
  const [javaPreset, setJavaPreset] = useState<'balanced' | 'lowend' | 'high'>('balanced');
  const [system, setSystem] = useState<OptimizerScan | null>(null);
  const [result, setResult] = useState<OptimizeResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const next = await call<OptimizerScan>('optimizer:scan');
    setSystem(next);
  }, []);

  useEffect(() => {
    refresh().catch((err) => notify('error', (err as Error).message));
  }, [refresh, notify]);

  const optimize = useCallback(async () => {
    setBusy('Optimizing Windows');
    try {
      const next = await call<OptimizeResult>('optimizer:run');
      setResult(next);
      await refresh();
      const freed = next.freedBytes > 0 ? ` · ${mb(next.freedBytes)} freed` : '';
      notify('success', `Optimization finished${freed}`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(null);
    }
  }, [notify, refresh]);

  const restore = useCallback(async () => {
    setBusy('Restoring power plan');
    try {
      const next = await call<OptimizeResult>('optimizer:restore');
      setResult(next);
      await refresh();
      notify('info', 'Previous power plan restored');
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(null);
    }
  }, [notify, refresh]);

  const openSettings = useCallback((page: string) => {
    call('optimizer:open-settings', page).catch(() => notify('error', 'Could not open Windows Settings'));
  }, [notify]);

  const ramFreePct = system ? Math.round((system.ramFreeMb / system.ramTotalMb) * 100) : 0;

  return (
    <div className="page optimizer">
      <div className="page-head">
        <div>
          <h1>PC Optimizer</h1>
          <p>Safe, reversible tuning for this PC. Built for low-end machines, no registry edits.</p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" disabled={!!busy} onClick={() => refresh()}>
            <Icon.Refresh size={14} /> Scan again
          </button>
          <button className="primary" disabled={!!busy} onClick={optimize}>
            <Icon.Bolt size={14} /> {busy || 'Optimize now'}
          </button>
        </div>
      </div>

      <div className="opt-grid">
        <section className="panel opt-card">
          <div className="panel-head"><h3>CPU</h3><Icon.Chip size={16} /></div>
          <strong className="opt-big">{system?.cpu || 'Scanning…'}</strong>
          <span className="opt-muted">{system ? `${system.cores} threads · ${system.os}` : ' '}</span>
        </section>

        <section className="panel opt-card">
          <div className="panel-head"><h3>Memory</h3><Icon.Layers size={16} /></div>
          <strong className="opt-big">{system ? `${gb(system.ramFreeMb)} free` : '—'}</strong>
          <span className="opt-muted">{system ? `${gb(system.ramTotalMb)} installed · ${ramFreePct}% free` : ' '}</span>
          <div className="opt-bar"><span style={{ width: `${ramFreePct}%` }} /></div>
        </section>

        <section className="panel opt-card">
          <div className="panel-head"><h3>Graphics</h3><Icon.Cube size={16} /></div>
          <strong className="opt-big">{system?.gpu || '—'}</strong>
          <span className="opt-muted">
            {system?.gpu?.toLowerCase().includes('intel')
              ? 'Integrated graphics — keep render distance low and particles minimal'
              : 'Dedicated GPU detected — High settings are realistic'}
          </span>
        </section>

        <section className="panel opt-card">
          <div className="panel-head"><h3>Power plan</h3><Icon.Gear size={16} /></div>
          <strong className="opt-big">{system?.powerPlan.name || '—'}</strong>
          <span className="opt-muted">
            {system?.powerPlan.name?.toLowerCase().includes('high')
              ? 'Performance plan already active'
              : 'Switch to High performance to stop CPU down-clocking'}
          </span>
          <button className="ghost small" onClick={() => openSettings('power')}>Open Windows power settings</button>
        </section>
      </div>

      <section className="panel opt-actions">
        <div className="panel-head">
          <h3>One-click optimization</h3>
          <span className="muted">Only these two changes are made</span>
        </div>
        <div className="opt-row">
          <Icon.Check size={16} />
          <div>
            <strong>High performance power plan</strong>
            <span>Stops Windows from down-clocking the CPU during gameplay. Reversible with Restore.</span>
          </div>
        </div>
        <div className="opt-row">
          <Icon.Check size={16} />
          <div>
            <strong>Clean temporary files</strong>
            <span>
              Removes files in the Windows temp folder older than 24 hours.
              {system ? ` ${system.temp.files} files · ${mb(system.temp.bytes)} right now.` : ''}
            </span>
          </div>
        </div>
        <div className="opt-row">
          <Icon.Check size={16} />
          <div>
            <strong>Minecraft instance size</strong>
            <span>{system ? `${system.gameDirSizeMb} MB in .minecraft` : '—'} · delete old worlds from Instances</span>
          </div>
        </div>
        <div className="opt-actions-foot">
          <button className="ghost" disabled={!!busy} onClick={restore}>Restore previous power plan</button>
          {!system?.admin && <span className="opt-note">Not elevated: power-plan changes may be refused by Windows.</span>}
        </div>
        {result && (
          <div className="opt-results">
            {result.actions.map((action) => (
              <div key={action.id} className={`opt-result ${action.ok ? 'ok' : 'warn'}`}>
                <strong>{action.ok ? '✓' : '!'} {action.label}</strong>
                <span>{action.detail}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel opt-java">
        <div className="panel-head">
          <h3>Java arguments</h3>
          <span className="muted">Saved as the launcher-wide default</span>
        </div>
        <div className="segmented" style={{ marginBottom: 10 }}>
          {JAVA_PRESETS.map((preset) => (
            <button
              key={preset.id}
              className={javaPreset === preset.id ? 'active' : ''}
              onClick={() => setJavaPreset(preset.id)}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <p className="muted">
          {JAVA_PRESETS.find((p) => p.id === javaPreset)?.note} These flags change garbage collection only.
          They do not promise more FPS. The launcher already sets the heap from each instance's memory.
        </p>
        <code className="opt-code">
          {JAVA_PRESETS.find((p) => p.id === javaPreset)?.args}
        </code>
        <div className="opt-actions-foot">
          <button
            className="primary"
            onClick={async () => {
              const args = JAVA_PRESETS.find((p) => p.id === javaPreset)?.args || '';
              try {
                await call('settings:update', { jvmArgs: args });
                notify('success', 'Java arguments saved');
              } catch (err) {
                notify('error', (err as Error).message);
              }
            }}
          >
            <Icon.Check size={14} /> Apply to settings
          </button>
          <button
            className="ghost"
            onClick={() => {
              const args = JAVA_PRESETS.find((p) => p.id === javaPreset)?.args || '';
              navigator.clipboard?.writeText(args).then(
                () => notify('info', 'Arguments copied'),
                () => notify('error', 'Could not copy')
              );
            }}
          >
            Copy
          </button>
          <span className="opt-note">
            Current: {String(state.settings.jvmArgs || '').slice(0, 48) || 'none'} · heap {state.settings.memoryMb} MB
          </span>
        </div>
      </section>

      <section className="panel opt-reco">
        <div className="panel-head"><h3>Recommendations</h3><span className="muted">Opens Windows Settings</span></div>
        {RECOMMENDATIONS.map((item) => (
          <button key={item.key} className="opt-reco-row" onClick={() => openSettings(item.key)}>
            <div>
              <strong>{item.title}</strong>
              <span>{item.body}</span>
            </div>
            <Icon.Chevron size={14} />
          </button>
        ))}
      </section>

      <p className="opt-disclaimer">
        The optimizer never edits the registry, disables services, kills processes or changes startup apps.
        Those are listed as recommendations so you stay in control. Temp cleanup skips files in use.
      </p>
    </div>
  );
}
