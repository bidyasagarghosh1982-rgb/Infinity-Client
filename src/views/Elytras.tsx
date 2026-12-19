import { useMemo, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';
import { ElytraWings } from '../components/CosmeticRender';
import { ELYTRA_DESIGNS, ensureElytraSheet, elytraDesignTexture } from '../lib/elytra';
import { useLibraryTextures, withPictures } from '../lib/texture-cache';
import type { TextureEntry } from '../lib/types';

/**
 * Custom elytras — cosmetic only. Nothing here touches gameplay, hitboxes or flight: the only
 * thing that changes is a wing texture.
 *
 * Java: "Apply" writes a real resource pack into the chosen instance (textures/entity/elytra.png),
 * which is the supported way to reskin worn elytras. Bedrock has no launcher-writable equivalent,
 * so the apply action is disabled there rather than pretending it worked.
 */

interface Selection {
  id: string | null;
  name: string;
  dataUrl: string;
  builtIn: boolean;
  libraryId?: string;
}

interface InstallResult {
  path: string;
  packName: string;
  instanceName: string;
}

function cleanError(err: unknown): string {
  return (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, '');
}

export function ElytrasView() {
  const { state, run, notify } = useApp();
  const textures = useLibraryTextures(state.skins, state.capes, state.elytras);
  const libraryElytras = withPictures(state.elytras, textures.elytras);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [instanceId, setInstanceId] = useState(state.selectedInstanceId || state.instances[0]?.id || '');
  const [installed, setInstalled] = useState<InstallResult | null>(null);
  const [busy, setBusy] = useState(false);

  const javaInstances = useMemo(
    () => state.instances.filter((instance) => instance.instanceType !== 'bedrock'),
    [state.instances]
  );
  const instance = javaInstances.find((entry) => entry.id === instanceId) || javaInstances[0] || null;

  const designs = useMemo(
    () =>
      ELYTRA_DESIGNS.map((design) => ({
        id: `design-${design.id}`,
        name: design.name,
        blurb: design.blurb,
        dataUrl: elytraDesignTexture(design),
        builtIn: true
      })),
    []
  );

  const importTexture = async () => {
    try {
      const file = await call<{ name: string; dataUrl: string } | null>('skins:import', 'elytra');
      if (!file) return;
      const sheet = await ensureElytraSheet(file.dataUrl);
      const entry: TextureEntry = {
        id: `elytra-${Date.now()}`,
        name: file.name,
        kind: 'elytra',
        dataUrl: sheet,
        source: 'Local'
      };
      const saved = await run('Importing elytra texture', () => call<TextureEntry>('skins:save', entry));
      if (saved) {
        setSelected({ id: saved.id, name: saved.name, dataUrl: saved.dataUrl, builtIn: false, libraryId: saved.id });
        notify('success', `${saved.name} added to your elytras`);
      }
    } catch (err) {
      notify('error', cleanError(err));
    }
  };

  const applyDesign = async () => {
    if (!selected) return;
    if (!instance) {
      notify('error', 'Create a Java instance first — elytras install into its resourcepacks folder');
      return;
    }
    setBusy(true);
    try {
      const result = await call<InstallResult>('cosmetics:elytra-apply', {
        instanceId: instance.id,
        id: selected.libraryId ?? null,
        name: selected.name,
        dataUrl: selected.dataUrl
      });
      setInstalled(result);
      notify('success', `Resource pack written to ${result.instanceName}`);
    } catch (err) {
      notify('error', cleanError(err));
    } finally {
      setBusy(false);
    }
  };

  const resetDesign = async () => {
    if (!instance) {
      notify('error', 'Pick an instance first');
      return;
    }
    setBusy(true);
    try {
      const result = await call<{ removed: number; instanceName: string }>('cosmetics:elytra-reset', {
        instanceId: instance.id
      });
      setInstalled(null);
      notify('success', result.removed > 0 ? `Removed ${result.removed} elytra pack(s) from ${result.instanceName}` : `No Infinity elytra packs in ${result.instanceName}`);
    } catch (err) {
      notify('error', cleanError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Custom elytras</h1>
          <p className="muted">Wing textures only — cosmetic, never gameplay. Preview any design, then install it into an instance.</p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" onClick={importTexture}>
            <Icon.Plus size={16} /> Import texture
          </button>
        </div>
      </div>

      <div className="cos-layout">
        <aside className="cos-stage-card">
          <div className="elytra-stage">
            {selected ? (
              <ElytraWings src={selected.dataUrl} height={196} />
            ) : (
              <div className="skin-missing">
                <Icon.Cube size={32} />
                <strong>No elytra selected</strong>
                <span>Pick a design below to preview its wings.</span>
              </div>
            )}
          </div>

          <div className="cos-stage-meta">
            <div className="skin-name">
              <div>
                <strong>{selected?.name || 'None'}</strong>
                <span>{selected ? (selected.builtIn ? 'Infinity design' : 'Imported texture') : 'Preview only'}</span>
              </div>
            </div>
            {selected && state.activeElytraId && state.activeElytraId === selected.id && <span className="cos-badge ok">Installed</span>}
          </div>

          <div className="cos-field">
            <span className="cos-label">Install into</span>
            {javaInstances.length === 0 ? (
              <p className="cos-note">
                No Java instance yet. Create one under Instances — a resource pack needs a game folder.
              </p>
            ) : (
              <label className="search">
                <Icon.Layers size={15} />
                <select value={instance?.id || ''} onChange={(e) => setInstanceId(e.target.value)}>
                  {javaInstances.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name} · {entry.loader} {entry.mcVersion}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="cos-stage-actions">
            <button className="primary" onClick={applyDesign} disabled={!selected || !instance || busy}>
              {busy ? <Spinner size={13} /> : <Icon.Download size={14} />} Apply resource pack
            </button>
            <button className="ghost small" onClick={resetDesign} disabled={!instance || busy}>
              <Icon.Refresh size={13} /> Reset to vanilla
            </button>
          </div>

          {installed && (
            <p className="cos-note mono-break">
              Pack written: <code>{installed.packName}</code> — enable it in Minecraft under Options → Resource Packs.
            </p>
          )}

          <p className="cos-note">
            <strong>Java:</strong> the pack replaces the worn elytra texture, so it shows while flying. On 1.21.2+ a worn
            elytra is drawn from your cape texture, so there it matches your cape instead. <strong>Bedrock:</strong> custom
            elytras need a marketplace pack or skin pack — the launcher cannot write one. Nothing here is claimed as active
            in game: the badge only means a pack is installed on disk.
          </p>
        </aside>

        <section className="cos-main">
          <div className="cos-section-head">
            <h3>Infinity designs</h3>
            <span className="muted">Painted in code — free, no unlocks</span>
          </div>
          <div className="cos-grid dense">
            {designs.map((design) => (
              <button
                key={design.id}
                className={`cos-tile ${selected?.id === design.id ? 'selected' : ''}`}
                onClick={() => setSelected({ id: design.id, name: design.name, dataUrl: design.dataUrl, builtIn: true })}
              >
                <span className="cos-tile-art wing">
                  <ElytraWings src={design.dataUrl} height={96} />
                </span>
                <span className="cos-tile-meta">
                  <strong>{design.name}</strong>
                  <span>{design.blurb}</span>
                </span>
                <span className="cos-tile-check">
                  <Icon.Check size={12} />
                </span>
              </button>
            ))}
          </div>

          <div className="cos-section-head">
            <h3>Your elytras</h3>
            <div className="spacer" />
            <button className="ghost small" onClick={importTexture}>
              <Icon.Plus size={13} /> Import texture
            </button>
          </div>
          {state.elytras.length === 0 ? (
            <div className="big-empty wide compact">
              <Icon.Cube size={26} />
              <strong>No imported elytras</strong>
              <p>Drop in any PNG — a 64×32 wing sheet is used as-is, anything else is fitted onto both wings.</p>
            </div>
          ) : (
            <div className="cos-grid dense">
              {libraryElytras.map((entry) => (
                <button
                  key={entry.id}
                  className={`cos-tile ${selected?.libraryId === entry.id ? 'selected' : ''}`}
                  onClick={() => setSelected({ id: entry.id, name: entry.name, dataUrl: entry.dataUrl, builtIn: false, libraryId: entry.id })}
                >
                  <span className="cos-tile-art wing">
                    <ElytraWings src={entry.dataUrl} height={96} />
                  </span>
                  <span className="cos-tile-meta">
                    <strong>{entry.name}</strong>
                    <span>{entry.source || 'Local'}</span>
                  </span>
                  <span className="cos-tile-check">
                    <Icon.Check size={12} />
                  </span>
                  <span
                    className="cos-tile-remove"
                    role="button"
                    tabIndex={-1}
                    title="Remove from library"
                    onClick={(e) => {
                      e.stopPropagation();
                      run('Removing elytra', () => call('skins:remove', { id: entry.id, kind: 'elytra' })).then(() => {
                        if (selected?.libraryId === entry.id) setSelected(null);
                      });
                    }}
                  >
                    <Icon.Trash size={13} />
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
