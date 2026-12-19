import { useCallback, useEffect, useRef, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

type Shape = 'cross' | 'dot' | 'circle' | 'square' | 't';

interface Settings {
  enabled: boolean;
  shape: Shape;
  size: number;
  thickness: number;
  gap: number;
  opacity: number;
  color: string;
  color2: string;
  gradient: boolean;
  outline: boolean;
  outlineColor: string;
  dot: boolean;
  dynamic: boolean;
  pulse: boolean;
}

interface Preset {
  id: string;
  name: string;
  settings: Settings;
}

interface Store {
  current: Settings;
  presets: Preset[];
}

const SHAPES: { id: Shape; label: string }[] = [
  { id: 'cross', label: 'Cross' },
  { id: 'dot', label: 'Dot' },
  { id: 'circle', label: 'Circle' },
  { id: 'square', label: 'Square' },
  { id: 't', label: 'T' }
];

function rgba(hex: string, alpha: number): string {
  const value = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

/** Draws the crosshair over a small mock scene, at the same pixel size the game uses. */
function draw(canvas: HTMLCanvasElement | null, s: Settings) {
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 300;
  const h = canvas.clientHeight || 170;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Mock scene: sky, ground and two blocks, so the crosshair is judged against real colours.
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#1b2740');
  sky.addColorStop(0.62, '#2c3f5c');
  sky.addColorStop(0.63, '#2a3a2c');
  sky.addColorStop(1, '#1a2419');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fillRect(w * 0.16, h * 0.42, 34, 34);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(w * 0.7, h * 0.5, 46, 46);

  const cx = Math.round(w / 2);
  const cy = Math.round(h / 2);
  const alpha = s.opacity / 100;
  const main = s.gradient ? ctx.createLinearGradient(cx - s.size, cy, cx + s.size, cy) : null;
  if (main) {
    main.addColorStop(0, rgba(s.color, alpha));
    main.addColorStop(1, rgba(s.color2, alpha));
  }
  const fill = main || rgba(s.color, alpha);
  const edge = rgba(s.outlineColor, alpha);
  const t = s.thickness;
  const gap = s.gap;
  const size = s.size;

  const box = (x: number, y: number, bw: number, bh: number) => {
    if (s.outline) {
      ctx.fillStyle = edge;
      ctx.fillRect(x - 1, y - 1, bw + 2, bh + 2);
    }
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, bw, bh);
  };

  if (s.shape === 'cross' || s.shape === 't') {
    box(cx - gap - size, cy - Math.floor(t / 2), size, t);
    box(cx + gap, cy - Math.floor(t / 2), size, t);
    box(cx - Math.floor(t / 2), cy - gap - size, t, size);
    if (s.shape === 'cross') box(cx - Math.floor(t / 2), cy + gap, t, size);
  } else if (s.shape === 'dot') {
    box(cx - t, cy - t, t * 2, t * 2);
  } else if (s.shape === 'circle') {
    ctx.beginPath();
    ctx.arc(cx, cy, size, 0, Math.PI * 2);
    ctx.lineWidth = t;
    ctx.strokeStyle = fill;
    if (s.outline) {
      ctx.lineWidth = t + 2;
      ctx.strokeStyle = edge;
      ctx.stroke();
      ctx.lineWidth = t;
      ctx.strokeStyle = fill;
    }
    ctx.stroke();
  } else if (s.shape === 'square') {
    const side = size * 2;
    if (s.outline) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = t + 2;
      ctx.strokeRect(cx - size, cy - size, side, side);
    }
    ctx.strokeStyle = fill;
    ctx.lineWidth = t;
    ctx.strokeRect(cx - size, cy - size, side, side);
  }

  if (s.dot && s.shape !== 'dot') box(cx - 1, cy - 1, 2, 2);
}

/** Crosshair Studio: shape, size, colour and presets, with a live preview. */
export function CrosshairView() {
  const { notify } = useApp();
  const [store, setStore] = useState<Store | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [presetName, setPresetName] = useState('');
  const [importText, setImportText] = useState('');
  const [saving, setSaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await call<Store>('studio:crosshair-get');
      setStore(next);
      setDraft(next.current);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (draft) draw(canvasRef.current, draft);
  }, [draft]);

  const patch = (next: Partial<Settings>) => setDraft((prev) => (prev ? { ...prev, ...next } : prev));

  const save = useCallback(async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const next = await call<Store>('studio:crosshair-save', draft);
      setStore(next);
      setDraft(next.current);
      notify('success', 'Crosshair saved');
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }, [draft, notify]);

  const preset = useCallback(
    async (action: 'save' | 'apply' | 'delete', payload: { name?: string; id?: string }) => {
      try {
        const next = await call<Store>('studio:crosshair-preset', action, payload);
        setStore(next);
        setDraft(next.current);
        if (action === 'save') setPresetName('');
      } catch (err) {
        notify('error', (err as Error).message);
      }
    },
    [notify]
  );

  const copyJson = useCallback(async () => {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(draft, null, 2));
      notify('success', 'Crosshair JSON copied');
    } catch {
      notify('error', 'Clipboard is not available');
    }
  }, [draft, notify]);

  const importJson = useCallback(() => {
    try {
      const parsed = JSON.parse(importText);
      if (!parsed || typeof parsed !== 'object') throw new Error('Not a crosshair object');
      setDraft((prev) => ({ ...(prev as Settings), ...parsed }));
      setImportText('');
      notify('success', 'Imported. Press Save to keep it.');
    } catch (err) {
      notify('error', `Import failed: ${(err as Error).message}`);
    }
  }, [importText, notify]);

  if (!draft) {
    return (
      <div className="page">
        <div className="page-head"><div><h1>Crosshair Studio</h1><p>Loading…</p></div></div>
      </div>
    );
  }

  return (
    <div className="page crosshair-studio">
      <div className="page-head">
        <div>
          <h1>Crosshair Studio</h1>
          <p>Shape, size and colour with a live preview. The client mod draws it from the saved config on the next launch.</p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" onClick={copyJson}>Copy JSON</button>
          <button className="primary" onClick={save} disabled={saving}>
            <Icon.Check size={14} /> {saving ? 'Saving…' : 'Save crosshair'}
          </button>
        </div>
      </div>

      <div className="studio-grid">
        <section className="panel">
          <div className="panel-head"><h3>Preview</h3><span className="muted">Actual pixel size</span></div>
          <canvas ref={canvasRef} className="crosshair-preview" aria-label="Crosshair preview" />
          <label className="toggle">
            <input type="checkbox" checked={draft.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
            <div>
              <strong>Custom crosshair</strong>
              <span>Off keeps the vanilla crosshair.</span>
            </div>
          </label>
          <div className="appearance-row">
            <span>Shape</span>
            <div className="segmented">
              {SHAPES.map((shape) => (
                <button
                  key={shape.id}
                  className={draft.shape === shape.id ? 'active' : ''}
                  onClick={() => patch({ shape: shape.id })}
                >
                  {shape.label}
                </button>
              ))}
            </div>
          </div>
          <div className="appearance-row">
            <span>Size</span>
            <div className="appearance-range">
              <input type="range" min={2} max={24} value={draft.size} onChange={(e) => patch({ size: Number(e.target.value) })} />
              <b>{draft.size}px</b>
            </div>
          </div>
          <div className="appearance-row">
            <span>Thickness</span>
            <div className="appearance-range">
              <input type="range" min={1} max={6} value={draft.thickness} onChange={(e) => patch({ thickness: Number(e.target.value) })} />
              <b>{draft.thickness}px</b>
            </div>
          </div>
          <div className="appearance-row">
            <span>Gap</span>
            <div className="appearance-range">
              <input type="range" min={0} max={12} value={draft.gap} onChange={(e) => patch({ gap: Number(e.target.value) })} />
              <b>{draft.gap}px</b>
            </div>
          </div>
          <div className="appearance-row">
            <span>Opacity</span>
            <div className="appearance-range">
              <input type="range" min={20} max={100} value={draft.opacity} onChange={(e) => patch({ opacity: Number(e.target.value) })} />
              <b>{draft.opacity}%</b>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head"><h3>Colour</h3></div>
          <div className="colour-row">
            <span>Main</span>
            <input type="color" value={draft.color} onChange={(e) => patch({ color: e.target.value })} aria-label="Crosshair colour" />
            <code>{draft.color}</code>
          </div>
          <label className="toggle">
            <input type="checkbox" checked={draft.gradient} onChange={(e) => patch({ gradient: e.target.checked })} />
            <div>
              <strong>Gradient</strong>
              <span>Blend from the main colour to a second one.</span>
            </div>
          </label>
          {draft.gradient && (
            <div className="colour-row">
              <span>Second</span>
              <input type="color" value={draft.color2} onChange={(e) => patch({ color2: e.target.value })} aria-label="Second colour" />
              <code>{draft.color2}</code>
            </div>
          )}
          <label className="toggle">
            <input type="checkbox" checked={draft.outline} onChange={(e) => patch({ outline: e.target.checked })} />
            <div>
              <strong>Outline</strong>
              <span>A dark edge keeps the crosshair visible on bright blocks.</span>
            </div>
          </label>
          {draft.outline && (
            <div className="colour-row">
              <span>Outline</span>
              <input type="color" value={draft.outlineColor} onChange={(e) => patch({ outlineColor: e.target.value })} aria-label="Outline colour" />
              <code>{draft.outlineColor}</code>
            </div>
          )}
          <label className="toggle">
            <input type="checkbox" checked={draft.dot} onChange={(e) => patch({ dot: e.target.checked })} />
            <div>
              <strong>Centre dot</strong>
              <span>Adds a small dot in the middle.</span>
            </div>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={draft.dynamic} onChange={(e) => patch({ dynamic: e.target.checked })} />
            <div>
              <strong>Dynamic gap</strong>
              <span>Widens while you attack. Drawn by the client mod.</span>
            </div>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={draft.pulse} onChange={(e) => patch({ pulse: e.target.checked })} />
            <div>
              <strong>Pulse</strong>
              <span>Gentle fade in and out. Drawn by the client mod.</span>
            </div>
          </label>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head"><h3>Presets</h3><span className="muted">{store?.presets.length ?? 0} saved</span></div>
        <div className="perf-save">
          <input value={presetName} onChange={(e) => setPresetName(e.target.value)} placeholder="Preset name" aria-label="Preset name" />
          <button className="primary" onClick={() => preset('save', { name: presetName || 'Preset' })}>
            <Icon.Plus size={14} /> Save preset
          </button>
        </div>
        {store && store.presets.length > 0 ? (
          <div className="preset-list">
            {store.presets.map((entry) => (
              <div className="preset-row" key={entry.id}>
                <span>{entry.name}</span>
                <span className="muted">{entry.settings.shape} · {entry.settings.size}px · {entry.settings.color}</span>
                <button className="ghost small" onClick={() => preset('apply', { id: entry.id })}>Apply</button>
                <button className="icon-btn" title="Delete preset" onClick={() => preset('delete', { id: entry.id })}>
                  <Icon.Trash size={13} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No presets yet. Tune the crosshair, then save it under a name.</p>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Import</h3></div>
        <p className="muted">Paste a crosshair JSON from a friend or a backup, then press Import and Save.</p>
        <textarea
          className="studio-import"
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder='{"shape":"cross","size":8,...}'
          rows={4}
        />
        <div className="perf-save">
          <button className="ghost" onClick={importJson} disabled={!importText.trim()}>Import JSON</button>
        </div>
      </section>
    </div>
  );
}
