import { useCallback, useEffect, useMemo, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

type PackKind = 'shader' | 'resource';

interface PackNeed {
  kind: PackKind;
  label: string;
  variants: string[][];
}

interface VisualPreset {
  id: string;
  name: string;
  note: string;
  shader: boolean;
  needs: PackNeed[];
  custom: boolean;
}

interface VisualInstance {
  id: string;
  name: string;
  renderer: string;
  shaderSupport: boolean;
  resourcePacks: string[];
  shaderPacks: string[];
  profile: string;
}

interface Store {
  presets: VisualPreset[];
  instances: VisualInstance[];
  customCount: number;
}

/** A need is met when one installed pack name contains every token of one variant. */
function needMatched(need: PackNeed, instance: VisualInstance): boolean {
  const pool = need.kind === 'shader' ? instance.shaderPacks : instance.resourcePacks;
  const names = pool.map((name) => name.toLowerCase());
  return need.variants.some((tokens) => names.some((name) => tokens.every((token) => name.includes(token))));
}

/** Visual Preset Manager: pack detection, missing pack states and per-instance presets. */
export function VisualPresetsView() {
  const { notify } = useApp();
  const [store, setStore] = useState<Store | null>(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState('');
  const [importText, setImportText] = useState('');

  const load = useCallback(async () => {
    try {
      const next = await call<Store>('studio:visuals-get');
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

  const rows = useMemo(() => {
    if (!store || !instance) return [];
    return store.presets.map((preset) => {
      const missing = preset.needs.filter((need) => !needMatched(need, instance));
      return { preset, missing, ready: missing.length === 0 };
    });
  }, [store, instance]);

  const applied = instance?.profile || '';

  const applyPreset = useCallback(
    async (preset: VisualPreset) => {
      if (!instance) return;
      setBusy(preset.id);
      try {
        const next = await call<Store>('studio:visuals-profile', instance.id, preset.id);
        setStore(next);
        notify('success', `${preset.name} saved for ${instance.name}`);
      } catch (err) {
        notify('error', (err as Error).message);
      } finally {
        setBusy('');
      }
    },
    [instance, notify]
  );

  const clearPreset = useCallback(async () => {
    if (!instance) return;
    setBusy('clear');
    try {
      const next = await call<Store>('studio:visuals-profile', instance.id, '');
      setStore(next);
      notify('success', 'Preset cleared for this instance');
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy('');
    }
  }, [instance, notify]);

  const copyExport = useCallback(async () => {
    try {
      const data = await call<{ json: string }>('studio:visuals-export');
      await navigator.clipboard.writeText(data.json);
      notify('success', 'Preset file copied to the clipboard');
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [notify]);

  const importPresets = useCallback(async () => {
    if (!importText.trim()) return;
    setBusy('import');
    try {
      const result = await call<{ store: Store; added: number; profiles: number }>(
        'studio:visuals-import',
        importText
      );
      setStore(result.store);
      setImportText('');
      notify('success', `Imported ${result.added} preset(s) and ${result.profiles} assignment(s)`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy('');
    }
  }, [importText, notify]);

  if (!store) {
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Visual Presets</h1>
            <p>Loading…</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page visuals-page">
      <div className="page-head">
        <div>
          <h1>Visual Presets</h1>
          <p>
            Pick a look for each instance. The launcher reads the packs that are installed and shows which ones a
            preset still needs.
          </p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" onClick={load}>
            <Icon.Refresh size={14} /> Recheck packs
          </button>
          <button className="ghost" onClick={copyExport}>
            <Icon.FileDoc size={14} /> Copy export
          </button>
        </div>
      </div>

      {store.instances.length === 0 ? (
        <section className="panel">
          <p className="muted">No instances yet. Create one on the Instances page, then pick a preset here.</p>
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
            <section className="panel vp-detect">
              <div className="panel-head">
                <h3>{instance.name}</h3>
                <span className={instance.shaderSupport ? 'vp-renderer ok' : 'vp-renderer'}>
                  {instance.renderer}
                </span>
              </div>
              <div className="vp-pools">
                <div>
                  <span className="vp-pool-head">Resource packs ({instance.resourcePacks.length})</span>
                  {instance.resourcePacks.length === 0 ? (
                    <span className="muted small">None installed</span>
                  ) : (
                    <div className="vp-chips">
                      {instance.resourcePacks.slice(0, 8).map((name) => (
                        <span className="vp-chip" key={name}>
                          {name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <span className="vp-pool-head">Shader packs ({instance.shaderPacks.length})</span>
                  {instance.shaderPacks.length === 0 ? (
                    <span className="muted small">None installed</span>
                  ) : (
                    <div className="vp-chips">
                      {instance.shaderPacks.slice(0, 8).map((name) => (
                        <span className="vp-chip" key={name}>
                          {name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="vp-applied">
                <span>
                  Applied:{' '}
                  <strong>{store.presets.find((preset) => preset.id === applied)?.name || 'no preset'}</strong>
                </span>
                {applied && (
                  <button className="ghost small" onClick={clearPreset} disabled={busy === 'clear'}>
                    Clear
                  </button>
                )}
              </div>
            </section>
          )}

          <div className="vp-grid">
            {rows.map(({ preset, missing, ready }) => {
              const on = preset.id === applied;
              const needsLoader = preset.shader && instance && !instance.shaderSupport;
              return (
                <article className={`vp-card ${on ? 'on' : ''}`} key={preset.id}>
                  <div className="vp-card-head">
                    <strong>{preset.name}</strong>
                    {on && (
                      <span className="vp-badge">
                        <Icon.Check size={11} /> Applied
                      </span>
                    )}
                    {preset.custom && <span className="vp-tag">Imported</span>}
                  </div>
                  <p>{preset.note}</p>
                  {preset.needs.length > 0 && (
                    <ul className="vp-needs">
                      {preset.needs.map((need) => {
                        const ok = !missing.includes(need);
                        return (
                          <li key={need.label} className={ok ? 'ok' : 'miss'}>
                            {ok ? <Icon.Check size={11} /> : <Icon.Warning size={11} />}
                            <span>
                              {need.label}
                              {ok ? '' : ' — not installed'}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {needsLoader && (
                    <p className="vp-warn">
                      This instance has no shader loader. Install Iris or use the Low-End preset.
                    </p>
                  )}
                  <button
                    className={on ? 'ghost small' : 'primary small'}
                    disabled={!ready || on || busy === preset.id}
                    onClick={() => applyPreset(preset)}
                    title={ready ? undefined : 'Install the missing packs first'}
                  >
                    {on ? 'Applied' : ready ? (busy === preset.id ? 'Saving…' : 'Apply') : 'Missing packs'}
                  </button>
                </article>
              );
            })}
          </div>
        </>
      )}

      <section className="panel vp-io">
        <div className="panel-head">
          <h3>Import presets</h3>
          <span className="muted">
            {store.customCount} imported preset{store.customCount === 1 ? '' : 's'}
          </span>
        </div>
        <p className="muted small">
          Paste a preset file. Imported presets appear in the grid with their own pack needs. Nothing is copied into
          the game.
        </p>
        <textarea
          value={importText}
          onChange={(event) => setImportText(event.target.value)}
          placeholder='{"presets":[{"name":"My look","needs":[{"kind":"shader","label":"Complementary","variants":[["complementary"]]}]}]}'
          spellCheck={false}
          rows={5}
        />
        <button className="primary small" onClick={importPresets} disabled={!importText.trim() || busy === 'import'}>
          {busy === 'import' ? 'Importing…' : 'Import'}
        </button>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>What a preset does</h3>
        </div>
        <p className="muted small">
          A preset records your choice for one instance and names the packs it needs. The launcher does not draw
          shaders or textures, and it does not enable packs inside the game. Install the named packs, then select
          them in the game's own pack lists. Presets with no packs, like Vanilla, work on any instance.
        </p>
      </section>
    </div>
  );
}
