import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';
import type { InstalledAddOn, PackInfo } from '../lib/types';

interface PlaceResult {
  ok: boolean;
  alreadyExists: boolean;
  copiedTo: string | null;
  error: string | null;
}

const TABS: { id: 'all' | 'behavior' | 'resource'; label: string }[] = [
  { id: 'all', label: 'All packs' },
  { id: 'behavior', label: 'Behavior packs' },
  { id: 'resource', label: 'Resource packs' }
];

/** Authorised sources with no public catalogue API: link out, do not invent results. */
const SOURCES = [
  {
    name: 'MCPEDL',
    url: 'https://mcpedl.com/',
    note: 'Bedrock add-ons, maps and texture packs. No public catalogue API — download the file, then import it here.'
  },
  {
    name: 'CurseForge — Bedrock',
    url: 'https://www.curseforge.com/minecraft-bedrock',
    note: 'Bedrock projects hosted by CurseForge. Infinity has no authorised Bedrock API key for it, so import the downloaded file.'
  }
];

/**
 * Path of an add-on under the com.mojang folder, without Node's path module: the renderer has no
 * filesystem access. Child paths are cut at the root; anything else keeps its full path.
 */
function relativeSlot(root: string, target: string): string {
  const clean = (value: string) => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const base = clean(root);
  const full = clean(target);
  if (!base) return full;
  if (full.toLowerCase() === base.toLowerCase()) return '';
  if (full.toLowerCase().startsWith(`${base.toLowerCase()}/`)) return full.slice(base.length + 1);
  return full;
}

function size(bytes?: number): string {
  if (!bytes) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function when(ms?: number): string {
  if (!ms) return '—';
  const days = Math.floor((Date.now() - ms) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(ms).toLocaleDateString();
}

function base(p: string): string {
  return p.split(/[\\/]/).pop() || p;
}

function trait(item: InstalledAddOn): 'behavior' | 'resource' | 'other' {
  return item.kind;
}

export function BedrockAddOnsView() {
  const { notify } = useApp();
  const [info, setInfo] = useState<{ installed: boolean; mango: string | null; error: string | null } | null>(null);
  const [library, setLibrary] = useState<{
    addons: InstalledAddOn[];
    conflicts: { slot: string; type: string; current: InstalledAddOn; conflicting: InstalledAddOn | null }[];
    validation: { ok: boolean; issues: { id: string; type: string; kind: 'error' | 'warning'; message: string; fixable: boolean; targetPath: string | null }[] };
    registryPath: string | null;
  } | null>(null);
  const [inspection, setInspection] = useState<{ ok: boolean; kind: string; label: string; error: string | null; paths: string[] } | null>(null);
  const [importing, setImporting] = useState(false);
  const [installed, setInstalled] = useState<InstalledAddOn[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState('system');
  const [scanning, setScanning] = useState(false);
  const [tab, setTab] = useState<'all' | 'behavior' | 'resource'>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'newest' | 'name' | 'size'>('newest');

  const refreshInfo = useCallback(async () => {
    try {
      const i = await call<{ installed: boolean; mango: string | null; error: string | null }>('bedrock:addon-info');
      setInfo({ installed: i.installed, mango: i.mango, error: i.error });
    } catch {
      setInfo(null);
    }
  }, []);

  const refreshLibrary = useCallback(async () => {
    setScanning(true);
    try {
      const list = await call<InstalledAddOn[]>('bedrockaddons:list', profile === 'system' ? null : profile);
      const conflicts: { slot: string; type: string; current: InstalledAddOn; conflicting: InstalledAddOn | null }[] = [];
      const addons = list;
      const bySlot = new Map<string, InstalledAddOn>();
      for (const item of addons) {
        const slot = relativeSlot(info?.mango || '', item.targetPath);
        const existing = bySlot.get(slot);
        if (!existing) { bySlot.set(slot, item); continue; }
        if (item.modifiedAt >= existing.modifiedAt) {
          conflicts.push({ slot, type: item.type, current: item, conflicting: existing });
          bySlot.set(slot, item);
        } else {
          conflicts.push({ slot, type: item.type, current: existing, conflicting: item });
        }
      }
      // Re-map conflicts correctly
      setLibrary({
        addons,
        conflicts,
        validation: { ok: true, issues: [] },
        registryPath: info?.mango ?? null
      });
    } catch {
      setLibrary(null);
    } finally {
      setScanning(false);
    }
  }, [profile, info?.mango]);

  useEffect(() => {
    refreshInfo();
    refreshLibrary();
    const id = window.setInterval(refreshInfo, 5000);
    return () => window.clearInterval(id);
  }, [refreshInfo, refreshLibrary]);

  const counts = useMemo(
    () => ({
      all: installed.length,
      behavior: installed.filter((pack) => trait(pack) === 'behavior').length,
      resource: installed.filter((pack) => trait(pack) === 'resource').length
    }),
    [installed]
  );

  const duplicates = useMemo(() => installed.filter((pack) => pack.duplicate), [installed]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    let list = installed.filter((pack) => (tab === 'all' ? true : trait(pack) === tab));
    if (needle) {
      list = list.filter((pack) =>
        [pack.name, pack.author, pack.version, pack.uuid, pack.teaser || '', base(pack.targetPath)]
          .join(' ')
          .toLowerCase()
          .includes(needle)
      );
    }
    return [...list].sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name) : sort === 'size' ? b.sizeBytes - a.sizeBytes : b.modifiedAt - a.modifiedAt
    );
  }, [installed, tab, query, sort]);

  const importAndSelect = useCallback(async () => {
    const source = await call<string | null>('bedrock:addon-pick');
    if (!source) return;
    try {
      const r = await call<{ isBedrock: boolean; reason: string; kind: string }>('bedrock:addon-classify', source);
      const kind =
        r.kind === 'incompatible' ? 'incompatible' : r.kind === 'resource-pack' ? 'resource' : r.isBedrock ? 'behavior' : 'unknown';
      setInspection({ ok: r.isBedrock && kind !== 'incompatible' && kind !== 'unknown', kind, label: base(source), error: r.reason, paths: [source] });
    } catch {
      setInspection(null);
    }
  }, []);

  const doImport = useCallback(async () => {
    if (!inspection || !inspection.ok) return;
    if (inspection.kind === 'incompatible' || inspection.kind === 'unknown') {
      setError(inspection.error || 'This file is not a Bedrock add-on.');
      return;
    }
    setImporting(true);
    setError('');
    try {
      const type: 'add-on' | 'resource-pack' | 'client_data' = inspection.kind === 'resource' ? 'resource-pack' : 'add-on';
      const result = await call<PlaceResult>('bedrockaddons:import', {
        source: inspection.paths[0],
        type,
        profile: profile === 'system' ? null : profile
      });
      if (result.ok) {
        notify('success', result.alreadyExists ? 'Already in the Bedrock folder' : 'Added to the Bedrock folder');
        setInspection(null);
        await refreshLibrary();
      } else if (result.error) {
        setError(result.error);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setImporting(false);
    }
  }, [inspection, profile, refreshLibrary, notify]);

  const doReveal = useCallback(async (pack: InstalledAddOn) => {
    const ok = await call<boolean>('bedrockaddons:reveal', pack.id).catch(() => false);
    if (!ok) notify('error', 'That pack folder is no longer on disk');
  }, [notify]);

  const doRemove = useCallback(
    async (pack: InstalledAddOn) => {
      const confirmed = window.confirm(`Remove "${pack.name}" from the installed library? The source file stays where it is.${pack.targetPath ? `\nPath: ${pack.targetPath}` : ''}`);
      if (!confirmed) return;
      setError('');
      try {
        const result = await call<{ ok: boolean; error: string | null }>('bedrockaddons:remove', pack.id);
        if (result.ok) {
          await refreshLibrary();
          notify('info', `Removed ${pack.name}`);
        } else {
          setError(result.error || 'Could not remove that pack');
        }
      } catch {
        setError('Could not remove that pack');
      }
    },
    [refreshLibrary, notify]
  );

  const doOpenFolder = useCallback(async () => {
    const result = await call<{ ok: boolean; path: string | null; error: string | null }>('bedrock:open-folder').catch(() => ({ ok: false, path: null, error: 'No Bedrock folder detected' }));
    if (result.ok && result.path) {
      await call('app:external', `file://${result.path}`).catch(() => {});
    }
  }, [info?.mango]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Bedrock Add-ons</h1>
          <p className="muted">
            Your installed Bedrock behaviour and resource packs with the metadata each manifest declares. Packs are placed
            where the game reads them — never into Java mod folders. Activation still happens in-game.
          </p>
        </div>
        <span className={`pill ${info?.installed ? 'ok' : 'warn'}`}>
          {info?.installed ? 'Bedrock detected' : 'No Bedrock detected'}
        </span>
      </div>

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} />
          <span>{error}</span>
          <button className="ghost small" style={{ marginLeft: '8px' }} onClick={() => setError('')}>Clear</button>
        </div>
      )}

      {duplicates.length > 0 && (
        <div className="inline-error">
          <Icon.Bolt size={14} />
          <span>
            {duplicates.length} pack(s) share a manifest UUID — Bedrock may load only one of each. Remove the duplicate before
            launching: {duplicates.map((pack) => pack.name).join(', ')}
          </span>
        </div>
      )}

      {library?.conflicts.length ? (
        <div className="inline-error">
          <Icon.Bolt size={14} />
          <span>
            {library.conflicts.length} pack(s) share a destination folder with another installed pack — Bedrock will only load one. Remove
            the older copy: {library.conflicts.map((c) => `${c.current.name} ↔ ${c.conflicting?.name ?? 'older'}`).join(', ')}
          </span>
        </div>
      ) : null}

      <div className="addons-grid">
        <section className="addons-card addons-import">
          <div className="addons-head">
            <Icon.Cube size={16} />
            <span>Import add-on / pack</span>
          </div>
          <div className="addons-row">
            <span className="addons-label">Target</span>
            <span className="mono addons-path" title={info?.mango || ''}>
              {profile === 'system' ? (info?.mango ? base(info.mango) : 'No Bedrock folder detected') : `Profile · ${base(profile)}`}
            </span>
          </div>
          <div className="addons-row">
            <span className="addons-label">Profile</span>
            <select className="addons-select" value={profile} onChange={(e) => {
              setProfile(e.target.value);
              setError('');
              refreshLibrary();
            }}>
              <option value="system">Installed Bedrock</option>
              <option value="profile">Choose profile folder</option>
            </select>
          </div>
          {inspection && (
            <div className="addons-row">
              <span className="addons-label">File</span>
              <span className="mono addons-path" title={inspection.paths[0]}>{inspection.label}</span>
            </div>
          )}
          {inspection?.error && (
            <div className="inline-error">
              <Icon.Close size={13} />
              <span>{inspection.error}</span>
            </div>
          )}
          <div className="addons-actions">
            <button className="ghost small" disabled={importing} onClick={importAndSelect}>
              <Icon.Folder size={13} /> Choose file
            </button>
            <button className="primary small" disabled={importing || !inspection?.ok} onClick={doImport}>
              {importing ? 'Importing…' : 'Import into Bedrock'}
            </button>
          </div>
          <p className="addons-hint">
            .mcpack, .mcaddon and manifest folders are read before anything is copied. Java .jar files are rejected. A
            .mcworld is a world, not a pack — import it through the world tools.
          </p>
          <div className="addons-actions">
            <button className="ghost small" disabled={busy} onClick={() => { setProfile('system'); setError(''); refreshLibrary(); }}>
              <Icon.Refresh size={12} /> Use installed Bedrock
            </button>
            <button
              className="ghost small"
              disabled={busy}
              onClick={async () => {
                if (profile !== 'profile') { setProfile('profile'); return; }
                const picked = await call<string | null>('bedrock:addon-pick');
                if (picked) setProfile(picked);
              }}
            >
              <Icon.Folder size={12} /> Choose profile folder
            </button>
          </div>
        </section>

        <section className="addons-card">
          <div className="addons-head">
            <Icon.Compass size={16} />
            <span>Find more packs</span>
          </div>
          <p className="addons-hint">
            Infinity has no authorised public catalogue API for Bedrock content, so it does not list projects it cannot
            verify. Open a source, download the file there, and import it above — everything stays on this PC.
          </p>
          <div className="addons-source-list">
            {SOURCES.map((source) => (
              <div key={source.name} className="addons-source">
                <div>
                  <strong>{source.name}</strong>
                  <small>{source.note}</small>
                </div>
                <button className="ghost small" onClick={() => call('app:external', source.url).catch(() => {})}>
                  <Icon.Link size={12} /> Open site
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="addons-card addons-list">
          <div className="addons-head">
            <Icon.Cube size={16} />
            <span>Installed packs</span>
            <button className="ghost small" disabled={busy || scanning} onClick={refreshLibrary}>
              <Icon.Refresh size={12} /> {scanning ? 'Scanning…' : 'Refresh'}
            </button>
          </div>

          {library && (
            <div className="addons-meta-tile">
              <span className="addons-label">Registry path</span>
              <span className="mono" style={{ wordBreak: 'break-all' }}>{library.registryPath || '—'}</span>
            </div>
          )}

          <div className="addons-tabs">
            {TABS.map((entry) => (
              <button
                key={entry.id}
                className={`addons-tab ${tab === entry.id ? 'active' : ''}`}
                onClick={() => setTab(entry.id)}
              >
                {entry.label} <span className="mono">{counts[entry.id]}</span>
              </button>
            ))}
          </div>

          <div className="addons-browse">
            <div className="content-search addons-search">
              <input
                placeholder="Search name, author, UUID or version"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <button className="ghost small" title="Clear search" onClick={() => setQuery('')} disabled={!query}>
                <Icon.Close size={12} />
              </button>
            </div>
            <select className="content-sort" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}>
              <option value="newest">Recently updated</option>
              <option value="name">Name A–Z</option>
              <option value="size">File size</option>
            </select>
          </div>

          {visible.length === 0 ? (
            <div className="addons-empty">
              <Icon.Cube size={22} />
              <strong>{installed.length === 0 ? 'No packs yet' : 'Nothing matches this filter'}</strong>
              <p>
                {installed.length === 0
                  ? 'Import a .mcpack/.mcaddon or a folder with a manifest.json to see it here.'
                  : 'Try another tab or clear the search.'}
              </p>
            </div>
          ) : (
            <div className="addons-list-grid">
              {visible.map((pack) => (
                <article key={pack.id} className="addons-item">
                  <div className="addons-item-head">
                    <span className="addons-item-icon">{pack.kind === 'resource' ? <Icon.Layers size={16} /> : <Icon.Cube size={16} />}</span>
                    <div>
                      <strong>{pack.name}</strong>
                      <span className={`pill ${pack.kind === 'resource' ? 'accent' : ''}`}>
                        {pack.kind === 'resource' ? 'Resource pack' : pack.kind === 'behavior' ? 'Behavior pack' : 'Other module'}
                      </span>
                      {pack.duplicate && <span className="pill warn">duplicate UUID</span>}
                      {pack.orphan && <span className="pill warn">orphan</span>}
                    </div>
                  </div>
                  {pack.teaser && <p className="addons-teaser">{pack.teaser.slice(0, 180)}{pack.teaser.length > 180 ? '…' : ''}</p>}
                  <div className="addons-meta-grid">
                    <span><span className="addons-label">Author</span><span>{pack.author || '—'}</span></span>
                    <span><span className="addons-label">Version</span><span className="mono">{pack.version || '—'}</span></span>
                    <span><span className="addons-label">Size</span><span className="mono">{size(pack.sizeBytes)}</span></span>
                    <span><span className="addons-label">Updated</span><span>{when(pack.modifiedAt)}</span></span>
                    <span><span className="addons-label">UUID</span><span className="mono" title={pack.uuid}>{pack.uuid ? pack.uuid.slice(0, 18) : '—'}</span></span>
                    <span><span className="addons-label">Placed by</span><span>{pack.placedBy === 'system' ? 'Installed Bedrock' : 'Profile'}</span></span>
                  </div>
                  <div className="addons-item-actions">
                    <button className="ghost small" onClick={() => doReveal(pack)}>
                      <Icon.Folder size={12} /> Show files
                    </button>
                    <button className="ghost small danger" onClick={() => doRemove(pack)}>
                      <Icon.Trash size={12} /> Remove
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="addons-card addons-limit">
          <div className="addons-head">
            <Icon.Bolt size={14} />
            <span>What this does and does not do</span>
          </div>
          <ul>
            <li>Packs are copied into the folder Bedrock reads. Activation is a world setting, done in-game — Infinity does not claim a pack is active.</li>
            <li>Duplicate manifest UUIDs are detected and shown; picking which one a world loads is a Bedrock decision.</li>
            <li>Java mods (.jar) are rejected. .mcworld files belong to the world importer.</li>
            <li>No third-party catalogue is scraped; sources are opened in your browser so downloads keep their original licences.</li>
            <li>Live placement needs a Bedrock install on this PC. Without one, a profile folder is used and labelled as such.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
