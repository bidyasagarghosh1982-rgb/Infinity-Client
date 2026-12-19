import { useCallback, useEffect, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';
import { CapeSheet } from '../components/CosmeticRender';
import { SkinFigure3D } from '../components/SkinRender';
import { ensureCapeSheet, needsCapeSheet } from '../lib/capes';
import { equippedLook } from '../lib/cosmetics';
import { useLibraryTextures, withPictures } from '../lib/texture-cache';
import type { TextureEntry } from '../lib/types';

/**
 * SkinMC tab for Capes: browse the SkinMC cape catalogue, open each cape's page, and import the
 * cape PNG into the launcher's library when a texture is reachable. When SkinMC rate-limits or
 * cannot serve a texture, the card still shows the cape name and its SkinMC page, and the error is
 * shown so the user is not left guessing.
 */

type Tab = 'owned' | 'skinmc' | 'library';

interface SkinMCTabProps {
  onImport: (cape: any) => void;
  onOpenPage: (cape: any) => void;
  items: any[];
  sort: string;
  source: string;
  loading: boolean;
  error: string | null;
  busy: boolean;
  refresh: () => void;
  /** Called when the user clicks the SkinMC "import" button on a cape that has a downloadable texture.
   * SkinMC capes are saved into the local library (never sent to Mojang), so the cape actually
   * appears in the library and in the preview after import.
   */
  onSaveImport?: (cape: any) => void;
  /** Clicking a SkinMC cape shows it in the stage without importing it yet. */
  onPreview: (cape: any, dataUrl: string) => void;
  /** Equip adds the cape to the library (once) and wears it on the current account. */
  onEquip: (cape: any, dataUrl: string) => void;
}

function capeErrorMessage(err: unknown): string {
  return (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, '');
}

/**
 * One SkinMC cape card. The listing only carries the cape id, so the real PNG is resolved through
 * `skinmc:capep-texture` (cached on the main side). The import button hands that resolved PNG to
 * the library, which is why it stays available even when the first fetch has not finished.
 */
function CapeSkinMcTile({
  cape,
  onOpen,
  onSaveImport,
  onPreview,
  onEquip
}: {
  cape: any;
  onOpen: () => void;
  onSaveImport?: (dataUrl: string) => void;
  onPreview?: (dataUrl: string) => void;
  onEquip?: (dataUrl: string) => void;
}) {
  const [texture, setTexture] = useState<string | null>(cape?.textureUrl ?? null);
  const [loading, setLoading] = useState(false);
  const [textureError, setTextureError] = useState<string | null>(null);

  const fetchTexture = useCallback(async (): Promise<string | null> => {
    if (!cape?.id) return null;
    setLoading(true);
    setTextureError(null);
    try {
      const res = await call<{ dataUrl: string } | null>('skinmc:capep-texture', cape.id);
      const dataUrl = res?.dataUrl ?? null;
      if (!dataUrl) throw new Error('That cape has no downloadable texture on SkinMC');
      setTexture(dataUrl);
      return dataUrl;
    } catch (err) {
      setTextureError(capeErrorMessage(err));
      return null;
    } finally {
      setLoading(false);
    }
  }, [cape?.id]);

  useEffect(() => {
    if (!cape?.textureUrl) void fetchTexture();
  }, [fetchTexture, cape?.textureUrl]);

  // Import resolves the texture first when it has not arrived yet, so the click always ends with
  // a real entry in the library instead of a "no texture" toast.
  const importIntoLibrary = async () => {
    const dataUrl = texture ?? (await fetchTexture());
    if (dataUrl) onSaveImport?.(dataUrl);
  };

  // Clicking the tile previews the cape on the stage figure; equipping from there stores it in the
  // library (once) and applies it. Both resolve the texture first when it has not arrived yet.
  const preview = async () => {
    const dataUrl = texture ?? (await fetchTexture());
    if (dataUrl) onPreview?.(dataUrl);
  };

  const equip = async (e: ReactMouseEvent) => {
    e.stopPropagation();
    const dataUrl = texture ?? (await fetchTexture());
    if (dataUrl) onEquip?.(dataUrl);
  };

  return (
    <div className="cos-tile" role="button" tabIndex={0} onClick={() => void preview()} onKeyDown={(e) => e.key === 'Enter' && void preview()}>
      <span className="cos-tile-art">
        {texture ? (
          <CapeSheet src={texture} height={112} />
        ) : (
          <div className="cape-shim">
            <Icon.Cube size={24} />
            <span className="cape-shim-label muted">
              {loading ? 'fetching…' : textureError ? 'no texture' : 'waiting…'}
            </span>
          </div>
        )}
      </span>
      <span className="cos-tile-meta">
        <strong>{cape?.title || 'Cape'}</strong>
        <span className="muted small-text">{cape?.source || 'SkinMC'} · {cape?.id}</span>
      </span>
      <span className="cos-tile-actions">
        <button className="ghost small" title="Open on SkinMC" onClick={(e) => { e.stopPropagation(); onOpen(); }}>
          <Icon.Link size={11} />
        </button>
        {!texture ? (
          <button
            className="ghost small"
            title={textureError ? `Retry: ${textureError}` : 'Fetch texture'}
            disabled={loading}
            onClick={(e) => { e.stopPropagation(); void fetchTexture(); }}
          >
            <Icon.Refresh size={11} />
          </button>
        ) : null}
        <button
          className="ghost small"
          title="Import into library"
          disabled={loading}
          onClick={(e) => { e.stopPropagation(); void importIntoLibrary(); }}
        >
          <Icon.Plus size={11} />
        </button>
        <button
          className="ghost small equip"
          title="Equip this cape (adds it to your library)"
          disabled={loading}
          onClick={(e) => void equip(e)}
        >
          <Icon.Check size={11} /> Equip
        </button>
      </span>
    </div>
  );
}

function CapeSkinMcTab(props: SkinMCTabProps) {
  const { onImport, onOpenPage, onPreview, onEquip, items, sort, source, loading, error, busy, refresh } = props;
  return (
    <>
      <div className="skinmc-head">
        <div className="skinmc-info">
          <h3>
            <Icon.Cube size={15} /> SkinMC capes
          </h3>
          <p className="muted small-text">
            {source === 'official' ? 'Official Mojang capes' : 'Custom capes made by SkinMC members'}
            {' · sorted by '}{sort}
          </p>
        </div>
        <div className="skinmc-actions">
          <button className="ghost small" disabled={busy} onClick={refresh}><Icon.Refresh size={13} /> Refresh</button>
          <div className="source-pill tiny">{source}</div>
        </div>
      </div>

      {error ? (
        <div className="big-empty wide">
          <Icon.Cube size={28} />
          <strong>Could not read SkinMC</strong>
          <p>{error}</p>
          <button className="ghost" onClick={refresh}><Icon.Refresh size={15} /> Try again</button>
        </div>
      ) : items.length === 0 && !loading ? (
        <div className="big-empty wide">
          <Icon.Cube size={28} />
          <strong>No capes to show</strong>
          <p>SkinMC returned an empty page. Try a different sort, or wait a moment and try again.</p>
          <button className="ghost" onClick={refresh}><Icon.Refresh size={15} /> Try again</button>
        </div>
      ) : items.length === 0 ? (
        <div className="skinmc-loading"><Spinner size={20} /> Reading SkinMC…</div>
      ) : (
        <div className="cos-grid">
          {items.map((cape) => (
            <CapeSkinMcTile
              key={cape.id}
              cape={cape}
              onOpen={() => onOpenPage(cape)}
              onSaveImport={(dataUrl) => onImport({ ...cape, dataUrl })}
              onPreview={(dataUrl) => onPreview(cape, dataUrl)}
              onEquip={(dataUrl) => onEquip(cape, dataUrl)}
            />
          ))}
        </div>
      )}
    </>
  );
}

/**
 * Capes — a separate section from Skins, laid out in the card-first style of the Modrinth app:
 * a wide preview on the left, a grid of owned/library capes on the right, actions on hover and
 * in the preview panel.
 *
 * Two real sources of capes exist: the ones Mojang hands to a Microsoft account (list + activate
 * only — Mojang never accepts custom uploads), and PNGs the launcher stores locally for offline
 * accounts. Both are surfaced here instead of pretending a custom cape reaches Mojang.
 */

interface CapeRow {
  id: string;
  alias: string;
  state: string;
  url: string;
}

interface Selection {
  name: string;
  dataUrl: string;
  source: string;
  libraryId?: string;
  capeId?: string;
}

interface AccountTextures {
  skin: string | null;
  cape: string | null;
  model: 'classic' | 'slim';
}

function cleanError(err: unknown): string {
  return (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, '');
}

export function CapesView() {
  const { state, run, notify, refresh } = useApp();
  const libraryTextures = useLibraryTextures(state.skins, state.capes, state.elytras);
  const libraryCapes = withPictures(state.capes, libraryTextures.capes);
  const [tab, setTab] = useState<Tab>('owned');
  const [capes, setCapes] = useState<CapeRow[]>([]);
  const [loadingOwned, setLoadingOwned] = useState(false);
  const [ownedError, setOwnedError] = useState<string | null>(null);
  const [textures, setTextures] = useState<AccountTextures | null>(null);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [busy, setBusy] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [busyUrl, setBusyUrl] = useState(false);

  const account = state.accounts.find((a) => a.id === state.activeAccountId) || null;
  const microsoft = account?.type === 'microsoft';

  /** Id of the cape currently shown in game, or null. Set by loadOwned/showOwnedCape. */
  const [activeCapeId, setActiveCapeId] = useState<string | null>(null);
  const [skinmcItems, setSkinmcItems] = useState<any[]>([]);
  const [skinmcSort, setSkinmcSort] = useState('trending');
  const [skinmcSource, setSkinmcSource] = useState<'custom' | 'official'>('custom');
  const [skinmcLoading, setSkinmcLoading] = useState(true);
  const [skinmcBusy, setSkinmcBusy] = useState(false);
  const [skinmcError, setSkinmcError] = useState<string | null>(null);

  const refreshSkinmc = async () => {
    if (skinmcBusy) return;
    setSkinmcBusy(true);
    try {
      const result = await call<{ items: any[]; sort: string; source: string; error?: string }>('skinmc:capes', { sort: skinmcSort, source: skinmcSource });
      if (result.items) {
        setSkinmcItems(result.items);
        setSkinmcSort(result.sort);
        setSkinmcSource(result.source as any);
      }
      setSkinmcError(result.error || null);
    } catch (err) {
      setSkinmcError((err as Error).message);
    } finally {
      setSkinmcBusy(false);
      setSkinmcLoading(false);
    }
  };

  useEffect(() => {
    refreshSkinmc().catch(() => {});
    if (!account) {
      setTextures(null);
      setSelected(null);
      return;
    }
    call<AccountTextures>('skins:account-textures', account.id)
      .then((next) => {
        setTextures(next);
        if (next.cape) setSelected({ name: `${account.name} cape`, dataUrl: next.cape, source: 'Worn now' });
      })
      .catch(() => setTextures(null));
  }, [account?.id, account?.localCape, account?.uuid]);

  // Older builds stored capes exactly as imported (a 1680x944 photo, for example), which cannot
  // be sampled as a cape. Convert such an asset once, in place, so the game gets the fixed file too.
  useEffect(() => {
    const raw = account?.localCape;
    if (!account || !raw) return;
    let alive = true;
    needsCapeSheet(raw).then(async (needs) => {
      if (!needs || !alive) return;
      const sheet = await ensureCapeSheet(raw);
      const saved = await call('skins:apply-local', { accountId: account.id, kind: 'cape', dataUrl: sheet }).catch(() => null);
      if (saved && alive) {
        setTextures((prev) => (prev ? { ...prev, cape: sheet } : prev));
        await refresh().catch(() => {});
      }
    });
    return () => {
      alive = false;
    };
  }, [account?.id, account?.localCape, refresh]);

  const loadOwned = useCallback(async () => {
    if (!account || !microsoft) {
      setCapes([]);
      return;
    }
    setLoadingOwned(true);
    setOwnedError(null);
    try {
      const rows = (await call<CapeRow[]>('accounts:capes', account.id)) || [];
      // A profile has one active cape. Collapse the list to a single ACTIVE row so a duplicated or
      // stale entry can never show two "Visible now" tiles for the same player.
      const active = rows.find((cape) => cape.state === 'ACTIVE');
      setCapes(
        rows.map((cape) => ({ ...cape, state: cape.id === active?.id ? 'ACTIVE' : 'INACTIVE' }))
      );
      setActiveCapeId(active?.id ?? null);
    } catch (err) {
      setCapes([]);
      setOwnedError(cleanError(err));
    } finally {
      setLoadingOwned(false);
    }
  }, [account?.id, account?.type, microsoft]);

  useEffect(() => {
    void loadOwned();
  }, [loadOwned]);

  // Loading a different account must not leave the previous account's active cape behind.
  useEffect(() => {
    if (!account) {
      setActiveCapeId(null);
      setCapes([]);
      return;
    }
    setActiveCapeId(null);
  }, [account?.id]);

  // The id of the cape that is active, from the state the load above established.
  const activeOwnedId = activeCapeId;

  const wearLocal = async (dataUrl: string, name: string, libraryId?: string) => {
    if (!account) {
      notify('error', 'Add an account first');
      return;
    }
    if (microsoft) {
      notify('info', 'Mojang only accepts capes it already issued — switch between your owned capes in “Your capes”.');
      setTab('owned');
      return;
    }
    setBusy(true);
    const sheet = await ensureCapeSheet(dataUrl);
    const ok = await run('Applying local cape', () => call('skins:apply-local', { accountId: account.id, kind: 'cape', dataUrl: sheet }));
    if (ok) {
      setTextures((prev) => ({ skin: prev?.skin ?? null, cape: sheet, model: prev?.model ?? 'classic' }));
      setSelected({ name, dataUrl: sheet, source: 'Worn now', libraryId });
      // Refresh the account textures so the preview and “Worn now” badge stay honest after apply.
      try { call<AccountTextures>('skins:account-textures', account.id).then((next) => setTextures(next)).catch(() => {}); } catch {}
      notify('success', `${account.name} now wears ${name} in Infinity`);
    }
    setBusy(false);
  };

  const removeCape = async () => {
    if (!account) return;
    if (microsoft) {
      if (!activeOwnedId) {
        notify('info', 'No Mojang cape is active right now');
        return;
      }
      const ok = await run('Hiding cape', () => call('accounts:apply-cape', { id: account.id, capeId: null }));
      if (ok) {
        setCapes((prev) => prev.map((cape) => ({ ...cape, state: 'INACTIVE' })));
        setActiveCapeId(null);
        notify('success', 'Cape hidden');
      }
      return;
    }
    const ok = await run('Removing cape', () => call('skins:clear-local', { accountId: account.id, kind: 'cape' }));
    if (ok) {
      setTextures((prev) => (prev ? { ...prev, cape: null } : prev));
      setSelected(null);
      notify('success', 'Cape removed from this account');
    }
  };

  const showOwnedCape = async (cape: CapeRow) => {
    if (!account) return;
    const ok = await run('Showing cape', () => call('accounts:apply-cape', { id: account.id, capeId: cape.id }));
    if (ok) {
      setCapes((prev) =>
        prev.map((row) => ({ ...row, state: row.id === cape.id ? 'ACTIVE' : 'INACTIVE' }))
      );
      setActiveCapeId(cape.id);
      setSelected({ name: cape.alias, dataUrl: cape.url, source: 'Mojang cape', capeId: cape.id });
      notify('success', `${cape.alias} is now visible in game`);
    }
  };

  const hideOwnedCape = async (cape: CapeRow) => {
    if (!account) return;
    const ok = await run('Hiding cape', () => call('accounts:apply-cape', { id: account.id, capeId: null }));
    if (ok) {
      setCapes((prev) => prev.map((row) => ({ ...row, state: 'INACTIVE' })));
      setActiveCapeId(null);
      setSelected(null);
      notify('success', 'Cape hidden');
    }
  };

  /** One library entry per SkinMC cape name, shared by the import and equip actions. */
  const saveSkinMcCape = async (name: string, dataUrl: string): Promise<TextureEntry | null> => {
    const existing =
      state.capes.find(
        (entry) =>
          (entry.source || '').toLowerCase() === 'skinmc' &&
          entry.name.trim().toLowerCase() === name.trim().toLowerCase()
      ) || null;
    if (existing) return existing;
    const sheet = await ensureCapeSheet(dataUrl);
    const saved = await run('Adding cape to library', () =>
      call<TextureEntry>('skins:save', { id: `cape-${Date.now()}`, name, kind: 'cape', dataUrl: sheet, source: 'SkinMC' })
    );
    if (saved) notify('success', `${saved.name} added to your cape library`);
    return saved ?? null;
  };

  const importSkinMcCape = async (cape: any) => {
    try {
      // SkinMC capes go into the local library — they never touch Mojang.
      const dataUrl = cape?.dataUrl ?? cape?.fetchedDataUrl ?? cape?.textureUrl ?? '';
      if (!dataUrl) {
        notify('error', 'This cape does not have a downloadable texture yet');
        return;
      }
      const saved = await saveSkinMcCape(cape?.title ?? cape?.name ?? 'SkinMC cape', dataUrl);
      if (saved) {
        setSelected({ name: saved.name, dataUrl: saved.dataUrl, source: 'SkinMC', libraryId: saved.id });
        setTab('library');
      }
    } catch (err) {
      notify('error', cleanError(err));
    }
  };

  /** Shows a SkinMC cape on the stage figure without saving it. */
  const previewSkinMcCape = (cape: any, dataUrl: string) => {
    setSelected({ name: cape?.title || cape?.name || 'SkinMC cape', dataUrl, source: 'SkinMC' });
  };

  /** Equip: save the cape to the library once, then wear it. */
  const equipSkinMcCape = async (cape: any, dataUrl: string) => {
    const name = cape?.title || cape?.name || 'SkinMC cape';
    setSelected({ name, dataUrl, source: 'SkinMC' });
    try {
      const entry = await saveSkinMcCape(name, dataUrl);
      if (!entry) return;
      if (microsoft) {
        notify('info', 'SkinMC capes stay in the library; Mojang accounts can only wear official capes.');
        setTab('library');
        return;
      }
      await wearLocal(entry.dataUrl, entry.name, entry.id);
      setTab('library');
    } catch (err) {
      notify('error', cleanError(err));
    }
  };

  const importCape = async () => {
    try {
      const file = await call<{ name: string; dataUrl: string } | null>('skins:import', 'cape');
      if (!file) return;
      const sheet = await ensureCapeSheet(file.dataUrl);
      const entry: TextureEntry = {
        id: `cape-${Date.now()}`,
        name: file.name,
        kind: 'cape',
        dataUrl: sheet,
        source: 'Local'
      };
      const saved = await run('Importing cape', () => call<TextureEntry>('skins:save', entry));
      if (saved) {
        setSelected({ name: saved.name, dataUrl: saved.dataUrl, source: 'Local', libraryId: saved.id });
        setTab('library');
        // Refresh account textures after save so the preview and “Worn now” state reflect the new library entry.
        if (account) {
          call<AccountTextures>('skins:account-textures', account.id)
            .then((next) => setTextures(next))
            .catch(() => {});
        }
        notify('success', `${saved.name} imported`);
      }
    } catch (err) {
      notify('error', cleanError(err));
    }
  };

  const addFromUrl = async () => {
    const url = urlInput.trim();
    if (!url) {
      notify('info', 'Paste a direct PNG link');
      return;
    }
    setBusyUrl(true);
    try {
      const texture = await call<{ name: string; dataUrl: string; source: string }>('skins:from-url', url);
      const sheet = await ensureCapeSheet(texture.dataUrl);
      const entry: TextureEntry = {
        id: `cape-${Date.now()}`,
        name: texture.name,
        kind: 'cape',
        dataUrl: sheet,
        source: texture.source
      };
      const saved = await run('Saving cape', () => call<TextureEntry>('skins:save', entry));
      if (saved) {
        setSelected({ name: saved.name, dataUrl: saved.dataUrl, source: texture.source, libraryId: saved.id });
        setUrlInput('');
        notify('success', `Cape added from ${texture.source}`);
      }
    } catch (err) {
      notify('error', cleanError(err));
    } finally {
      setBusyUrl(false);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Capes</h1>
          <p className="muted">Your Mojang capes and the capes you imported. Separate from your skin.</p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" onClick={importCape}>
            <Icon.Plus size={16} /> Import cape PNG
          </button>
        </div>
      </div>

      <div className="cos-layout">
        <aside className="cos-stage-card">
          <div className="cape-stage">
            {selected?.dataUrl ? (
              <div className="cape-stage-figure">
                {textures?.skin ? (
                  <SkinFigure3D
                    skin={textures.skin}
                    cape={selected.dataUrl}
                    height={208}
                    angle={156}
                    cosmetics={equippedLook(state.settings.cosmeticLoadout)}
                  />
                ) : (
                  <CapeSheet src={selected.dataUrl} height={200} />
                )}
              </div>
            ) : (
              <div className="skin-missing">
                <Icon.Cube size={32} />
                <strong>No cape selected</strong>
                <span>Pick a cape below, or import a PNG.</span>
              </div>
            )}
          </div>

          <div className="cos-stage-meta">
            <div className="skin-name">
              <div>
                <strong>{selected?.name || 'None'}</strong>
                <span>{selected?.source || 'Nothing applied'}</span>
              </div>
            </div>
            {selected && <span className="cos-badge ok">Preview</span>}
          </div>

          <div className="cos-stage-actions">
            <button
              className="primary"
              disabled={!selected || busy}
              onClick={() => selected && wearLocal(selected.dataUrl, selected.name, selected.libraryId)}
            >
              {busy ? <Spinner size={13} /> : <Icon.Check size={14} />} {selected?.source === 'Mojang cape' ? 'Show this cape' : 'Wear this cape'}
            </button>
            <button className="ghost small" onClick={removeCape} disabled={!account}>
              <Icon.Trash size={13} /> Remove cape
            </button>
          </div>

          <p className="cos-note">
            {microsoft
              ? 'Mojang only accepts capes it already issued: pick one under “Your capes” to show or hide it. Custom cape PNGs stay in Infinity for offline accounts.'
              : 'Cape PNGs are stored by Infinity and worn by your offline account inside the launcher. Public servers still show the default look.'}
          </p>
        </aside>

        <section className="cos-main">
          <div className="type-tabs">
            <button className={tab === 'owned' ? 'active' : ''} onClick={() => setTab('owned')}>
              Your capes ({capes.length})
            </button>
            <button className={tab === 'skinmc' ? 'active' : ''} onClick={() => setTab('skinmc')}>
              SkinMC ({skinmcItems.length})
            </button>
            <button className={tab === 'library' ? 'active' : ''} onClick={() => setTab('library')}>
              Cape library ({state.capes.length})
            </button>
          </div>

          {tab === 'owned' && (
            <>
              {!microsoft ? (
                <div className="big-empty wide">
                  <Icon.User size={28} />
                  <strong>Sign in with Microsoft to see your capes</strong>
                  <p>Mojang capes come with the account (migration, events, codes). Offline accounts can still use imported cape PNGs.</p>
                </div>
              ) : loadingOwned ? (
                <div className="cos-loading">
                  <Spinner size={18} /> Reading your capes from Mojang…
                </div>
              ) : ownedError ? (
                <div className="big-empty wide">
                  <Icon.Cube size={26} />
                  <strong>Could not read your capes</strong>
                  <p>{ownedError}</p>
                  <button className="ghost" onClick={loadOwned}>
                    <Icon.Refresh size={15} /> Try again
                  </button>
                </div>
              ) : capes.length === 0 ? (
                <div className="big-empty wide">
                  <Icon.Cube size={26} />
                  <strong>No Mojang capes on this account</strong>
                  <p>Capes are issued by Mojang for migrations and events — they cannot be bought or uploaded. Import a PNG for an offline account instead.</p>
                  <button className="ghost" onClick={importCape}>
                    <Icon.Plus size={15} /> Import cape PNG
                  </button>
                </div>
              ) : (
                <div className="cos-grid">
                  {capes.map((cape) => (
                    <button
                      key={cape.id}
                      className={`cos-tile ${cape.state === 'ACTIVE' ? 'selected' : ''}`}
                      onClick={() => {
                        setSelected({ name: cape.alias, dataUrl: cape.url, source: 'Mojang cape', capeId: cape.id });
                        setTab('owned');
                      }}
                    >
                      <span className="cos-tile-art">
                        <CapeSheet src={cape.url} height={112} />
                      </span>
                      <span className="cos-tile-meta">
                        <strong>{cape.alias}</strong>
                        <span className={cape.state === 'ACTIVE' ? 'good' : 'muted'}>
                          {cape.state === 'ACTIVE' ? 'Visible now' : 'Owned'}
                        </span>
                      </span>
                      <span
                        className="cos-tile-remove"
                        role="button"
                        tabIndex={-1}
                        title={cape.state === 'ACTIVE' ? 'Hide cape' : 'Show cape'}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (cape.state === 'ACTIVE') void hideOwnedCape(cape);
                          else void showOwnedCape(cape);
                        }}
                      >
                        {cape.state === 'ACTIVE' ? <Icon.Close size={13} /> : <Icon.Check size={13} />}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'skinmc' && (
            <CapeSkinMcTab
              onImport={(cape) => {
                // SkinMC capes go into the local library, exactly like Import PNG / Add from link.
                // They never touch Mojang — Mojang only accepts capes it already issued.
                void importSkinMcCape(cape);
              }}
              onPreview={previewSkinMcCape}
              onEquip={(cap, dataUrl) => void equipSkinMcCape(cap, dataUrl)}
              onOpenPage={(cap) => window.open(cap.pageUrl, '_blank')}
              loading={skinmcLoading}
              error={skinmcError}
              items={skinmcItems}
              sort={skinmcSort}
              source={skinmcSource}
              refresh={refreshSkinmc}
              busy={skinmcBusy}
            />
          )}

          {tab === 'library' && (
            <>
              <div className="filter-bar">
                <label className="search grow">
                  <Icon.Link size={15} />
                  <input
                    placeholder="Paste a direct PNG cape URL"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addFromUrl()}
                  />
                </label>
                <button className="ghost" onClick={addFromUrl} disabled={busyUrl}>
                  {busyUrl ? <Spinner size={13} /> : <Icon.Download size={14} />} Add from link
                </button>
              </div>

              {state.capes.length === 0 ? (
                <div className="big-empty wide">
                  <Icon.Cube size={28} />
                  <strong>No capes yet</strong>
                  <p>Import a 64×32 cape sheet or any picture — Infinity fits it onto the cape for you.</p>
                  <button className="primary" onClick={importCape}>
                    <Icon.Plus size={15} /> Import cape
                  </button>
                </div>
              ) : (
                <div className="cos-grid">
                  {libraryCapes.map((entry) => (
                    <button
                      key={entry.id}
                      className={`cos-tile ${selected?.libraryId === entry.id ? 'selected' : ''}`}
                      onClick={() => {
                        // When the user picks a library cape, convert it to a cape sheet first so the
                        // preview (CapeSheet + SkinFigure3D) actually has usable cape geometry.
                        setSelected({ name: entry.name, dataUrl: entry.dataUrl, source: entry.source || 'Library', libraryId: entry.id });
                      }}
                    >
                      <span className="cos-tile-art">
                        <CapeSheet src={entry.dataUrl} height={112} />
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
                          run('Removing cape', () => call('skins:remove', { id: entry.id, kind: 'cape' })).then(() => {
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
            </>
          )}
        </section>
      </div>
    </div>
  );
}
