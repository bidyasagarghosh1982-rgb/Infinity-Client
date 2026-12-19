import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

type CheckState = 'ok' | 'warn' | 'fail';

interface FsrMode {
  id: string;
  name: string;
  scale: number;
  factor: number;
  note: string;
}

interface FsrSettings {
  enabled: boolean;
  mode: string;
  sharpness: number;
}

interface FsrCheck {
  id: string;
  label: string;
  state: CheckState;
  detail: string;
}

interface FsrInstance {
  id: string;
  name: string;
  mcVersion: string;
  loader: string;
  renderer: string;
  shaderSupport: boolean;
  shaderPacks: string[];
  modCount: number;
  settings: FsrSettings;
  checks: FsrCheck[];
}

interface Machine {
  platform: string;
  gpu: string;
  accelerated: boolean;
  weak: boolean;
  note: string;
}

interface Store {
  available: false;
  reason: string;
  modes: FsrMode[];
  instances: FsrInstance[];
  machine: Machine;
}

const SHARPNESS_PRESETS = [
  { id: 'soft', label: 'Soft', value: 0.1, note: 'A gentle RCAS pass. Fewer halos, softer edges.' },
  { id: 'balanced', label: 'Balanced', value: 0.3, note: 'A middle sharpness. The usual starting point.' },
  { id: 'crisp', label: 'Crisp', value: 0.6, note: 'Strong edge emphasis. Can show ringing on thin lines.' }
];

const OUTPUTS = [
  { id: '720p', label: '1280 × 720', width: 1280, height: 720 },
  { id: '1080p', label: '1920 × 1080', width: 1920, height: 1080 },
  { id: '1440p', label: '2560 × 1440', width: 2560, height: 1440 },
  { id: '4k', label: '3840 × 2160', width: 3840, height: 2160 }
];

const COMPARE_IMG =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e293b"/><stop offset="1" stop-color="#0f172a"/></linearGradient></defs>' +
      '<rect width="640" height="360" fill="url(#g)"/>' +
      '<g stroke="#7dd3fc" stroke-width="1" opacity=".5">' +
      Array.from({ length: 13 }, (_, i) => `<line x1="${i * 50}" y1="0" x2="${i * 50}" y2="360"/>`).join('') +
      Array.from({ length: 8 }, (_, i) => `<line x1="0" y1="${i * 45}" x2="640" y2="${i * 45}"/>`).join('') +
      '</g>' +
      '<g fill="#f8fafc" font-family="monospace" font-size="13">' +
      '<text x="24" y="40">FSR demo scene</text>' +
      '<text x="24" y="62" fill="#94a3b8" font-size="11">thin lines · small text · fine detail</text>' +
      '</g>' +
      '<g fill="none" stroke="#f472b6" stroke-width="1.5">' +
      '<circle cx="480" cy="180" r="60"/>' +
      '<circle cx="480" cy="180" r="30"/>' +
      '<line x1="420" y1="180" x2="540" y2="180"/>' +
      '<line x1="480" y1="120" x2="480" y2="240"/>' +
      '</g>' +
      '<g fill="#fbbf24">' +
      Array.from({ length: 40 }, (_, i) => `<rect x="${300 + (i % 8) * 18}" y="${220 + Math.floor(i / 8) * 18}" width="12" height="12" opacity="${0.4 + (i % 5) * 0.12}"/>`).join('') +
      '</g>' +
    '</svg>'
  );

const CHECK_ICON: Record<CheckState, ReactNode> = {
  ok: <Icon.Check size={12} />,
  warn: <Icon.Warning size={12} />,
  fail: <Icon.Warning size={12} />
};

/** FSR compatibility checker. The settings are stored for a future renderer integration. */
export function FsrView() {
  const { notify } = useApp();
  const [store, setStore] = useState<Store | null>(null);
  const [selected, setSelected] = useState('');
  const [draft, setDraft] = useState<FsrSettings>({ enabled: false, mode: 'quality', sharpness: 0.2 });
  const [output, setOutput] = useState('1080p');
  const [busy, setBusy] = useState(false);
  const [comparePos, setComparePos] = useState(50);

  const load = useCallback(async () => {
    try {
      const next = await call<Store>('studio:fsr-get');
      setStore(next);
      setSelected((prev) => (next.instances.some((row) => row.id === prev) ? prev : next.instances[0]?.id || ''));
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const instance = useMemo(
    () => store?.instances.find((row) => row.id === selected) || null,
    [store, selected]
  );

  useEffect(() => {
    if (instance) setDraft(instance.settings);
  }, [instance]);

  const mode = useMemo(
    () => store?.modes.find((row) => row.id === draft.mode) || store?.modes[0] || null,
    [store, draft.mode]
  );

  const target = OUTPUTS.find((row) => row.id === output) || OUTPUTS[1];

  const save = useCallback(async () => {
    if (!instance) return;
    setBusy(true);
    try {
      const next = await call<Store>('studio:fsr-save', instance.id, draft);
      setStore(next);
      notify('success', `FSR settings saved for ${instance.name}`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }, [instance, draft, notify]);

  if (!store) {
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <h1>FSR Upscaler</h1>
            <p>Loading…</p>
          </div>
        </div>
      </div>
    );
  }

  const failed = instance?.checks.filter((check) => check.state === 'fail').length ?? 0;
  const warned = instance?.checks.filter((check) => check.state === 'warn').length ?? 0;

  return (
    <div className="page visuals-page fsr-page">
      <div className="page-head">
        <div>
          <h1>FSR Upscaler</h1>
          <p>Check what this PC and this instance would need for an FSR upscale stage. Save the settings you want.</p>
        </div>
        <div className="page-head-actions">
          <span
            className={`fsr-status ${instance && draft.enabled ? 'armed' : ''}`}
            title="A saved choice only. This build has no upscale stage."
          >
            {instance ? (draft.enabled ? 'FSR on · saved only' : 'FSR off') : 'No instance'}
          </span>
          <button className="ghost" onClick={load}>
            <Icon.Refresh size={14} /> Recheck
          </button>
        </div>
      </div>

      <section className="panel fsr-verdict">
        <div className="fsr-verdict-head">
          <span className="fsr-pill blocked">Not available in this build</span>
          <strong>No frame, no upscale.</strong>
        </div>
        <p>{store.reason}</p>
      </section>

      {store.instances.length === 0 ? (
        <section className="panel">
          <p className="muted">No instances yet. Create one on the Instances page, then check it here.</p>
        </section>
      ) : (
        <>
          <div className="segmented vp-instances">
            {store.instances.map((row) => (
              <button
                key={row.id}
                className={row.id === selected ? 'active' : ''}
                onClick={() => setSelected(row.id)}
                title={row.name}
              >
                {row.name}
              </button>
            ))}
          </div>

          {instance && (
            <>
              <section className="panel fsr-check-panel">
                <div className="panel-head">
                  <h3>Compatibility check</h3>
                  <span className="muted">
                    {failed} blocker{failed === 1 ? '' : 's'}, {warned} warning{warned === 1 ? '' : 's'}
                  </span>
                </div>
                <ul className="fsr-checks">
                  {instance.checks.map((check) => (
                    <li key={check.id} className={`fsr-check ${check.state}`}>
                      <span className="fsr-check-icon">{CHECK_ICON[check.state]}</span>
                      <span className="fsr-check-body">
                        <strong>{check.label}</strong>
                        <span>{check.detail}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="fsr-machine">
                  <span>
                    <span className="vp-pool-head">This PC</span>
                    {store.machine.platform} · {store.machine.gpu}
                  </span>
                  <span className="muted small">{store.machine.note}</span>
                </div>
              </section>

              <section className="panel fsr-settings">
                <div className="panel-head">
                  <h3>Settings for {instance.name}</h3>
                  <span className="muted">{instance.mcVersion} · {instance.renderer}</span>
                </div>

                <label className="fsr-switch">
                  <input
                    type="checkbox"
                    checked={draft.enabled}
                    onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
                  />
                  <span>
                    Enable FSR for this instance
                    <em>Saved only. The game does not use it in this build.</em>
                  </span>
                </label>

                <div className="fsr-modes">
                  {store.modes.map((row) => (
                    <button
                      key={row.id}
                      className={row.id === draft.mode ? 'fsr-mode on' : 'fsr-mode'}
                      onClick={() => setDraft({ ...draft, mode: row.id })}
                    >
                      <strong>{row.name}</strong>
                      <span>{Math.round(row.scale * 100)}% render scale</span>
                      <small>{row.note}</small>
                    </button>
                  ))}
                </div>

                <div className="fsr-row">
                  <div className="fsr-field">
                    <span>Sharpness</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={Math.round(draft.sharpness * 100)}
                      onChange={(event) => setDraft({ ...draft, sharpness: Number(event.target.value) / 100 })}
                    />
                    <em>{Math.round(draft.sharpness * 100)}%</em>
                    <div className="fsr-sharp">
                      {SHARPNESS_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          className={Math.abs(draft.sharpness - preset.value) < 0.001 ? 'on' : ''}
                          onClick={() => setDraft({ ...draft, sharpness: preset.value })}
                          title={preset.note}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="fsr-field">
                    <span>Output resolution</span>
                    <select value={output} onChange={(event) => setOutput(event.target.value)}>
                      {OUTPUTS.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {mode && (
                  <div className="fsr-res">
                    <p className="muted small">
                      At {mode.name} the game would render {Math.round(mode.scale * 100)}% of each side, then
                      upscale ×{mode.factor} to {target.label}:
                    </p>
                    <div className="fsr-res-pixels">
                      <strong>
                        {Math.round(target.width * mode.scale)} × {Math.round(target.height * mode.scale)}
                      </strong>
                      <span className="muted small">
                        rendered · {target.width} × {target.height} shown
                      </span>
                    </div>
                    <p className="muted small">
                      This is arithmetic, not a measurement. The real cost and the real image depend on the renderer
                      pass, which does not exist yet.
                    </p>
                  </div>
                )}

                <div className="fsr-actions">
                  <button className="primary small" onClick={save} disabled={busy}>
                    {busy ? 'Saving…' : 'Save settings'}
                  </button>
                  <span className="muted small">Stored in the launcher only. No file in the instance folder changes.</span>
                </div>
              </section>
            </>
          )}
        </>
      )}

      <section className="panel fsr-compare-panel">
        <div className="panel-head">
          <h3>Image comparison (demo)</h3>
          <span className="muted">Drag the slider to compare a low-resolution upscale with the native image</span>
        </div>
        <div className="fsr-compare" aria-label="FSR image comparison">
          <img
            className="fsr-compare-img fsr-compare-before"
            src={COMPARE_IMG}
            alt="Low-resolution upscale, softened"
            draggable={false}
          />
          <img
            className="fsr-compare-img fsr-compare-after"
            src={COMPARE_IMG}
            alt="Native resolution, sharp"
            style={{ clipPath: `inset(0 0 0 ${comparePos}%)` }}
            draggable={false}
          />
          <div className="fsr-compare-divider" style={{ left: `${comparePos}%` }} />
          <span className="fsr-compare-label fsr-compare-label-left">Low-res upscale (soft)</span>
          <span className="fsr-compare-label fsr-compare-label-right">Native (sharp)</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={comparePos}
          onChange={(event) => setComparePos(Number(event.target.value))}
          className="fsr-compare-slider"
          aria-label="Comparison slider"
        />
        <p className="muted small" style={{ marginTop: 8 }}>
          The left image stands in for a frame rendered at a lower scale and then upscaled; it uses a blur so the
          softness is visible. The right image stands in for the native frame. This is a synthetic demo, not a
          measurement, and it makes no frame-rate claim.
        </p>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>What an FSR stage needs</h3>
        </div>
        <p className="muted small">
          An upscaler reads the finished low-resolution frame, runs a sharpening and scaling pass, and presents the
          larger image. On Java that stage must live inside the renderer, for example as a pass in Sodium or Iris.
          The launcher draws only its own window, so it cannot reach the game frame.
        </p>
        <p className="muted small">
          The planned pass needs OpenGL 2.1 or newer. The graphics driver reports its own version at run time, so the
          check above can only warn, not promise.
        </p>
        <p className="muted small">
          This page makes no frame-rate claim. A speed-up can only be shown by a measurement on your own PC, with the
          same world and settings before and after.
        </p>
      </section>
    </div>
  );
}
