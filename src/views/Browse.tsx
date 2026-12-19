import { useCallback, useDeferredValue, useEffect, useRef, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call, formatNumber, loaderLabel, relativeTime } from '../lib/api';
import { Icon } from '../components/Icons';
import { Modal, Spinner } from '../components/Modal';
import type { ModrinthHit, ProjectType, VersionInfo } from '../lib/types';

const TYPES: { id: ProjectType; label: string }[] = [
  { id: 'mod', label: 'Mods' },
  { id: 'resourcepack', label: 'Resource packs' },
  { id: 'shader', label: 'Shaders' },
  { id: 'modpack', label: 'Modpacks' },
  { id: 'plugin', label: 'Plugins' },
  { id: 'datapack', label: 'Data packs' }
];

type Source = 'modrinth' | 'curseforge' | 'skinmc';

const PAGE_SIZE = 30;

interface CurseHit {
  id: number;
  name: string;
  slug: string;
  summary: string;
  downloadCount: number;
  logo?: { thumbnailUrl: string };
  latestFiles?: any[];
}

export function BrowseView({
  initialType,
  initialQuery
}: { initialType?: ProjectType; initialQuery?: string } = {}) {
  const { state, run, notify } = useApp();
  const [type, setType] = useState<ProjectType>(initialType ?? 'mod');
  const [source, setSource] = useState<Source>('modrinth');
  const [query, setQuery] = useState(initialQuery ?? '');
  // Typing stays instant: the pricey network search only runs on the settled text.
  const deferredQuery = useDeferredValue(query);
  const [gameVersion, setGameVersion] = useState('');
  const [loader, setLoader] = useState('');
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [hits, setHits] = useState<ModrinthHit[]>([]);
  const [curseHits, setCurseHits] = useState<CurseHit[]>([]);
  const [skinmcItems, setSkinmcItems] = useState<{ slug: string; title: string; pageUrl: string; kind: string }[]>([]);
  const [skinmcError, setSkinmcError] = useState<string | null>(null);
  const [skinmcLoading, setSkinmcLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<ModrinthHit | null>(null);
  const [curseMode, setCurseMode] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestId = useRef(0);
  const [installed, setInstalled] = useState<Record<string, boolean>>({});
  const [installing, setInstalling] = useState<string | null>(null);
  const [curseDone, setCurseDone] = useState<Record<number, boolean>>({});
  const [curseBusy, setCurseBusy] = useState<number | null>(null);

  const target = state.instances.find((i) => i.id === state.selectedInstanceId) || state.instances[0] || null;

  useEffect(() => {
    call<{ versions: VersionInfo[] }>('app:versions')
      .then((d) => setVersions(d.versions.filter((v) => v.type === 'release').slice(0, 80)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (target) {
      setGameVersion((v) => v || target.mcVersion);
      setLoader((l) => l || (target.loader === 'vanilla' ? '' : target.loader));
    }
  }, [target]);

  const loadSkinmc = useCallback(
    async (kind: string) => {
      setSkinmcLoading(true);
      setSkinmcError(null);
      try {
        const result = (await call<{ items: { slug: string; title: string; pageUrl: string; kind: string }[]; error?: string }>('skinmc:content', kind)) ?? { items: [] };
        if (result.items) {
          setSkinmcItems(result.items);
        } else {
          setSkinmcItems([]);
          setSkinmcError(result.error || 'SkinMC did not return results');
        }
      } catch (err) {
        setSkinmcError((err as Error).message);
      } finally {
        setSkinmcLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (source === 'skinmc') {
      loadSkinmc(type);
    }
  }, [source, type]);

  const fetchPage = useCallback(
    async (offset: number) => {
      if (source === 'modrinth') {
        // A failed or empty IPC result arrives as null; dereferencing it was what produced the
        // "Cannot read properties of null (reading 'hits')" crash, so normalise it first.
        const data =
          (await call<{ hits: ModrinthHit[]; total_hits?: number }>('modrinth:search', {
            query: deferredQuery,
            type,
            loader: type === 'mod' || type === 'modpack' ? loader : '',
            gameVersion: type === 'plugin' || type === 'datapack' ? '' : gameVersion,
            offset,
            limit: PAGE_SIZE
          })) ?? ({} as { hits: ModrinthHit[]; total_hits?: number });
        return { hits: data.hits || [], total: data.total_hits ?? offset + (data.hits || []).length };
      }
      if (source === 'skinmc') {
        const result =
          (await call<{ items: { slug: string; title: string; pageUrl: string; kind: string }[]; error?: string }>('skinmc:content', type)) ?? { items: [] };
        const items = (result.items || []).map((item: any) => ({ project_id: item.slug, title: item.title, icon_url: null, author: '', description: '', downloads: 0, categories: [], date_modified: '' }));
        return { hits: items, total: items.length > 0 ? items.length : 0 };
      }
      const data =
        (await call<{ hits: CurseHit[]; total?: number }>('curseforge:search', {
          query: deferredQuery,
          type,
          gameVersion,
          loader,
          offset
        })) ?? ({} as { hits: CurseHit[]; total?: number });
      return { hits: data.hits || [], total: data.total ?? offset + (data.hits || []).length };
    },
    [source, deferredQuery, type, loader, gameVersion]
  );



  // A new filter set restarts the list; scrolling down appends the next page.
  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    setLoadingMore(false);
    setError(null);
    // Leaving the SkinMC source must not leave its items mixed into the next Modrinth/CurseForge list.
    if (source !== 'skinmc') setSkinmcItems([]);
    const timer = setTimeout(async () => {
      try {
        const page = await fetchPage(0);
        if (id !== requestId.current) return;
        if (source === 'modrinth') setHits((page.hits as ModrinthHit[]));
        else if (source === 'curseforge') setCurseHits((page.hits as unknown as CurseHit[]));
        else setSkinmcItems((page.hits as any[]).map((hit: any) => hit));
        setTotal(source === 'skinmc' ? (page.hits as any[]).length : page.total);
        setCurseMode(source === 'curseforge');
      } catch (err) {
        if (id !== requestId.current) return;
        setError((err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
        setHits([]);
        setTotal(0);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [fetchPage, source]);

  const shown = curseMode ? curseHits : skinmcItems.length > 0 ? skinmcItems : hits;
  const hasMore = !loading && !error && shown.length < total;

  const loadMore = useCallback(async () => {
    if (loading || loadingMore || !hasMore) return;
    const id = requestId.current;
    setLoadingMore(true);
    try {
      const page = await fetchPage(shown.length);
      if (id !== requestId.current) return;
      if (source === 'modrinth') setHits((prev) => [...prev, ...(page.hits as ModrinthHit[])]);
      else setCurseHits((prev) => [...prev, ...(page.hits as unknown as CurseHit[])]);
      setTotal(page.total);
    } catch (err) {
      if (id === requestId.current) {
        setError((err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
      }
    } finally {
      if (id === requestId.current) setLoadingMore(false);
    }
  }, [loading, loadingMore, hasMore, fetchPage, shown.length, source]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const root = document.querySelector('.main');
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadMore();
      },
      { root: root instanceof HTMLElement ? root : null, rootMargin: '600px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  const showsLoader = type === 'mod' || type === 'modpack';
  const targetId = target?.id || 'new';
  const keyFor = (hit: ModrinthHit) => `${targetId}:${type}:${hit.project_id}`;

  /** One install per project: the button locks into "Installed" after the first success. */
  const runInstall = async (hit: ModrinthHit) => {
    const key = keyFor(hit);
    if (installed[key] || installing === key) return;
    setInstalling(key);
    const done = await install(hit, type, run, notify);
    setInstalling(null);
    if (done) setInstalled((prev) => ({ ...prev, [key]: true }));
  };

  const runCurseInstall = async (hit: CurseHit) => {
    if (!target) {
      notify('error', 'Create an instance first');
      return;
    }
    if (curseDone[hit.id] || curseBusy === hit.id) return;
    setCurseBusy(hit.id);
    const res = await run('Installing from CurseForge', () =>
      call<{ alreadyInstalled?: boolean }>('curseforge:install', { instanceId: target.id, mod: hit, type })
    );
    setCurseBusy(null);
    if (res) {
      setCurseDone((prev) => ({ ...prev, [hit.id]: true }));
      notify('success', res.alreadyInstalled ? `${hit.name} is already installed` : `${hit.name} installed`);
    }
  };

  return (
    <div className="page browse-page">
      <header className="bw-hero">
        <div className="bw-hero-text">
          <span className="bw-kicker">
            <Icon.Search size={12} /> Content library
          </span>
          <h1>Browse</h1>
          <p>
            {target ? (
              <>
                Install into <strong className="accent-text">{target.name}</strong>
                <span className="bw-sep">·</span>
                {target.mcVersion}
                <span className="bw-sep">·</span>
                {loaderLabel(target.loader)}
              </>
            ) : (
              'Create an instance to install content'
            )}
          </p>
        </div>
        <div className="bw-sources">
          <button className={source === 'modrinth' ? 'active' : ''} onClick={() => setSource('modrinth')}>
            <Icon.Cube size={14} /> Modrinth
          </button>
          <button className={source === 'curseforge' ? 'active' : ''} onClick={() => setSource('curseforge')}>
            <Icon.Sparkles size={14} /> CurseForge
          </button>
          <button className={source === 'skinmc' ? 'active' : ''} onClick={() => setSource('skinmc')}>
            <Icon.Palette size={14} /> SkinMC
          </button>
        </div>
      </header>

      <div className="bw-bar">
        <label className="bw-search">
          <Icon.Search size={15} />
          <input
            placeholder={`Search ${TYPES.find((t) => t.id === type)?.label.toLowerCase()}`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button className="bw-clear" onClick={() => setQuery('')} aria-label="Clear search" type="button">
              <Icon.Close size={12} />
            </button>
          )}
        </label>
        <select value={gameVersion} onChange={(e) => setGameVersion(e.target.value)} aria-label="Game version">
          <option value="">All versions</option>
          {versions.map((v) => (
            <option key={v.id} value={v.id}>
              {v.id}
            </option>
          ))}
        </select>
        {showsLoader && (
          <select value={loader} onChange={(e) => setLoader(e.target.value)} aria-label="Mod loader">
            <option value="">Any loader</option>
            <option value="fabric">Fabric</option>
            <option value="quilt">Quilt</option>
            <option value="forge">Forge</option>
            <option value="neoforge">NeoForge</option>
          </select>
        )}
      </div>

      <div className="bw-types">
        {TYPES.map((t) => (
          <button key={t.id} className={type === t.id ? 'active' : ''} onClick={() => setType(t.id)}>
            {t.label}
          </button>
        ))}
        <span className="bw-count">
          {loading ? 'Searching…' : `${formatNumber(total)} results`}
        </span>
      </div>

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} /> {error}
        </div>
      )}

      {loading ? (
        <div className="loading-block">
          <Spinner size={20} /> {source === 'skinmc' ? 'Reading SkinMC…' : source === 'modrinth' ? 'Searching Modrinth' : 'Searching CurseForge'}…
        </div>
      ) : (
        <div className="result-grid">
          {!curseMode && !skinmcItems.length &&
            hits.map((hit) => (
              <div key={hit.project_id} className="result-card bw-card" onClick={() => setDetail(hit)}>
                <div className="result-icon">
                  {hit.icon_url ? (
                    <img src={hit.icon_url} alt="" loading="lazy" decoding="async" />
                  ) : (
                    <Icon.Cube size={22} />
                  )}
                </div>
                <div className="result-body">
                  <div className="result-title">
                    <strong>{hit.title}</strong>
                    <span className="result-author">by {hit.author}</span>
                  </div>
                  <p className="result-desc">{hit.description}</p>
                  <div className="result-foot">
                    <span>
                      <Icon.Download size={12} /> {formatNumber(hit.downloads)}
                    </span>
                    <span className="dot-sep" />
                    <span>{hit.categories.filter((c) => !['fabric', 'quilt', 'forge', 'neoforge'].includes(c)).slice(0, 2).join(', ')}</span>
                    <span className="spacer" />
                    <span className="muted">{relativeTime(hit.date_modified)}</span>
                  </div>
                </div>
                <button
                  className={`install-btn ${installed[keyFor(hit)] ? 'installed' : ''}`}
                  disabled={installing === keyFor(hit)}
                  onClick={(e) => {
                    e.stopPropagation();
                    void runInstall(hit);
                  }}
                >
                  {installed[keyFor(hit)] ? (
                    <>
                      <Icon.Check size={13} /> Installed
                    </>
                  ) : installing === keyFor(hit) ? (
                    <>
                      <Spinner size={12} /> Installing
                    </>
                  ) : (
                    <>
                      <Icon.Plus size={13} /> Install
                    </>
                  )}
                </button>
              </div>
            ))}

          {skinmcItems.length > 0 &&
            skinmcItems.map((item: any) => (
              <div key={item.slug} className="result-card bw-card">
                <div className="result-body">
                  <div className="result-title">
                    <strong>{item.title}</strong>
                  </div>
                  <p className="result-desc">{item.kind === 'resourcepack' ? 'Resource pack' : item.kind === 'modpack' ? 'Modpack' : item.kind === 'shader' ? 'Shader' : item.kind === 'plugin' ? 'Plugin' : item.kind === 'datapack' ? 'Data pack' : 'Mod'}</p>
                  <div className="result-foot">
                    <span>
                      <Icon.Link size={12} /> {item.pageUrl}
                    </span>
                    <span className="spacer" />
                    <button className="install-btn ghost" disabled={installing === item.slug} onClick={() => {
                      if (!target) {
                        notify('error', 'Create an instance first');
                        return;
                      }
                      setInstalling(item.slug);
                      const installType = (item.kind || 'mod') as ProjectType;
                      run(`Installing ${item.title}`, () =>
                        call('modrinth:install', { instanceId: target.id, slug: item.slug, type: installType })
                      ).then((ok) => {
                        setInstalling(null);
                        if (ok) notify('success', `${item.title} installed`);
                      });
                    }}>
                      <Icon.Plus size={13} /> Install
                    </button>
                  </div>
                </div>
              </div>
            ))}

          {curseMode &&
            curseHits.map((hit) => (
              <div key={hit.id} className="result-card bw-card">
                <div className="result-icon">
                  {hit.logo?.thumbnailUrl ? <img src={hit.logo.thumbnailUrl} alt="" loading="lazy" decoding="async" /> : <Icon.Cube size={22} />}
                </div>
                <div className="result-body">
                  <div className="result-title">
                    <strong>{hit.name}</strong>
                  </div>
                  <p className="result-desc">{hit.summary}</p>
                  <div className="result-foot">
                    <span>
                      <Icon.Download size={12} /> {formatNumber(hit.downloadCount)}
                    </span>
                  </div>
                </div>
                <button
                  className={`install-btn ${curseDone[hit.id] ? 'installed' : ''}`}
                  disabled={curseBusy === hit.id}
                  onClick={() => void runCurseInstall(hit)}
                >
                  {curseDone[hit.id] ? (
                    <>
                      <Icon.Check size={13} /> Installed
                    </>
                  ) : curseBusy === hit.id ? (
                    <>
                      <Spinner size={12} /> Installing
                    </>
                  ) : (
                    <>
                      <Icon.Plus size={13} /> Install
                    </>
                  )}
                </button>
              </div>
            ))}

          {!loading && !skinmcItems.length && shown.length === 0 && (
            <div className="big-empty wide">
              <Icon.Search size={30} />
              <strong>{error ? 'Search failed' : 'Nothing found'}</strong>
              <p>{error || 'Try a different search or clear the filters.'}</p>
            </div>
          )}

          {hasMore && (
            <div ref={sentinelRef} className="grid-sentinel">
              {loadingMore ? (
                <>
                  <Spinner size={16} /> Loading more…
                </>
              ) : (
                <button className="ghost small" onClick={() => void loadMore()}>
                  <Icon.Download size={13} /> Load more
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {detail && (
        <ProjectModal
          hit={detail}
          type={type}
          onClose={() => setDetail(null)}
          onInstalled={(hit) => setInstalled((prev) => ({ ...prev, [keyFor(hit)]: true }))}
        />
      )}
    </div>
  );
}

async function install(
  hit: ModrinthHit,
  type: ProjectType,
  run: ReturnType<typeof useApp>['run'],
  notify: ReturnType<typeof useApp>['notify']
): Promise<boolean> {
  if (type === 'modpack') {
    const res = await run(`Installing ${hit.title}`, () =>
      call<{ mcVersion: string; loader: string; alreadyInstalled?: boolean }>('modrinth:install-modpack', {
        slug: hit.slug
      })
    );
    if (!res) return false;
    notify(
      'success',
      res.alreadyInstalled
        ? `${hit.title} updated in its existing instance`
        : `${hit.title} installed as a new instance (${res.mcVersion}, ${res.loader})`
    );
    return true;
  }
  const res = await run(`Installing ${hit.title}`, async () => {
    const state = (await call<any>('state:get')) || {};
    const instances: any[] = state.instances || [];
    const instance = instances.find((i: any) => i.id === state.selectedInstanceId) || instances[0];
    if (!instance) throw new Error('Create an instance first');
    return call('modrinth:install', { instanceId: instance.id, slug: hit.slug, type });
  });
  if (!res) return false;
  notify(
    'success',
    res.alreadyInstalled
      ? `${res.title} ${res.versionName} is already installed`
      : `${res.title} ${res.versionName} installed`
  );
  return true;
}

function ProjectModal({
  hit,
  type,
  onClose,
  onInstalled
}: {
  hit: ModrinthHit;
  type: ProjectType;
  onClose: () => void;
  onInstalled: (hit: ModrinthHit) => void;
}) {
  const { run, notify, state } = useApp();
  const [versions, setVersions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [installing, setInstalling] = useState(false);
  const [instanceId, setInstanceId] = useState(
    state.selectedInstanceId || state.instances[0]?.id || ''
  );

  useEffect(() => {
    call<{ versions: any[] }>('modrinth:project', hit.slug)
      .then((d) => setVersions(d.versions || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [hit.slug]);

  const doInstall = async () => {
    if (installing) return;
    setInstalling(true);
    if (type === 'modpack') {
      const res = await run(`Installing ${hit.title}`, () =>
        call('modrinth:install-modpack', { slug: hit.slug })
      );
      setInstalling(false);
      if (res) {
        onInstalled(hit);
        notify('success', `${hit.title} installed as a new instance`);
        onClose();
      }
      return;
    }
    if (!instanceId) {
      setInstalling(false);
      notify('error', 'Create an instance first');
      return;
    }
    const res = await run(`Installing ${hit.title}`, () =>
      call('modrinth:install', { instanceId, slug: hit.slug, type })
    );
    setInstalling(false);
    if (res) {
      onInstalled(hit);
      notify('success', `${res.title} ${res.versionName} installed`);
      onClose();
    }
  };

  return (
    <Modal
      title={hit.title}
      subtitle={`by ${hit.author} · ${formatNumber(hit.downloads)} downloads`}
      onClose={onClose}
      width={700}
      footer={
        <>
          <button className="ghost" onClick={() => call('app:external', `https://modrinth.com/project/${hit.slug}`)}>
            <Icon.Link size={15} /> Open on Modrinth
          </button>
          <div className="spacer" />
          {type !== 'modpack' && state.instances.length > 0 && (
            <select value={instanceId} onChange={(e) => setInstanceId(e.target.value)}>
              {state.instances.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.mcVersion})
                </option>
              ))}
            </select>
          )}
          <button className="primary" onClick={doInstall} disabled={installing}>
            {installing ? <Spinner size={14} /> : <Icon.Download size={15} />} {installing ? 'Installing' : 'Install'}
          </button>
        </>
      }
    >
      <div className="project-detail">
        <div className="project-hero">
          <div className="project-icon">
            {hit.icon_url ? <img src={hit.icon_url} alt="" /> : <Icon.Cube size={30} />}
          </div>
          <div>
            <div className="chips wrap">
              {hit.versions.slice(0, 6).map((v) => (
                <span key={v} className="chip">
                  {v}
                </span>
              ))}
              {hit.categories.slice(0, 5).map((c) => (
                <span key={c} className="chip soft">
                  {c}
                </span>
              ))}
            </div>
          </div>
        </div>
        <p className="project-desc">{hit.description}</p>
        <h4>Versions</h4>
        {loading ? (
          <div className="loading-row">
            <Spinner /> Loading files…
          </div>
        ) : (
          <div className="version-table">
            {versions.slice(0, 10).map((v) => (
              <div key={v.id} className="version-row">
                <span className="mono">{v.version_number}</span>
                <span className="chip soft">{v.version_type}</span>
                <span className="muted">{v.game_versions?.slice(-2).join(', ')}</span>
                <span className="spacer" />
                <span className="muted">{relativeTime(v.date_published)}</span>
              </div>
            ))}
            {versions.length === 0 && <p className="muted">No versions listed.</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}
