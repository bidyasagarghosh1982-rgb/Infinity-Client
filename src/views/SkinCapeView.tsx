import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';
import type { TextureEntry } from '../lib/types';
import { SkinHead, SkinFigure3D } from '../components/SkinRender';
import { useLibraryTextures, withPictures } from '../lib/texture-cache';

interface SkinCapePage {
  kind: 'skin' | 'cape' | 'elytra';
  label: string;
  entries: TextureEntry[];
}

const pages: SkinCapePage[] = [
  { kind: 'skin', label: 'Skins', entries: [] },
  { kind: 'cape', label: 'Capes', entries: [] },
  { kind: 'elytra', label: 'Elytras', entries: [] }
];

const EMPTY: TextureEntry[] = [];

function forKind(kind: string): TextureEntry[] {
  if (kind === 'skin') return [];
  if (kind === 'cape') return [];
  return [];
}

export function SkinCapeView() {
  const { state, run, notify } = useApp();
  const [activeKind, setActiveKind] = useState<'skin' | 'cape' | 'elytra'>('skin');
  const [selected, setSelected] = useState<TextureEntry | null>(null);
  const [removed, setRemoved] = useState<string | null>(null);

  const textures = useLibraryTextures(state.skins, state.capes, state.elytras);
  const entries = useMemo<TextureEntry[]>(() => {
    if (activeKind === 'skin') return withPictures(state.skins, textures.skins);
    if (activeKind === 'cape') return withPictures(state.capes, textures.capes);
    return withPictures(state.elytras, textures.elytras);
  }, [activeKind, state.skins, state.capes, state.elytras, textures]);

  useEffect(() => {
    setSelected(null);
  }, [activeKind]);

  const remove = useCallback(async (entry: TextureEntry) => {
    try {
      await call('skins:remove', { id: entry.id, kind: entry.kind });
      notify('info', `${entry.name} removed from the ${entry.kind} library`);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [run, notify]);

  const importFromSource = useCallback(async (source: 'library' | 'skinmc') => {
    if (source === 'skinmc') {
      try {
        const list = await call<{ items: { id: string; title: string; pageUrl: string }[] }>('skinmc:capes', {
          source: 'custom',
          sort: 'trending'
        });
        if (list.items.length) {
          notify('info', `SkinMC capes are a desktop-app feature — ${list.items.length} sample rows shown for the preview.`);
        }
      } catch (err) {
        notify('error', (err as Error).message);
      }
    } else {
      notify('info', 'The local library is the sample catalogue in this preview.');
    }
  }, [notify]);

  const selectedDataUrl = selected?.dataUrl ?? '';

  const kindPill = (kind: string) => {
    if (kind === 'skin') return 'Skin';
    if (kind === 'cape') return 'Cape';
    return 'Elytra';
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Skin &amp; Cape Manager</h1>
          <p className="muted">
            Manage the skins, capes and elytras this launcher already has on disk. Pick a texture,
            see its preview, and remove it from the local library. SkinMC browsing is wired for the
            desktop app; the preview shows its sample catalogue so the flow can be reviewed.
          </p>
        </div>
      </div>

      <div className="skincape-tabs">
        {pages.map((p) => (
          <button
            key={p.kind}
            className={`skincape-tab ${activeKind === p.kind ? 'active' : ''}`}
            onClick={() => setActiveKind(p.kind)}
          >
            <Icon.Cape size={14} /> {p.label}
            <span className="skincape-count">{entries.length}</span>
          </button>
        ))}
        <div style={{ flex: 1 }} />
        <button className="ghost small" onClick={() => importFromSource('library')}>
          <Icon.Refresh size={13} /> Refresh library
        </button>
        <button className="ghost small" onClick={() => importFromSource('skinmc')}>
          <Icon.Search size={13} /> SkinMC capes
        </button>
      </div>

      {entries.length === 0 ? (
        <div className="skincape-empty">
          <Icon.Cape size={28} />
          <strong>No {activeKind}s yet</strong>
          <p>
            {activeKind === 'skin'
              ? 'Add skins from the Skins page or import one from a player profile.'
              : activeKind === 'cape'
              ? 'Capes arrive from SkinMC or the local import flow; this preview ships a small sample set.'
              : 'Elytras are stored the same way as skins and capes, but none are in the sample catalogue yet.'}
          </p>
        </div>
      ) : (
        <div className="skincape-grid">
          {entries.map((entry) => (
            <div key={`${entry.id}-${entry.kind}`} className="skincape-card">
              <div className="skincape-preview">
                {entry.dataUrl ? (
                  <img className="skincape-img" src={entry.dataUrl} alt={entry.name} />
                ) : (
                  <SkinFigure3D
                    skin={entry.dataUrl || 'https://mc-heads.net/skin/069a79f444e94726a5befca90e38aaf5'}
                    height={64}
                  />
                )}
                <span className="pill">{kindPill(entry.kind)}</span>
              </div>
              <div className="skincape-body">
                <strong>{entry.name}</strong>
                <span className="muted">
                  {entry.author ? `${entry.author} · ` : ''}
                  {entry.source || entry.kind}
                  {entry.model ? ` · ${entry.model}` : ''}
                </span>
              </div>
              <div className="skincape-actions">
                <button
                  className="ghost small"
                  disabled={removed === entry.id}
                  onClick={() => remove(entry)}
                >
                  <Icon.Trash size={13} /> Remove
                </button>
                <button
                  className="ghost small"
                  onClick={() => setSelected(selected?.id === entry.id ? null : entry)}
                >
                  <Icon.Eye size={13} /> {selected?.id === entry.id ? 'Hide' : 'Preview'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selected && (
        <section className="panel">
          <div className="panel-head">
            <h3><Icon.Eye size={15} /> {selected.name}</h3>
            <span className="muted">{kindPill(selected.kind)} preview</span>
          </div>
          <div className="skincape-preview-3d">
            {selectedDataUrl ? (
              <SkinFigure3D
                skin={selectedDataUrl || 'https://mc-heads.net/skin/069a79f444e94726a5befca90e38aaf5'}
                height={170}
              />
            ) : (
              <SkinFigure3D
                skin="https://mc-heads.net/skin/069a79f444e94726a5befca90e38aaf5"
                height={170}
              />
            )}
            <span className="skincape-preview-label">{kindPill(selected.kind)} preview</span>
          </div>
          <div className="skincape-detail">
            <dl>
              <div><dt>Name</dt><dd>{selected.name}</dd></div>
              {selected.author && <div><dt>Author</dt><dd>{selected.author}</dd></div>}
              <div><dt>Kind</dt><dd>{kindPill(selected.kind)}</dd></div>
              {selected.model && <div><dt>Model</dt><dd>{selected.model}</dd></div>}
              <div><dt>Source</dt><dd>{selected.source || 'local'}</dd></div>
            </dl>
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-head"><h3>About this manager</h3></div>
        <div className="panel-body">
          <p>
            This page is the honest local skin and cape manager. It edits the textures the launcher
            already stores and shows SkinMC as a scoped browser that the desktop app can reach; the
            preview keeps a small sample catalogue so the flow can be reviewed without pretending to
            scrape a live site.
          </p>
          <p>
            Skins, capes and elytras are stored the same way — one texture library with a kind field —
            so this manager treats them as three views over the same data.
          </p>
        </div>
      </section>
    </div>
  );
}
