import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';
import { SkinFigure3D, SkinHead, detectSkinModel } from '../components/SkinRender';
import { useLibraryTextures, withPictures } from '../lib/texture-cache';
import { equippedCape, equippedLook } from '../lib/cosmetics';
import type { TextureEntry } from '../lib/types';

/**
 * Skins — modelled on the official Minecraft launcher: one large turntable preview with the
 * Classic/Slim switch and the apply action, and a skin library next to it that you pick from
 * by clicking a tile. SkinMC browsing is a second tab in the same panel.
 */

type Tab = 'library' | 'skinmc' | 'players';

interface LookupResult {
  profile: { uuid: string; name: string };
  textures: { skinUrl: string | null; capeUrl: string | null; model: 'classic' | 'slim' };
  preview: { head: string; body: string; full: string; skin: string };
  skinDataUrl: string | null;
  capeDataUrl: string | null;
}

interface SkinMCItem {
  id: string;
  name: string;
  skinUrl: string;
  pageUrl: string;
}

interface Selection {
  name: string;
  dataUrl: string;
  model?: 'classic' | 'slim';
  source: string;
  libraryId?: string;
}

interface AccountTextures {
  skin: string | null;
  cape: string | null;
  model: 'classic' | 'slim';
}

const FEATURED = ['Notch', 'jeb_', 'Dinnerbone', 'Grumm'];

function cleanError(err: unknown): string {
  return (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, '');
}

/* ---------------- SkinMC browsing state ---------------- */

type SkinMCSort = 'latest' | 'popular' | 'random';

interface SkinMCPage {
  items: SkinMCItem[];
  cursor: string | null;
  /** SkinMC's own message when the scrape failed; items may still hold the last good page. */
  error?: string;
}

const SKINMC_BROWSE_TIMEOUT = 20_000;
const SKINMC_PAGE_TTL = 5 * 60_000;
const SKINMC_PAGE_LIMIT = 12;
const SKINMC_THUMB_LIMIT = 160;

/**
 * A catalogue page is one slow scrape and every card is another PNG, so both are memoized at
 * module level: leaving the Skins page and coming back no longer re-scrapes SkinMC and
 * re-downloads the whole grid.
 */
const skinmcPages = new Map<string, { at: number; page: SkinMCPage }>();
const skinmcThumbs = new Map<string, string | null>();
const skinmcThumbJobs = new Map<string, Promise<string | null>>();

const pageKey = (sort: SkinMCSort, cursor: string | null) => `${sort}|${cursor ?? ''}`;

function recallPage(sort: SkinMCSort, cursor: string | null): SkinMCPage | null {
  const key = pageKey(sort, cursor);
  const hit = skinmcPages.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > SKINMC_PAGE_TTL) {
    skinmcPages.delete(key);
    return null;
  }
  return hit.page;
}

function rememberPage(sort: SkinMCSort, cursor: string | null, page: SkinMCPage) {
  if (skinmcPages.size >= SKINMC_PAGE_LIMIT) {
    const oldest = skinmcPages.keys().next().value;
    if (oldest !== undefined) skinmcPages.delete(oldest);
  }
  skinmcPages.set(pageKey(sort, cursor), { at: Date.now(), page });
}

function mergeSkinMC(current: SkinMCItem[], next: SkinMCItem[]): SkinMCItem[] {
  const seen = new Set(current.map((item) => item.id));
  return [...current, ...next.filter((item) => !seen.has(item.id))];
}

/**
 * Card textures come from the main process (which keeps them on disk) as data URLs. Measured, a
 * skin is a 2 KB PNG behind an ~0.8 s round trip, so a warm tile costs ~3 ms instead of that.
 */
function loadSkinmcThumb(id: string): Promise<string | null> {
  if (skinmcThumbs.has(id)) return Promise.resolve(skinmcThumbs.get(id) ?? null);
  const running = skinmcThumbJobs.get(id);
  if (running) return running;
  const job = call<string | null>('skins:skinmc-thumb', id)
    .then((dataUrl) => dataUrl || null)
    .catch(() => null)
    .then((dataUrl) => {
      if (skinmcThumbs.size >= SKINMC_THUMB_LIMIT) {
        const oldest = skinmcThumbs.keys().next().value;
        if (oldest !== undefined) skinmcThumbs.delete(oldest);
      }
      skinmcThumbs.set(id, dataUrl);
      skinmcThumbJobs.delete(id);
      return dataUrl;
    });
  skinmcThumbJobs.set(id, job);
  return job;
}

/** A socket that never answers must not leave the grid spinning forever. */
function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * One SkinMC card. The figure and its texture only mount once the card scrolls near the viewport:
 * a 36-card page used to build ~2,700 transformed nodes (~77 per figure) and fetch a PNG per skin
 * all at once the moment the tab opened, which is what made browsing feel like the window had hung.
 */
const SkinmcTile = memo(function SkinmcTile({
  item,
  active,
  onOpen
}: {
  item: SkinMCItem;
  active: boolean;
  onOpen: (item: SkinMCItem) => void;
}) {
  const holder = useRef<HTMLButtonElement | null>(null);
  // Always viewport-gated, even when the texture is already cached: a warm page must not mount
  // every figure at once, which is exactly the stall this replaced.
  const [near, setNear] = useState(false);
  const [thumb, setThumb] = useState<string | null>(null);

  useEffect(() => {
    if (near) return;
    const el = holder.current;
    if (!el) return;
    const scroll = document.querySelector('.main');
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { root: scroll instanceof HTMLElement ? scroll : null, rootMargin: '320px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [near]);

  useEffect(() => {
    if (!near) return;
    const cached = skinmcThumbs.get(item.id);
    if (cached) {
      setThumb(cached);
      return;
    }
    let alive = true;
    loadSkinmcThumb(item.id).then((dataUrl) => {
      if (alive) setThumb(dataUrl);
    });
    return () => {
      alive = false;
    };
  }, [near, item.id]);

  return (
    <button
      ref={holder}
      className={`cos-tile sm ${active ? 'selected' : ''}`}
      onClick={() => onOpen(item)}
      title={`${item.name} — click to preview`}
    >
      <span className="cos-tile-art">
        {thumb ? (
          <SkinFigure3D skin={thumb} height={92} />
        ) : (
          <span
            className="cos-tile-placeholder"
            style={{ width: 46, height: 92, borderRadius: 10, background: 'rgba(255, 255, 255, 0.06)' }}
            aria-hidden="true"
          />
        )}
      </span>
      <span className="cos-tile-meta">
        <strong>{item.name}</strong>
        <span>SkinMC creator</span>
      </span>
      <span className="cos-tile-check">
        <Icon.Check size={12} />
      </span>
    </button>
  );
});

export function SkinsView() {
  const { state, run, notify } = useApp();
  const textures = useLibraryTextures(state.skins, state.capes, state.elytras);
  const [tab, setTab] = useState<Tab>('library');
  const [selected, setSelected] = useState<Selection | null>(null);
  const [accountTextures, setAccountTextures] = useState<AccountTextures | null>(null);
  const [model, setModel] = useState<'auto' | 'classic' | 'slim'>('auto');
  const [applying, setApplying] = useState(false);
  const [importing, setImporting] = useState(false);

  const [lookupName, setLookupName] = useState('');
  const [looking, setLooking] = useState(false);
  const [lookup, setLookup] = useState<LookupResult | null>(null);

  const [skinmc, setSkinmc] = useState<{ items: SkinMCItem[]; cursor: string | null; sort: SkinMCSort } | null>(null);
  const [skinmcSort, setSkinmcSort] = useState<SkinMCSort>('latest');
  const [skinmcBusy, setSkinmcBusy] = useState(false);
  const [skinmcError, setSkinmcError] = useState<string | null>(null);
  const [skinmcPicked, setSkinmcPicked] = useState<string | null>(null);
  /** Bumped per request so a slow older answer can never overwrite a newer one. */
  const skinmcRequest = useRef(0);
  /** Requests already on the wire, so repeat asks share one instead of starting another. */
  const skinmcJobs = useRef(new Map<string, Promise<SkinMCPage>>());

  const [urlInput, setUrlInput] = useState('');
  const [busyUrl, setBusyUrl] = useState(false);

  const account = state.accounts.find((a) => a.id === state.activeAccountId) || null;

  // The active account is the default selection, exactly like the launcher shows your own skin first.
  useEffect(() => {
    if (!account) {
      setAccountTextures(null);
      setSelected(null);
      return;
    }
    setModel(account.localSkinModel ?? 'auto');
    call<AccountTextures>('skins:account-textures', account.id)
      .then((textures) => {
        setAccountTextures(textures);
        if (textures.skin) {
          setSelected({
            name: account.name,
            dataUrl: textures.skin,
            model: textures.model,
            source: account.type === 'offline' ? 'Offline account' : 'Microsoft account'
          });
        }
      })
      .catch(() => setAccountTextures(null));
  }, [account?.id, account?.localSkin, account?.uuid]);

  const activeSkin = selected?.dataUrl || null;
  /** "Auto" lets the figure read Steve or Alex from the texture itself. */
  const resolvedModel = model === 'auto' ? undefined : model;

  const appliedHere = useMemo(() => {
    if (!accountTextures?.skin || !activeSkin) return false;
    return accountTextures.skin === activeSkin;
  }, [accountTextures?.skin, activeSkin]);

  const pickLibrary = (entry: TextureEntry) => {
    setSelected({
      name: entry.name,
      dataUrl: entry.dataUrl,
      model: entry.model,
      source: entry.source || 'Library',
      libraryId: entry.id
    });
    setModel(entry.model ?? 'auto');
  };

  const doLookup = async (name: string) => {
    if (!name.trim()) return;
    setLooking(true);
    try {
      const res = await call<LookupResult>('skins:lookup', name.trim());
      setLookup(res);
      if (res.skinDataUrl) {
        setSelected({
          name: res.profile.name,
          dataUrl: res.skinDataUrl,
          model: res.textures.model,
          source: 'Mojang lookup'
        });
        setModel(res.textures.model);
      }
    } catch (err) {
      notify('error', cleanError(err));
    } finally {
      setLooking(false);
    }
  };

  /** SkinMC pages with a cursor token, so "more" carries the previous page's token forward. */
  const loadSkinMC = useCallback(async (sort: SkinMCSort, cursor: string | null = null, append = false) => {
    const id = ++skinmcRequest.current;
    setSkinmcError(null);

    const cached = recallPage(sort, cursor);
    if (cached) {
      setSkinmc((prev) => ({
        items: append && prev ? mergeSkinMC(prev.items, cached.items) : cached.items,
        cursor: cached.cursor,
        sort
      }));
      setSkinmcBusy(false);
      return;
    }

    const key = pageKey(sort, cursor);
    let job = skinmcJobs.current.get(key);
    if (!job) {
      job = withTimeout(
        call<SkinMCPage>('skins:skinmc', { sort, cursor }),
        SKINMC_BROWSE_TIMEOUT,
        'SkinMC took too long to answer'
      ).finally(() => skinmcJobs.current.delete(key));
      skinmcJobs.current.set(key, job);
    }

    setSkinmcBusy(true);
    try {
      const page = (await job) || { items: [], cursor: null };
      if (id !== skinmcRequest.current) return;
      if (page.error) {
        setSkinmcError(page.error);
        // Keep the last good grid; only fall back to an empty one when there is nothing to show.
        if (!page.items.length) {
          setSkinmc({ items: [], cursor: page.cursor, sort });
          return;
        }
      } else {
        rememberPage(sort, cursor, page);
      }
      setSkinmc((prev) => ({
        items: append && prev ? mergeSkinMC(prev.items, page.items) : page.items,
        cursor: page.cursor,
        sort
      }));
    } catch (err) {
      if (id !== skinmcRequest.current) return;
      setSkinmcError(cleanError(err));
    } finally {
      if (id === skinmcRequest.current) setSkinmcBusy(false);
    }
  }, []);

  useEffect(() => {
    if (tab !== 'skinmc') return;
    if (skinmc && skinmc.sort === skinmcSort) {
      // The grid already shows this sort: anything still in flight belongs to a sort the user
      // has left, so its answer is dropped instead of replacing what is on screen.
      skinmcRequest.current++;
      return;
    }
    // A short debounce turns rapid Latest → Popular → Latest clicking into a single request.
    const timer = setTimeout(() => void loadSkinMC(skinmcSort), 180);
    return () => clearTimeout(timer);
  }, [tab, skinmc, skinmcSort, loadSkinMC]);

  const applySkin = async () => {
    if (!account) {
      notify('error', 'Add an account first');
      return;
    }
    if (!activeSkin) {
      notify('error', 'Pick a skin first');
      return;
    }
    setApplying(true);
    const finalModel = resolvedModel ?? selected?.model ?? (await detectSkinModel(activeSkin));
    let ok: unknown;
    if (account.type === 'microsoft') {
      ok = await run('Uploading skin', () => call('skins:apply', { accountId: account.id, dataUrl: activeSkin, model: finalModel }));
      if (ok) notify('success', 'Skin uploaded to your Mojang account');
    } else {
      ok = await run('Applying local skin', () =>
        call('skins:apply-local', { accountId: account.id, kind: 'skin', dataUrl: activeSkin, model: finalModel })
      );
      if (ok) {
        setAccountTextures((prev) => ({ skin: activeSkin, cape: prev?.cape ?? null, model: finalModel }));
        notify('success', `${account.name} now wears this skin in Infinity`);
      }
    }
    setApplying(false);
  };

  const removeFromAccount = async () => {
    if (!account) return;
    if (account.type === 'microsoft') {
      notify('info', 'Mojang has no API to reset an uploaded skin — pick another skin to replace it.');
      return;
    }
    const ok = await run('Removing local skin', () => call('skins:clear-local', { accountId: account.id, kind: 'skin' }));
    if (ok) {
      setAccountTextures((prev) => (prev ? { ...prev, skin: null } : prev));
      setSelected(null);
      notify('success', 'Local skin removed — this account is back to the default look');
    }
  };

  const saveToLibrary = async (dataUrl?: string | null, name?: string, source = 'Local') => {
    const source_url = dataUrl || activeSkin;
    if (!source_url) {
      notify('error', 'Pick a skin first');
      return;
    }
    const entry: TextureEntry = {
      id: `skin-${Date.now()}`,
      name: name || selected?.name || 'Skin',
      kind: 'skin',
      dataUrl: source_url,
      model: selected?.model ?? (await detectSkinModel(source_url)),
      source
    };
    const saved = await run('Saving skin', () => call<TextureEntry>('skins:save', entry));
    if (saved) {
      setSelected({ name: saved.name, dataUrl: saved.dataUrl, model: saved.model, source: saved.source || 'Library', libraryId: saved.id });
      notify('success', 'Skin saved to your library');
    }
  };

  const importFile = async () => {
    setImporting(true);
    try {
      const file = await call<{ name: string; dataUrl: string } | null>('skins:import', 'skin');
      if (!file) return;
      const model = await detectSkinModel(file.dataUrl);
      const entry: TextureEntry = {
        id: `skin-${Date.now()}`,
        name: file.name,
        kind: 'skin',
        dataUrl: file.dataUrl,
        model,
        source: 'Local'
      };
      const saved = await run('Importing skin', () => call<TextureEntry>('skins:save', entry));
      if (saved) {
        setSelected({ name: saved.name, dataUrl: saved.dataUrl, model: saved.model, source: 'Local', libraryId: saved.id });
        setModel(saved.model ?? 'auto');
        notify('success', `${saved.name} imported`);
      }
    } catch (err) {
      notify('error', cleanError(err));
    } finally {
      setImporting(false);
    }
  };

  const addFromUrl = async (raw?: string, save = true) => {
    const url = (raw ?? urlInput).trim();
    if (!url) {
      notify('info', 'Paste a SkinMC profile link or a direct PNG URL');
      return;
    }
    setBusyUrl(true);
    try {
      const texture = await call<{ name: string; dataUrl: string; source: string }>('skins:from-url', url);
      const model = await detectSkinModel(texture.dataUrl);
      setSelected({ name: texture.name, dataUrl: texture.dataUrl, model, source: texture.source });
      setModel(model);
      if (save) {
        const entry: TextureEntry = {
          id: `skin-${Date.now()}`,
          name: texture.name,
          kind: 'skin',
          dataUrl: texture.dataUrl,
          model,
          source: texture.source
        };
        const saved = await run('Saving skin', () => call<TextureEntry>('skins:save', entry));
        if (saved) setSelected({ name: saved.name, dataUrl: saved.dataUrl, model, source: texture.source, libraryId: saved.id });
      }
      setUrlInput('');
      notify('success', `Skin loaded from ${texture.source}`);
    } catch (err) {
      notify('error', cleanError(err));
    } finally {
      setBusyUrl(false);
    }
  };

  /** Kept in a ref so the memoized cards keep one stable click handler identity. */
  const addFromUrlRef = useRef(addFromUrl);
  addFromUrlRef.current = addFromUrl;

  const pickSkinmc = useCallback((item: SkinMCItem) => {
    setSkinmcPicked(item.id);
    void addFromUrlRef.current(item.pageUrl, false);
  }, []);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Skins</h1>
          <p className="muted">Pick a skin, check it on the turntable, then wear it. Everything renders on your PC.</p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" onClick={importFile} disabled={importing}>
            {importing ? <Spinner size={14} /> : <Icon.Plus size={16} />} Import PNG
          </button>
          <button className="primary" onClick={() => saveToLibrary()} disabled={!activeSkin}>
            <Icon.Download size={16} /> Save to library
          </button>
        </div>
      </div>

      <div className="cos-layout">
        <aside className="cos-stage-card">
          <div className="skin-stage cos-stage">
            <div className="skin-glow" />
            {activeSkin ? (
              <SkinFigure3D
                skin={activeSkin}
                cape={equippedCape(state.settings.cosmeticLoadout) || accountTextures?.cape}
                height={244}
                model={resolvedModel}
                cosmetics={equippedLook(state.settings.cosmeticLoadout)}
              />
            ) : (
              <div className="skin-missing">
                <Icon.Shirt size={32} />
                <strong>No skin selected</strong>
                <span>Import a PNG or pick one from the library.</span>
              </div>
            )}
          </div>
          <p className="skin3d-hint">Drag to rotate · double-click to reset</p>

          <div className="cos-stage-meta">
            <div className="skin-name">
              {activeSkin && <SkinHead src={activeSkin} size={26} />}
              <div>
                <strong>{selected?.name || account?.name || 'Steve'}</strong>
                <span>{selected?.source || (account ? 'Your account' : 'Guest')}</span>
              </div>
            </div>
            {appliedHere && <span className="cos-badge ok">Worn now</span>}
          </div>

          <div className="cos-field">
            <span className="cos-label">Arm model</span>
            <div className="model-switch">
              <button className={model === 'auto' ? 'active' : ''} onClick={() => setModel('auto')}>Auto</button>
              <button className={model === 'classic' ? 'active' : ''} onClick={() => setModel('classic')}>Classic</button>
              <button className={model === 'slim' ? 'active' : ''} onClick={() => setModel('slim')}>Slim</button>
            </div>
          </div>

          <div className="cos-stage-actions">
            <button className="primary" onClick={applySkin} disabled={!activeSkin || applying}>
              {applying ? <Spinner size={13} /> : <Icon.Check size={14} />} Apply to {account?.name || 'account'}
            </button>
            <div className="row-actions">
              <button className="ghost small" onClick={removeFromAccount} disabled={!account}>
                <Icon.Trash size={13} /> Remove from account
              </button>
              {selected?.libraryId && (
                <button
                  className="ghost small"
                  onClick={() => run('Removing skin', () => call('skins:remove', { id: selected.libraryId, kind: 'skin' }))}
                >
                  <Icon.Close size={13} /> Remove from library
                </button>
              )}
            </div>
          </div>

          <p className="cos-note">
            {account?.type === 'offline'
              ? 'Offline accounts keep their skin inside Infinity. Vanilla servers show Mojang-verified skins only.'
              : account
              ? 'Uploaded straight to Mojang, so other players see it too. Skin changes can take a minute to show.'
              : 'Sign in or create an offline account to wear a skin.'}
          </p>
        </aside>

        <section className="cos-main">
          <div className="type-tabs">
            <button className={tab === 'library' ? 'active' : ''} onClick={() => setTab('library')}>
              Library ({state.skins.length})
            </button>
            <button className={tab === 'skinmc' ? 'active' : ''} onClick={() => setTab('skinmc')}>
              SkinMC
            </button>
            <button className={tab === 'players' ? 'active' : ''} onClick={() => setTab('players')}>
              Players
            </button>
          </div>

          {tab === 'library' && (
            <>
              <div className="filter-bar">
                <label className="search grow">
                  <Icon.Link size={15} />
                  <input
                    placeholder="Paste a SkinMC skin link or a direct PNG URL"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addFromUrl()}
                  />
                </label>
                <button className="ghost" onClick={() => addFromUrl()} disabled={busyUrl}>
                  {busyUrl ? <Spinner size={13} /> : <Icon.Plus size={14} />} Add from link
                </button>
              </div>

              {state.skins.length === 0 ? (
                <div className="big-empty wide">
                  <Icon.Shirt size={30} />
                  <strong>Your skin library is empty</strong>
                  <p>Import a PNG, browse SkinMC, or save a player's skin. There is no cap.</p>
                  <div className="row-actions">
                    <button className="primary" onClick={importFile}>
                      <Icon.Plus size={15} /> Import skin
                    </button>
                    <button className="ghost" onClick={() => setTab('skinmc')}>
                      <Icon.Compass size={15} /> Browse SkinMC
                    </button>
                  </div>
                </div>
              ) : (
                <div className="cos-grid">
                  {withPictures(state.skins, textures.skins).map((entry) => (
                    <button
                      key={entry.id}
                      className={`cos-tile ${selected?.libraryId === entry.id ? 'selected' : ''}`}
                      onClick={() => pickLibrary(entry)}
                    >
                      <span className="cos-tile-art">
                        <SkinFigure3D skin={entry.dataUrl} height={96} model={entry.model} />
                      </span>
                      <span className="cos-tile-meta">
                        <strong>{entry.name}</strong>
                        <span>
                          {entry.model === 'slim' ? 'Slim' : 'Classic'}
                          {entry.source ? ` · ${entry.source}` : ''}
                        </span>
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
                          run('Removing skin', () => call('skins:remove', { id: entry.id, kind: 'skin' })).then(() => {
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

          {tab === 'skinmc' && (
            <div className="cos-browse">
              <div className="filter-bar">
                <div className="model-switch">
                  {(['latest', 'popular', 'random'] as const).map((sort) => (
                    <button
                      key={sort}
                      className={skinmcSort === sort ? 'active' : ''}
                      onClick={() => {
                        if (skinmcSort === sort) return;
                        setSkinmcSort(sort);
                      }}
                    >
                      {sort === 'latest' ? 'Latest' : sort === 'popular' ? 'Popular' : 'Surprise me'}
                    </button>
                  ))}
                </div>
                <div className="spacer" />
                <span className="muted small-note">Browsing skinmc.net — pick a skin to preview it</span>
              </div>

              {skinmcBusy && (
                <div className="cos-loading">
                  <Spinner size={18} /> Loading skins from SkinMC…
                </div>
              )}

              {!skinmcBusy && skinmcError && !!skinmc?.items.length && (
                <div className="inline-error">
                  <Icon.Close size={14} /> {skinmcError} — showing the last page SkinMC returned.
                </div>
              )}

              {!skinmcBusy && skinmcError && !skinmc?.items.length && (
                <div className="big-empty wide">
                  <Icon.Compass size={28} />
                  <strong>SkinMC did not answer</strong>
                  <p>{skinmcError}</p>
                  <button className="ghost" onClick={() => loadSkinMC(skinmcSort)}>
                    <Icon.Refresh size={15} /> Try again
                  </button>
                </div>
              )}

              {!skinmcBusy && !skinmcError && skinmc && skinmc.items.length === 0 && (
                <div className="big-empty wide">
                  <Icon.Compass size={28} />
                  <strong>No skins on that page</strong>
                  <p>SkinMC returned an empty page. Try another sort or start over.</p>
                  <button className="ghost" onClick={() => loadSkinMC(skinmcSort)}>
                    <Icon.Refresh size={15} /> Try again
                  </button>
                </div>
              )}

              {!skinmcBusy && skinmc && skinmc.items.length > 0 && (
                <>
                  <div className="cos-grid dense">
                    {skinmc.items.map((item) => (
                      <SkinmcTile key={item.id} item={item} active={skinmcPicked === item.id} onOpen={pickSkinmc} />
                    ))}
                  </div>
                  <div className="cos-pager">
                    <span className="muted">{skinmc.items.length} skins</span>
                    <div className="spacer" />
                    {skinmc.cursor ? (
                      <button
                        className="ghost small"
                        disabled={skinmcBusy}
                        onClick={() => loadSkinMC(skinmcSort, skinmc.cursor, true)}
                      >
                        Load more <Icon.Chevron size={13} />
                      </button>
                    ) : (
                      <button className="ghost small" disabled={skinmcBusy} onClick={() => { setSkinmc(null); loadSkinMC(skinmcSort); }}>
                        <Icon.Refresh size={13} /> Start over
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'players' && (
            <div className="cos-browse">
              <div className="filter-bar">
                <label className="search grow">
                  <Icon.Search size={15} />
                  <input
                    placeholder="Minecraft username or UUID"
                    value={lookupName}
                    onChange={(e) => setLookupName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && doLookup(lookupName)}
                  />
                </label>
                <button className="primary" onClick={() => doLookup(lookupName)} disabled={looking}>
                  {looking ? <Spinner size={14} /> : <Icon.Search size={14} />} Look up
                </button>
              </div>

              <div className="chips wrap">
                <span className="muted">Try:</span>
                {FEATURED.map((name) => (
                  <button
                    key={name}
                    className="chip soft clickable"
                    onClick={() => {
                      setLookupName(name);
                      doLookup(name);
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>

              {lookup ? (
                <div className="lookup-result">
                  <div className="lookup-textures">
                    <div className="texture-box">
                      {lookup.skinDataUrl ? (
                        <SkinFigure3D skin={lookup.skinDataUrl} cape={lookup.capeDataUrl} height={104} model={lookup.textures.model} />
                      ) : (
                        <div className="texture-placeholder">
                          <Icon.Shirt size={22} />
                        </div>
                      )}
                      <span>Rendered from the skin file</span>
                    </div>
                    <div className="texture-box">
                      {lookup.skinDataUrl ? <img className="skin-raw" src={lookup.skinDataUrl} alt="" /> : <div className="texture-placeholder"><Icon.Shirt size={22} /></div>}
                      <span>Skin texture</span>
                    </div>
                    <div className="texture-box">
                      {lookup.capeDataUrl ? (
                        <img className="cape-raw" src={lookup.capeDataUrl} alt="" />
                      ) : (
                        <div className="texture-placeholder">
                          <Icon.Cube size={22} />
                        </div>
                      )}
                      <span>{lookup.capeDataUrl ? 'Cape texture' : 'No cape'}</span>
                    </div>
                  </div>
                  <div className="lookup-actions">
                    <button className="primary small" onClick={() => saveToLibrary(lookup.skinDataUrl, lookup.profile.name, 'Mojang')} disabled={!lookup.skinDataUrl}>
                      <Icon.Plus size={13} /> Save skin to library
                    </button>
                    <button
                      className="ghost small"
                      onClick={async () => {
                        if (!lookup.capeDataUrl) return;
                        const entry: TextureEntry = {
                          id: `cape-${Date.now()}`,
                          name: `${lookup.profile.name} cape`,
                          kind: 'cape',
                          dataUrl: lookup.capeDataUrl,
                          source: 'Mojang'
                        };
                        await run('Saving cape', () => call('skins:save', entry));
                        notify('success', 'Cape saved — open the Capes tab to wear it');
                      }}
                      disabled={!lookup.capeDataUrl}
                    >
                      <Icon.Cube size={13} /> Save cape
                    </button>
                    <button className="ghost small" onClick={() => saveToLibrary(lookup.skinDataUrl, lookup.profile.name, 'Mojang')} disabled={!lookup.skinDataUrl}>
                      <Icon.Download size={13} /> Add to my library
                    </button>
                  </div>
                </div>
              ) : (
                <div className="big-empty wide">
                  <Icon.Search size={28} />
                  <strong>Look up any Java player</strong>
                  <p>Skins and capes come from Mojang, with a mirror when their API rate limits us.</p>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
