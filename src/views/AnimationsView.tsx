import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';
import { SkinFigure3D } from '../components/SkinRender';
import { equippedCape, equippedLook } from '../lib/cosmetics';

interface AnimationSettings {
  enabled: boolean;
  preset: string;
  speed: number;
  blending: number;
  interpolation: boolean;
  firstPersonHands: boolean;
  thirdPersonBody: boolean;
  capeMotion: boolean;
  perEquipment: boolean;
  lowEnd: boolean;
  distance: number;
  profiles: Record<string, string>;
}

interface AnimationPreset {
  id: string;
  name: string;
  note: string;
  settings: Omit<AnimationSettings, 'enabled' | 'preset' | 'profiles'>;
}

interface InstanceRow {
  id: string;
  name: string;
  modInstalled: boolean;
  jar: string | null;
  preset: string;
}

interface Store {
  current: AnimationSettings;
  presets: AnimationPreset[];
  instances: InstanceRow[];
  modBuilt: boolean;
}

const VIEWS = [
  { id: 'front', label: 'Front', angle: -24 },
  { id: 'side', label: 'Side', angle: 64 },
  { id: 'back', label: 'Back', angle: 156 },
  { id: 'cape', label: 'Cape', angle: 200 }
];

/** Animation Engine: profiles, presets and honest mod detection. Launcher-side only. */
export function AnimationsView() {
  const { state, notify } = useApp();
  const [store, setStore] = useState<Store | null>(null);
  const [draft, setDraft] = useState<AnimationSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState('front');

  const load = useCallback(async () => {
    try {
      const next = await call<Store>('studio:animations-get');
      setStore(next);
      setDraft(next.current);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const patch = (next: Partial<AnimationSettings>) => setDraft((prev) => (prev ? { ...prev, ...next } : prev));

  const applyPreset = (preset: AnimationPreset) => {
    patch({ ...preset.settings, preset: preset.id });
  };

  const save = useCallback(async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const next = await call<Store>('studio:animations-save', draft);
      setStore(next);
      setDraft(next.current);
      notify('success', 'Animation profile saved');
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }, [draft, notify]);

  const assign = useCallback(
    async (instanceId: string, preset: string) => {
      try {
        const next = await call<Store>('studio:animations-profile', instanceId, preset);
        setStore(next);
        setDraft(next.current);
        notify('success', preset ? 'Instance profile set' : 'Instance uses the shared profile');
      } catch (err) {
        notify('error', (err as Error).message);
      }
    },
    [notify]
  );

  if (!draft) {
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Animation Engine</h1>
            <p>Loading…</p>
          </div>
        </div>
      </div>
    );
  }

  const account = state.accounts.find((entry) => entry.id === state.activeAccountId) || null;
  const angle = VIEWS.find((entry) => entry.id === view)?.angle ?? -24;
  const installed = store?.instances.filter((row) => row.modInstalled).length ?? 0;

  return (
    <div className="page animations-page">
      <div className="page-head">
        <div>
          <h1>Animation Engine</h1>
          <p>
            Save one animation profile per instance. The Infinity client mod reads it at launch; without the mod the
            game keeps its own animations.
          </p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" onClick={load}>
            <Icon.Refresh size={14} /> Recheck mods
          </button>
          <button className="primary" onClick={save} disabled={saving}>
            <Icon.Check size={14} /> {saving ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </div>

      <div className="studio-grid">
        <section className="panel">
          <div className="panel-head">
            <h3>Preview mannequin</h3>
            <span className="muted">
              {draft.enabled
                ? `Playing: ${store?.presets.find((p) => p.id === draft.preset)?.name || 'Custom'}`
                : 'Engine off'}
            </span>
          </div>
          <div className="anim-stage">
            <SkinFigure3D
              key={`${view}-${draft.preset}-${draft.enabled}`}
              skin={account?.localSkin || ''}
              cape={equippedCape(state.settings.cosmeticLoadout) || account?.localCape || ''}
              height={300}
              angle={angle}
              model={account?.localSkinModel}
              anim={draft.enabled ? (draft.preset === 'custom' ? 'smooth' : draft.preset) : null}
              cosmetics={equippedLook(state.settings.cosmeticLoadout)}
            />
          </div>
          <div className="segmented anim-views">
            {VIEWS.map((entry) => (
              <button key={entry.id} className={view === entry.id ? 'active' : ''} onClick={() => setView(entry.id)}>
                {entry.label}
              </button>
            ))}
          </div>
          <label className="toggle">
            <input type="checkbox" checked={draft.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
            <div>
              <strong>Animation engine</strong>
              <span>Off leaves every game animation untouched.</span>
            </div>
          </label>
          <p className="muted small">
            Pick a preset and the mannequin plays its limb motion. The game reads the same preset from the client
            mod on its next start.
          </p>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h3>Presets</h3>
            <span className="muted">{draft.preset === 'custom' ? 'Custom' : 'Preset applied'}</span>
          </div>
          <div className="anim-presets">
            {store?.presets.map((preset) => (
              <button
                key={preset.id}
                className={`anim-preset ${draft.preset === preset.id ? 'on' : ''}`}
                onClick={() => applyPreset(preset)}
                aria-pressed={draft.preset === preset.id}
              >
                <strong>{preset.name}</strong>
                <span>{preset.note}</span>
              </button>
            ))}
          </div>

          <div className="appearance-row">
            <span>Speed</span>
            <div className="appearance-range">
              <input
                type="range"
                min={50}
                max={200}
                value={draft.speed}
                onChange={(e) => patch({ speed: Number(e.target.value), preset: 'custom' })}
              />
              <b>{draft.speed}%</b>
            </div>
          </div>
          <div className="appearance-row">
            <span>Blending</span>
            <div className="appearance-range">
              <input
                type="range"
                min={0}
                max={100}
                value={draft.blending}
                onChange={(e) => patch({ blending: Number(e.target.value), preset: 'custom' })}
              />
              <b>{draft.blending}%</b>
            </div>
          </div>
          <div className="appearance-row">
            <span>Distance</span>
            <div className="appearance-range">
              <input
                type="range"
                min={4}
                max={64}
                value={draft.distance}
                onChange={(e) => patch({ distance: Number(e.target.value), preset: 'custom' })}
              />
              <b>{draft.distance} blocks</b>
            </div>
          </div>

          <div className="anim-toggles">
            <label className="toggle">
              <input
                type="checkbox"
                checked={draft.interpolation}
                onChange={(e) => patch({ interpolation: e.target.checked, preset: 'custom' })}
              />
              <div>
                <strong>Smooth transitions</strong>
                <span>Interpolate between animation states instead of cutting.</span>
              </div>
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={draft.firstPersonHands}
                onChange={(e) => patch({ firstPersonHands: e.target.checked, preset: 'custom' })}
              />
              <div>
                <strong>First-person hands</strong>
                <span>Hand and item motion in first person.</span>
              </div>
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={draft.thirdPersonBody}
                onChange={(e) => patch({ thirdPersonBody: e.target.checked, preset: 'custom' })}
              />
              <div>
                <strong>Third-person body</strong>
                <span>Walk, run, sneak and jump poses on your model.</span>
              </div>
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={draft.capeMotion}
                onChange={(e) => patch({ capeMotion: e.target.checked, preset: 'custom' })}
              />
              <div>
                <strong>Cape motion</strong>
                <span>Cape follows movement and wind.</span>
              </div>
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={draft.perEquipment}
                onChange={(e) => patch({ perEquipment: e.target.checked, preset: 'custom' })}
              />
              <div>
                <strong>Per-equipment animations</strong>
                <span>Separate poses for sword, bow, shield and tools.</span>
              </div>
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={draft.lowEnd}
                onChange={(e) => patch({ lowEnd: e.target.checked, preset: 'custom' })}
              />
              <div>
                <strong>Low-end mode</strong>
                <span>Skips blending and keeps animation work small.</span>
              </div>
            </label>
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h3>Per-instance profiles</h3>
          <span className="muted">
            {store?.instances.length ?? 0} instances · mod found in {installed}
          </span>
        </div>
        {!store || store.instances.length === 0 ? (
          <p className="muted">No instances yet. Create one on the Instances page.</p>
        ) : (
          <div className="anim-instances">
            {store.instances.map((row) => (
              <div className="anim-instance" key={row.id}>
                <span className="anim-instance-name">
                  <strong>{row.name}</strong>
                  <span className={row.modInstalled ? 'anim-mod on' : 'anim-mod'}>
                    {row.modInstalled ? `Mod found: ${row.jar}` : 'Infinity mod not in this instance'}
                  </span>
                </span>
                <select
                  value={row.preset}
                  onChange={(e) => assign(row.id, e.target.value)}
                  aria-label={`Animation profile for ${row.name}`}
                >
                  <option value="">Shared profile</option>
                  {store.presets.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}
        <p className="muted small">
          {store?.modBuilt
            ? 'The client mod jar is present in at least one instance. The mod applies these values on its next start.'
            : 'No Infinity client mod jar was found in any instance. These settings are stored, but the game will not use them until the mod is installed.'}
        </p>
      </section>
    </div>
  );
}
